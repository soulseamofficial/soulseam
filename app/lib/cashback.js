import crypto from "crypto";
import mongoose from "mongoose";
import Order from "@/app/models/Order";
import Product from "@/app/models/product";
import Coupon from "@/app/models/coupon";
import Wallet from "@/app/models/Wallet";
import WalletTransaction from "@/app/models/WalletTransaction";
import CashbackReward from "@/app/models/CashbackReward";
import { CASHBACK_RULES, calculateOrderCashback } from "@/app/lib/cashbackRules";

/**
 * All cashback money movements. Every function here expects an open DB connection.
 *
 * Life of a reward:
 *   order created  -> prepareOrderCashback() stores on the order what it will earn and spend
 *   order paid     -> settleOrderCashback()  spends the chosen cashback, then grants the reward
 *   customer picks -> claimReward()          wallet or coupon (orders with 2+ pieces)
 *   order cancelled/returned -> reverseOrderCashback()
 *
 * Orders created before this feature have no cashback fields, so they can never earn anything.
 */

const CONFIRMED_STATUSES = ["CONFIRMED", "SHIPPED", "DELIVERED"];
const roundMoney = (n) => Math.round(n * 100) / 100;

export const isDead = (order) =>
  ["CANCELLED", "RTO_RETURNED"].includes(order.orderStatus) ||
  order.returnStatus === "COMPLETED" ||
  order.refundStatus === "COMPLETED";

export const isConfirmed = (order) =>
  ["PAID", "PARTIALLY_PAID"].includes(order.paymentStatus) ||
  CONFIRMED_STATUSES.includes(order.orderStatus);

const notExpired = () => ({ $or: [{ expiresAt: null }, { expiresAt: { $gt: new Date() } }] });

/** Move money in or out of a wallet and write the history line. Must run inside a transaction. */
async function moveMoney({ session, userId, order, direction, reason, amount, products = [] }) {
  const wallet = (await Wallet.findById(userId).session(session)) || new Wallet({ _id: userId });
  let moved = amount;

  if (direction === "DEBIT") {
    moved = Math.min(wallet.balance, amount); // never below 0
    wallet.balance = roundMoney(wallet.balance - moved);
    if (reason === "REVERSAL") wallet.owed = roundMoney(wallet.owed + amount - moved);
  } else {
    if (reason === "REFUND") {
      const kept = Math.min(wallet.owed, amount);
      wallet.owed = roundMoney(wallet.owed - kept);
      moved = amount - kept;
    }
    wallet.balance = roundMoney(wallet.balance + moved);
  }
  await wallet.save({ session });

  await WalletTransaction.create(
    [{
      _id: `${reason}:${order._id}`,
      userId,
      orderId: order._id,
      orderNumber: order.orderNumber || "",
      products,
      type: direction,
      reason,
      amount: moved,
      balanceAfter: wallet.balance,
      status: moved < amount ? "PARTIAL" : "COMPLETED",
    }],
    { session }
  );
  return moved;
}

/** Real names, categories and prices for the items. Null if a product no longer exists. */
async function loadLines(items) {
  const ids = items.map((i) => i.productId).filter((id) => mongoose.Types.ObjectId.isValid(id));
  const products = await Product.find({ _id: { $in: ids } }).select("title category price").lean();
  const byId = new Map(products.map((p) => [String(p._id), p]));
  const lines = items.map((item) => {
    const p = byId.get(String(item.productId));
    return p && {
      productId: String(p._id),
      name: p.title,
      category: p.category,
      price: p.price,
      quantity: Math.max(1, Math.floor(Number(item.quantity) || 1)),
    };
  });
  return lines.every(Boolean) ? lines : null;
}

/**
 * The order routes store the prices sent by the browser. Cashback is only given when they
 * match the database, so nobody can earn it on an order with made-up prices or discounts.
 */
async function hasGenuinePrices({ lines, subtotal, discount, totalAmount, couponCode }) {
  const realSubtotal = lines.reduce((sum, l) => sum + l.price * l.quantity, 0);
  if (subtotal < realSubtotal - 1 || totalAmount < subtotal - discount - 1) return false;
  if (discount <= 0) return true;
  if (!couponCode) return false;

  const coupon = await Coupon.findOne({ code: couponCode.toUpperCase().trim(), isActive: true }).lean();
  if (!coupon || subtotal < (coupon.minOrderAmount || 0)) return false;
  let allowed = coupon.discountValue;
  if (coupon.discountType === "percentage") {
    allowed = (subtotal * coupon.discountValue) / 100;
    if (coupon.maxDiscount) allowed = Math.min(allowed, coupon.maxDiscount);
  }
  return discount <= allowed + 1;
}

/** What these cart items would earn. Used by the checkout page. */
export async function quoteCashback(items) {
  const lines = await loadLines(items);
  return lines ? calculateOrderCashback(lines) : null;
}

/**
 * Work out the cashback part of a new order. Called by every order-creation route.
 * @param {{type: "WALLET"|"COUPON", rewardId?: string}|undefined} use - what the customer applied
 * @param {number} minPayable - the total can not go below this
 * @returns {{usedAmount: number, orderFields: Object, genuinePrices: boolean, error?: string}}
 */
export async function prepareOrderCashback({
  userId, items, subtotal, discount, totalAmount, couponCode, use, minPayable = 1,
}) {
  const result = { usedAmount: 0, orderFields: {}, genuinePrices: false };
  if (!userId) return use ? { ...result, error: "Please log in to use your cashback" } : result;

  const lines = await loadLines(items);
  if (lines && (await hasGenuinePrices({ lines, subtotal, discount, totalAmount, couponCode }))) {
    result.genuinePrices = true;
    const earn = calculateOrderCashback(lines);
    if (earn) result.orderFields.cashbackEarn = earn;
  }
  if (!use) return result;

  await settleUserOrders(userId); // make sure earlier paid orders have already spent theirs
  const room = totalAmount - minPayable;

  if (use.type === "COUPON" && mongoose.Types.ObjectId.isValid(use.rewardId)) {
    const reward = await CashbackReward.findOne({
      _id: String(use.rewardId), userId, status: "AVAILABLE_COUPON", ...notExpired(),
    }).lean();
    if (!reward) return { ...result, error: "This cashback coupon is no longer available" };
    if (room < reward.amount) {
      return { ...result, error: `The order total is too low for a ₹${reward.amount} cashback coupon` };
    }
    result.usedAmount = reward.amount;
    result.orderFields.cashbackUsed = {
      type: "COUPON", rewardId: reward._id, couponCode: reward.couponCode, amount: reward.amount,
    };
    return result;
  }

  if (use.type === "WALLET") {
    const wallet = await Wallet.findById(userId).lean();
    const amount = Math.min(wallet?.balance || 0, Math.floor(room));
    if (amount <= 0) return { ...result, error: "Your wallet balance can not be used for this order" };
    result.usedAmount = amount;
    result.orderFields.cashbackUsed = { type: "WALLET", amount };
    return result;
  }
  return { ...result, error: "Invalid cashback selection" };
}

/**
 * Call after an order is confirmed or paid. Safe to call any number of times.
 * Never throws: a cashback problem must not break a payment. Missed orders are
 * picked up again by settleUserOrders().
 */
export async function settleOrderCashback(orderId) {
  try {
    await mongoose.connection.transaction(async (session) => {
      const order = await Order.findById(orderId).session(session).lean();
      if (!order?.userId || isDead(order) || !isConfirmed(order)) return;
      const { userId, cashbackUsed: used, cashbackEarn: earn } = order;
      let shortfall = order.cashbackShortfall || 0;

      // 1. Spend what the customer applied to this order
      if (used?.amount > 0 && !used.settled) {
        let spent = 0;
        if (used.type === "COUPON") {
          const redeemed = await CashbackReward.findOneAndUpdate(
            { _id: used.rewardId, userId, status: "AVAILABLE_COUPON" },
            { $set: { status: "REDEEMED", redeemedAt: new Date(), redeemedOrderId: order._id } },
            { session }
          );
          if (redeemed) spent = used.amount;
        } else {
          spent = await moveMoney({
            session, userId, order, direction: "DEBIT", reason: "SPENT", amount: used.amount,
          });
        }
        shortfall = roundMoney(used.amount - spent);
        if (shortfall > 0) {
          console.error("[CASHBACK] Same cashback used on two orders", {
            orderNumber: order.orderNumber, shortfall,
          });
        }
        await Order.updateOne(
          { _id: order._id },
          { $set: { "cashbackUsed.settled": true, ...(shortfall > 0 && { cashbackShortfall: shortfall }) } },
          { session }
        );
      }

      // 2. Grant the reward, only once the full amount has been paid
      if (order.paymentStatus !== "PAID" || !(earn?.amount > 0) || shortfall > 0) return;
      if (await CashbackReward.exists({ _id: order._id }).session(session)) return;
      const auto = earn.mode === "AUTO";
      await CashbackReward.create(
        [{
          _id: order._id,
          userId,
          orderNumber: order.orderNumber || "",
          amount: earn.amount,
          products: earn.products,
          cashbackType: auto ? "WALLET" : null,
          status: auto ? "CREDITED_TO_WALLET" : "PENDING",
          autoCredited: auto,
          claimedAt: auto ? new Date() : null,
        }],
        { session }
      );
      if (auto) {
        await moveMoney({
          session, userId, order, direction: "CREDIT", reason: "CASHBACK",
          amount: earn.amount, products: earn.products,
        });
      }
    });
  } catch (error) {
    if (error.code === 11000) return; // another request has just done the same work
    console.error("[CASHBACK] Settle failed", { orderId: String(orderId), error: error.message });
  }
}

/** Settle any confirmed orders of this user that were missed (e.g. a server error after payment). */
export async function settleUserOrders(userId) {
  const orders = await Order.find({
    userId,
    $or: [
      { "cashbackUsed.amount": { $gt: 0 }, "cashbackUsed.settled": { $ne: true } },
      { "cashbackEarn.amount": { $gt: 0 }, paymentStatus: "PAID" },
    ],
  }).select("orderStatus paymentStatus returnStatus refundStatus cashbackUsed").lean();
  const done = new Set(
    (await CashbackReward.find({ userId }).select("_id").lean()).map((r) => String(r._id))
  );
  for (const order of orders) {
    const spendPending = order.cashbackUsed?.amount > 0 && !order.cashbackUsed.settled;
    if (isDead(order) || !isConfirmed(order)) continue;
    if (spendPending || !done.has(String(order._id))) await settleOrderCashback(order._id);
  }
}

/**
 * The customer picks "Add to Wallet" or "Use Now". Works once per reward.
 * @returns {{claimed: boolean, reward: Object|null}} claimed is false if it was already claimed
 */
export async function claimReward({ userId, rewardId, choice }) {
  const now = new Date();
  const days = CASHBACK_RULES.couponValidDays;
  const change =
    choice === "WALLET"
      ? { status: "CREDITED_TO_WALLET", cashbackType: "WALLET", claimedAt: now }
      : {
          status: "AVAILABLE_COUPON",
          cashbackType: "COUPON",
          claimedAt: now,
          couponCode: `CASHBACK-${crypto.randomBytes(4).toString("hex").toUpperCase()}`,
          expiresAt: days ? new Date(now.getTime() + days * 86400000) : null,
        };

  let reward = null;
  await mongoose.connection.transaction(async (session) => {
    reward = await CashbackReward.findOneAndUpdate(
      { _id: rewardId, userId, status: "PENDING" },
      { $set: change },
      { new: true, session }
    ).lean();
    if (reward && choice === "WALLET") {
      await moveMoney({
        session, userId, order: reward, direction: "CREDIT", reason: "CASHBACK",
        amount: reward.amount, products: reward.products,
      });
    }
  });
  if (reward) return { claimed: true, reward };
  return { claimed: false, reward: await CashbackReward.findOne({ _id: rewardId, userId }).lean() };
}

/** Remember that the "credited to your wallet" popup was shown, so it appears only once. */
export async function markRewardSeen({ userId, rewardId }) {
  await CashbackReward.updateOne({ _id: rewardId, userId, autoCredited: true }, { $set: { seen: true } });
}

/**
 * Undo cashback for a cancelled or returned order. Safe to call any number of times.
 * Throws on failure so the admin sees an error and can save the status again.
 */
export async function reverseOrderCashback(orderId) {
  await mongoose.connection.transaction(async (session) => {
    const order = await Order.findById(orderId).session(session).lean();
    if (!order?.userId) return;
    const { userId, cashbackUsed: used } = order;

    // 1. Take back what this order earned
    const reward = await CashbackReward.findById(order._id).session(session);
    if (reward && reward.status !== "CANCELLED" && !reward.earnedOrderCancelled) {
      if (reward.status === "REDEEMED") {
        reward.earnedOrderCancelled = true; // already spent on another order
      } else {
        if (reward.status === "CREDITED_TO_WALLET") {
          await moveMoney({
            session, userId, order, direction: "DEBIT", reason: "REVERSAL",
            amount: reward.amount, products: reward.products,
          });
        }
        reward.status = "CANCELLED";
      }
      await reward.save({ session });
    }

    // 2. Give back what this order spent
    if (!used?.settled || used.returned) return;
    const spent = roundMoney(used.amount - (order.cashbackShortfall || 0));
    if (spent > 0 && used.type === "WALLET") {
      await moveMoney({ session, userId, order, direction: "CREDIT", reason: "REFUND", amount: spent });
    } else if (spent > 0) {
      const coupon = await CashbackReward.findOne({
        _id: used.rewardId, status: "REDEEMED", redeemedOrderId: order._id,
      }).session(session);
      if (coupon) {
        coupon.status = coupon.earnedOrderCancelled ? "CANCELLED" : "AVAILABLE_COUPON";
        coupon.redeemedAt = null;
        coupon.redeemedOrderId = null;
        await coupon.save({ session });
      }
    }
    await Order.updateOne({ _id: order._id }, { $set: { "cashbackUsed.returned": true } }, { session });
  });
}

/** Everything the wallet screens show, for one user only. */
export async function getWalletSummary(userId) {
  await settleUserOrders(userId);
  await CashbackReward.updateMany(
    { userId, status: "AVAILABLE_COUPON", expiresAt: { $ne: null, $lte: new Date() } },
    { $set: { status: "EXPIRED" } }
  );
  const [wallet, rewards, transactions] = await Promise.all([
    Wallet.findById(userId).lean(),
    CashbackReward.find({ userId }).sort({ createdAt: -1 }).lean(),
    WalletTransaction.find({ userId }).sort({ createdAt: -1 }).lean(),
  ]);
  return {
    balance: wallet?.balance || 0,
    totalEarned: rewards
      .filter((r) => !["PENDING", "CANCELLED"].includes(r.status) && !r.earnedOrderCancelled)
      .reduce((sum, r) => sum + r.amount, 0),
    rewards,
    transactions,
  };
}
