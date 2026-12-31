import mongoose from "mongoose";
import Order from "@/app/models/Order";
import Product from "@/app/models/product";
import { isDead, isConfirmed } from "@/app/lib/cashback";
import { addStock, reduceStock } from "@/app/lib/stockManager";
import { inTransaction } from "@/app/lib/transaction";

/**
 * Stock for orders that are confirmed after they are created: online, COD with advance, and admin
 * orders. They start with stockStatus "PENDING". COD without advance reduces its own stock in
 * api/checkout and starts as "REDUCED". Older orders have no stockStatus and are never touched.
 */

const stockOf = (product, size) =>
  product?.sizes?.find((s) => s.size === String(size || "").toUpperCase())?.stock || 0;

const describe = (item) => `${item.quantity || 1}x ${item.name} (${item.size || "no size"})`;
const isFreeItem = (order, item) => Boolean(order.freeProduct) && item.price === 0;

/** Before payment: a message for the customer if something is sold out, otherwise null. */
export async function findStockProblem(items) {
  const wanted = new Map();
  for (const item of items) {
    if (!item.size) continue;
    const key = `${item.productId}|${item.size}`;
    wanted.set(key, { ...item, quantity: (wanted.get(key)?.quantity || 0) + item.quantity });
  }
  const products = await Product.find({ _id: { $in: items.map((i) => i.productId) } }).select("sizes").lean();
  for (const item of wanted.values()) {
    const left = stockOf(products.find((p) => String(p._id) === item.productId), item.size);
    if (left < 1) return `Sorry, ${item.name} (${item.size}) is sold out. Please remove it from your cart.`;
    if (left < item.quantity) return `Sorry, only ${left} of ${item.name} (${item.size}) left. Please change the quantity.`;
  }
  return null;
}

/**
 * Take a confirmed order's items out of stock, once. Safe to call any number of times.
 * Never throws: a stock problem must not break a payment. Items that sold out while the
 * customer was paying are listed on the order for the admin.
 */
export async function settleOrderStock(orderId) {
  try {
    await inTransaction(async (session) => {
      const order = await Order.findById(orderId).session(session).lean();
      if (order?.stockStatus !== "PENDING" || isDead(order) || !isConfirmed(order)) return;

      const short = [];
      for (const item of order.items) {
        if (isFreeItem(order, item)) continue; // taken out when its reward was redeemed
        const quantity = item.quantity || 1;
        const product = mongoose.isValidObjectId(item.productId)
          ? await Product.findById(item.productId).session(session).lean()
          : null;
        if (stockOf(product, item.size) < quantity) {
          short.push(describe(item));
          continue;
        }
        const result = await reduceStock(item.productId, item.size, quantity, session);
        if (!result.success) throw new Error(result.message); // stock was just checked, so try again
      }
      await Order.updateOne(
        { _id: order._id },
        { $set: short.length ? { stockStatus: "SHORT", stockShort: short } : { stockStatus: "REDUCED" } },
        { session }
      );
    });
  } catch (error) {
    console.error("[STOCK] Settle failed", { orderId: String(orderId), error: error.message });
  }
}

/**
 * Cancel an order that has not been shipped and put its items back in stock, in one step, so the
 * stock can not be added twice. Shipped orders are left alone: the parcel is not back yet.
 * Call before reverseOrderBadges(). Throws on failure so the admin can try again.
 * @returns {Promise<boolean>} true if stock was put back
 */
export async function cancelUnshippedOrder(orderId) {
  return inTransaction(async (session) => {
    const order = await Order.findById(orderId).session(session).lean();
    if (!["CREATED", "CONFIRMED"].includes(order?.orderStatus)) return false;

    const wasReduced = ["REDUCED", "SHORT"].includes(order.stockStatus);
    const items = order.items.filter((item) =>
      isFreeItem(order, item)
        ? order.freeProduct.status === "REDEEMED"
        : wasReduced && !order.stockShort?.includes(describe(item))
    );
    for (const item of items) await addStock(item.productId, item.size, item.quantity || 1, session);

    // PENDING again: if the admin confirms this order after all, its stock is taken out again
    await Order.updateOne(
      { _id: order._id },
      {
        $set: { orderStatus: "CANCELLED", ...(wasReduced && { stockStatus: "PENDING" }) },
        ...(wasReduced && { $unset: { stockShort: "" } }),
      },
      { session }
    );
    return items.length > 0;
  });
}
