import mongoose from "mongoose";
import Order from "@/app/models/Order";
import Product from "@/app/models/product";
import SoulBadge from "@/app/models/SoulBadge";
import SoulBadgeReward from "@/app/models/SoulBadgeReward";
import SoulBadgeAccount from "@/app/models/SoulBadgeAccount";
import { isDead, isConfirmed, earnsRewards, orderHasGenuinePrices, DELIVERED_FILTER } from "@/app/lib/cashback";
import { reduceStock } from "@/app/lib/stockManager";
import { inTransaction } from "@/app/lib/transaction";
import { getNextOrderNumber } from "@/app/lib/getNextOrderNumber";
import { BADGES_PER_REWARD, getBadgeProgress } from "@/app/lib/soulBadgeRules";

/**
 * SoulBadges: 1 delivered order = 1 badge, 5 badges = 1 free product.
 * Every function here expects an open DB connection.
 *
 *   order created   -> prepareOrderBadges()  checks the chosen free product
 *   order confirmed -> settleOrderBadges()   redeems the free product
 *   order delivered -> settleOrderBadges()   gives the badge
 *   order cancelled/returned -> reverseOrderBadges()
 *
 * Deliveries count from 1 January 2027 (see earnsRewards). An order with only the free product in
 * it earns no badge. Badges given earlier, when an order was paid, stay.
 */

const NO_LONGER_AVAILABLE = "This free product reward is no longer available";
const OUT_OF_STOCK = "The free product you picked is not available in this size any more. Please pick another one.";

/** A problem the customer can fix. Everything else is a technical error. */
class FreeProductError extends Error {
  expected = true; // see inTransaction()
}

/** Count the badges again and unlock or lock rewards to match. */
export async function syncRewards(session, userId) {
  await SoulBadgeAccount.updateOne({ _id: userId }, { $inc: { changes: 1 } }, { session, upsert: true });
  const totalBadges = await SoulBadge.countDocuments({ userId, status: "ACTIVE" }).session(session);
  await SoulBadgeAccount.updateOne({ _id: userId }, { $set: { totalBadges } }, { session });

  const rewards = await SoulBadgeReward.find({ userId }).sort({ milestone: 1 }).session(session);
  const reached = Math.floor(totalBadges / BADGES_PER_REWARD);
  for (let n = rewards.length + 1; n <= reached; n++) {
    const milestone = n * BADGES_PER_REWARD;
    rewards.push(new SoulBadgeReward({ _id: `${userId}:${milestone}`, userId, milestone, status: "LOCKED" }));
  }

  let free = reached - rewards.filter((r) => r.status === "REDEEMED").length;
  for (const reward of rewards) {
    if (reward.status === "REDEEMED") continue;
    reward.status = free-- > 0 ? "AVAILABLE" : "LOCKED";
    if (reward.isNew || reward.isModified()) await reward.save({ session });
  }
}

const stockOf = (product, size) => product?.sizes?.find((s) => s.size === size)?.stock || 0;

/** Use the reward for this order and add the product to it at ₹0. Throws FreeProductError. */
async function redeemFreeProduct(session, order) {
  const pick = order.freeProduct;
  const product = await Product.findById(pick.productId).session(session).lean();
  if (stockOf(product, pick.size) < 1) throw new FreeProductError(OUT_OF_STOCK);

  const reward = await SoulBadgeReward.findOneAndUpdate(
    { _id: pick.rewardId, userId: order.userId, status: "AVAILABLE" },
    {
      $set: {
        status: "REDEEMED",
        productId: pick.productId,
        productName: pick.name,
        size: pick.size,
        productPrice: pick.price,
        redeemedAt: new Date(),
        redeemedOrderId: order._id,
        redeemedOrderNumber: order.orderNumber,
      },
    },
    { session }
  );
  if (!reward) throw new FreeProductError(NO_LONGER_AVAILABLE);

  const stock = await reduceStock(pick.productId, pick.size, 1, session);
  if (!stock.success) throw new Error(stock.message); // stock was just checked, so try again

  await Order.updateOne(
    { _id: order._id },
    {
      $set: { "freeProduct.status": "REDEEMED" },
      $push: {
        items: {
          productId: String(pick.productId), name: pick.name, image: pick.image,
          size: pick.size, color: "", price: 0, quantity: 1,
        },
      },
    },
    { session }
  );
}

/**
 * The SoulBadge part of a new order. Called by every order-creation route.
 * @param {boolean} genuinePrices - from prepareOrderCashback(): prices match the database
 * @param {{rewardId, productId, size}|undefined} pick - the free product the customer chose
 * @returns {{orderFields: Object, error?: string}}
 */
export async function prepareOrderBadges({ userId, genuinePrices, pick }) {
  const orderFields = {};
  if (userId && genuinePrices) orderFields.earnsSoulBadge = true;
  if (!pick) return { orderFields };
  if (!userId) return { orderFields, error: "Please log in to use your free product" };

  const { rewardId, productId, size } = pick;
  if (![rewardId, productId, size].every((v) => typeof v === "string") || !mongoose.isValidObjectId(productId)) {
    return { orderFields, error: "Invalid free product" };
  }
  await settleUserBadges(userId); // earlier paid orders must have used theirs first
  const [reward, product] = await Promise.all([
    SoulBadgeReward.findOne({ _id: rewardId, userId, status: "AVAILABLE" }).lean(),
    Product.findOne({ _id: productId, isActive: { $ne: false }, isFreeReward: true }).lean(),
  ]);
  if (!reward) return { orderFields, error: NO_LONGER_AVAILABLE };
  if (stockOf(product, size) < 1) return { orderFields, error: OUT_OF_STOCK };

  orderFields.freeProduct = {
    status: "PENDING", rewardId, productId: product._id, name: product.title,
    image: product.images?.[0] || "", size, price: product.price,
  };
  return { orderFields };
}

/**
 * Place an order with only the free product in it. Nothing to pay, so it is confirmed at once.
 * @returns {{order?: Object, error?: string}}
 */
export async function createFreeOrder({ user, shippingAddress, pick, orderMessage }) {
  const { orderFields, error } = await prepareOrderBadges({ userId: user._id, genuinePrices: false, pick });
  if (error) return { error };

  const orderNumber = await getNextOrderNumber();
  const [firstName, ...rest] = shippingAddress.fullName.split(" ").filter(Boolean);
  try {
    const order = await inTransaction(async (session) => {
      const [created] = await Order.create(
        [{
          orderNumber,
          userId: user._id,
          items: [],
          shippingAddress,
          paymentMethod: "ONLINE",
          paymentStatus: "PAID",
          orderStatus: "CONFIRMED",
          subtotal: 0,
          discount: 0,
          totalAmount: 0,
          razorpayOrderId: `FREE_${orderNumber}`, // must be unique, like COD_ orders
          paidAt: new Date(),
          orderMessage: orderMessage || null,
          orderSource: "WEBSITE",
          ...orderFields,
          // Legacy fields for the admin screens
          customer: {
            email: user.email || "", firstName: firstName || "", lastName: rest.join(" "),
            phone: shippingAddress.phone,
          },
          shippingAddressLegacy: {
            address: shippingAddress.addressLine1,
            apt: shippingAddress.addressLine2 || "",
            city: shippingAddress.city,
            state: shippingAddress.state,
            pin: shippingAddress.pincode,
            country: shippingAddress.country,
          },
          payment: { method: "not_selected", status: "paid" },
          legacyOrderStatus: "paid",
        }],
        { session }
      );
      await redeemFreeProduct(session, created);
      return created;
    });
    return { order };
  } catch (err) {
    if (err instanceof FreeProductError) return { error: err.message };
    throw err;
  }
}

/**
 * Call after an order is confirmed, paid or delivered. Safe to call any number of times.
 * Never throws: a badge problem must not break a payment. Missed orders are
 * picked up again by settleUserBadges().
 */
export async function settleOrderBadges(orderId) {
  try {
    // 1. The free product goes with the order as soon as the order is confirmed
    try {
      await inTransaction(async (session) => {
        const order = await Order.findById(orderId).session(session).lean();
        if (order?.freeProduct?.status !== "PENDING" || isDead(order) || !isConfirmed(order)) return;
        await redeemFreeProduct(session, order);
      });
    } catch (error) {
      if (!(error instanceof FreeProductError)) throw error;
      // Used on another order or sold out since. The customer paid nothing for it, so the order goes on without it.
      await Order.updateOne(
        { _id: orderId, "freeProduct.status": "PENDING" },
        { $set: { "freeProduct.status": "DENIED", "freeProduct.reason": error.message } }
      );
    }

    // 2. The badge, only once the order has been delivered
    await inTransaction(async (session) => {
      const order = await Order.findById(orderId).session(session).lean();
      if (!order?.userId || !earnsRewards(order) || !order.items.some((item) => item.price > 0)) return;
      if (await SoulBadge.exists({ _id: order._id }).session(session)) return;
      // No badge for a made-up price. The admin chooses the price of admin orders.
      if (!order.earnsSoulBadge && order.orderSource !== "ADMIN" && !(await orderHasGenuinePrices(order))) return;
      await SoulBadge.create([{ _id: order._id, userId: order.userId, orderNumber: order.orderNumber }], { session });
      await syncRewards(session, order.userId);
    });
  } catch (error) {
    console.error("[SOULBADGE] Settle failed", { orderId: String(orderId), error: error.message });
  }
}

/** Settle any confirmed orders of this user that were missed (e.g. a server error after delivery). */
async function settleUserBadges(userId) {
  const orders = await Order.find({
    userId,
    $or: [DELIVERED_FILTER, { "freeProduct.status": "PENDING" }],
  }).select("orderStatus deliveredAt paymentStatus returnStatus refundStatus freeProduct").lean();
  if (orders.length === 0) return;
  const done = new Set((await SoulBadge.find({ userId }).select("_id").lean()).map((b) => String(b._id)));
  for (const order of orders) {
    if (isDead(order) || !isConfirmed(order)) continue;
    if (order.freeProduct?.status === "PENDING" || (earnsRewards(order) && !done.has(String(order._id)))) {
      await settleOrderBadges(order._id);
    }
  }
}

/**
 * Undo badges for a cancelled or returned order. Safe to call any number of times.
 * Throws on failure so the admin sees an error and can save the status again.
 */
export async function reverseOrderBadges(orderId) {
  await inTransaction(async (session) => {
    const order = await Order.findById(orderId).session(session).lean();
    if (!order?.userId) return;

    // 1. Take back the badge this order earned
    const badge = await SoulBadge.updateOne(
      { _id: order._id, status: "ACTIVE" },
      { $set: { status: "CANCELLED", cancelledAt: new Date() } },
      { session }
    );
    // 2. Give back the reward this order used
    const reward = await SoulBadgeReward.updateOne(
      { redeemedOrderId: order._id, userId: order.userId, status: "REDEEMED" },
      {
        $set: {
          status: "LOCKED", productId: null, productName: null, size: null, productPrice: null,
          redeemedAt: null, redeemedOrderId: null, redeemedOrderNumber: null,
        },
      },
      { session }
    );
    if (reward.modifiedCount) {
      await Order.updateOne({ _id: order._id }, { $set: { "freeProduct.status": "RETURNED" } }, { session });
    }
    if (badge.modifiedCount || reward.modifiedCount) await syncRewards(session, order.userId);
  });
}

/** Everything the SoulBadge screens show, for one user only. */
export async function getBadgeSummary(userId) {
  await settleUserBadges(userId);
  const [badges, rewards] = await Promise.all([
    SoulBadge.find({ userId }).sort({ createdAt: 1 }).lean(),
    SoulBadgeReward.find({ userId }).sort({ milestone: 1 }).lean(),
  ]);
  const totalBadges = badges.filter((b) => b.status === "ACTIVE").length;
  const available = rewards.filter((r) => r.status === "AVAILABLE").length;
  const redeemed = rewards.filter((r) => r.status === "REDEEMED").length;

  let products = [];
  if (available > 0) {
    const found = await Product.find({ isActive: { $ne: false }, isFreeReward: true })
      .select("title price images sizes").sort({ createdAt: -1 }).lean();
    products = found
      .map((p) => ({
        _id: p._id,
        name: p.title,
        price: p.price,
        image: p.images?.[0] || "",
        sizes: p.sizes.filter((s) => s.stock > 0).map((s) => s.size),
      }))
      .filter((p) => p.sizes.length > 0);
  }
  return {
    totalBadges, available, redeemed, unlocked: available + redeemed,
    ...getBadgeProgress(totalBadges, redeemed),
    badges, rewards, products,
  };
}

/** Remember which badges and rewards were shown in the popup, so each appears only once. */
export async function markBadgesSeen({ userId, badgeIds, rewardIds }) {
  await Promise.all([
    SoulBadge.updateMany({ _id: { $in: badgeIds }, userId }, { $set: { seen: true } }),
    SoulBadgeReward.updateMany({ _id: { $in: rewardIds }, userId }, { $set: { seen: true } }),
  ]);
}
