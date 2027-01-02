import crypto from "crypto";
import mongoose from "mongoose";
import Order from "@/app/models/Order";
import Product from "@/app/models/product";
import Coupon from "@/app/models/coupon";
import User from "@/app/models/User";
import Wallet from "@/app/models/Wallet";
import WalletTransaction from "@/app/models/WalletTransaction";
import CashbackReward from "@/app/models/CashbackReward";
import { CASHBACK_RULES, calculateOrderCashback, getCashbackType } from "@/app/lib/cashbackRules";

/**
 * All cashback money movements. Every function here expects an open DB connection.
 *
 * Life of a reward:
 *   order created  -> prepareOrderCashback() stores on the order what it will earn and spend
 *   order confirmed -> settleOrderCashback() spends the chosen cashback
 *   order delivered -> settleOrderCashback() grants the reward, once per customer
 *   customer picks -> claimReward()          wallet or coupon (orders with 2+ pieces)
 *   order cancelled/returned -> reverseOrderCashback()
 *
 * A customer gets first-time cashback once. `User.cashbackClaimedOrderId` is the permanent mark.
 * It is opened again only if that order is cancelled and the cashback could be taken back in full.
 */

/** Deliveries from this moment on count for SoulBadges and first-time cashback. */
const REWARDS_START = new Date("2027-01-01T00:00:00+05:30");

const CONFIRMED_STATUSES = ["CONFIRMED", "SHIPPED", "DELIVERED"];
const roundMoney = (n) => Math.round(n * 100) / 100;

export const isDead = (order) =>
  ["CANCELLED", "RTO_RETURNED"].includes(order.orderStatus) ||
  order.returnStatus === "COMPLETED" ||
  order.refundStatus === "COMPLETED";

export const isConfirmed = (order) =>
  ["PAID", "PARTIALLY_PAID"].includes(order.paymentStatus) ||
  CONFIRMED_STATUSES.includes(order.orderStatus);

/** Delivered, not returned, and since the rewards started. */
export const earnsRewards = (order) =>
  order.orderStatus === "DELIVERED" && !isDead(order) && new Date(order.deliveredAt || 0) >= REWARDS_START;

/** Filter for orders that may have earned something. Check them with earnsRewards(). */
export const DELIVERED_FILTER = { orderStatus: "DELIVERED", deliveredAt: { $gte: REWARDS_START } };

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

/** The products the customer paid for, without a free SoulBadge product. */
const loadPaidLines = (order) =>
  loadLines(order.items.filter((item) => !(order.freeProduct && item.price === 0)));

/** The same check for a saved order, so that a made-up price is not shipped automatically. */
export async function orderHasGenuinePrices(order) {
  const lines = await loadPaidLines(order);
  return Boolean(lines) && hasGenuinePrices({
    lines,
    subtotal: order.subtotal || 0,
    discount: order.discount || 0,
    totalAmount: order.totalAmount + (order.cashbackUsed?.amount || 0),
    couponCode: order.coupon?.code,
  });
}

/** What a saved order earns by today's rules, or null. Never uses an amount from the browser. */
async function getOrderEarning(order) {
  if (order.cashbackEarn) return calculateOrderCashback(order.cashbackEarn.products);
  // Admin orders, and orders whose prices did not match when they were placed
  if (order.orderSource !== "ADMIN" && !(await orderHasGenuinePrices(order))) return null;
  const lines = await loadPaidLines(order);
  return lines && calculateOrderCashback(lines);
}

/** Did this customer get a T-shirt or shirt delivered before first-time cashback could count it? */
async function hadEarlierDelivery(userId, exceptOrderId, session = null) {
  const orders = await Order.find({
    userId,
    _id: { $ne: exceptOrderId },
    orderStatus: "DELIVERED",
    $or: [
      { deliveredAt: { $lt: REWARDS_START } },
      { deliveredAt: null },
      { returnStatus: "COMPLETED" },
      { refundStatus: "COMPLETED" },
    ],
  }).select("items").session(session).lean();
  const items = orders.flatMap((o) => o.items || []).filter((i) => i.price > 0);
  if (items.length === 0) return false;
  if (items.some((i) => getCashbackType({ name: i.name }))) return true;
  const ids = items.map((i) => i.productId).filter((id) => mongoose.Types.ObjectId.isValid(id));
  const products = await Product.find({ _id: { $in: ids } }).select("title category").session(session).lean();
  return products.some((p) => getCashbackType({ name: p.title, category: p.category }));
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
 * Call after an order is confirmed, paid or delivered. Safe to call any number of times.
 * Never throws: a cashback problem must not break a payment. Missed orders are
 * picked up again by settleUserOrders().
 */
export async function settleOrderCashback(orderId) {
  try {
    await mongoose.connection.transaction(async (session) => {
      const order = await Order.findById(orderId).session(session).lean();
      if (!order?.userId || isDead(order) || !isConfirmed(order)) return;
      const { userId, cashbackUsed: used } = order;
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

      // 2. Grant the first-time reward, only once the order has been delivered
      if (!earnsRewards(order) || shortfall > 0) return;
      const earn = await getOrderEarning(order);
      if (!earn) return; // no T-shirt or shirt: the customer can still earn it later
      if (await CashbackReward.exists({ $or: [{ _id: order._id }, { userId, status: { $ne: "CANCELLED" } }] }).session(session)) return;
      if (await hadEarlierDelivery(userId, order._id, session)) return;
      // Two orders delivered at the same moment: only one of them can set this
      const claim = await User.updateOne(
        { _id: userId, cashbackClaimedOrderId: null },
        { $set: { cashbackClaimedOrderId: order._id, cashbackClaimedAt: new Date() } },
        { session }
      );
      if (claim.modifiedCount !== 1) return;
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

/**
 * Settle the orders of this user: cashback that was not spent yet, and delivered orders, the one
 * delivered first going first. Also picks up what was missed, e.g. because of a server error.
 */
export async function settleUserOrders(userId) {
  const claimed = await hasClaimed(userId);
  const orders = await Order.find({
    userId,
    $or: [
      { "cashbackUsed.amount": { $gt: 0 }, "cashbackUsed.settled": { $ne: true } },
      ...(claimed ? [] : [DELIVERED_FILTER]),
    ],
  }).select("orderStatus paymentStatus returnStatus refundStatus").sort({ deliveredAt: 1 }).lean();
  for (const order of orders) {
    if (!isDead(order) && isConfirmed(order)) await settleOrderCashback(order._id);
  }
}

const hasClaimed = async (userId) =>
  Boolean(
    (await User.exists({ _id: userId, cashbackClaimedOrderId: { $ne: null } })) ||
    (await CashbackReward.exists({ userId, status: { $ne: "CANCELLED" } })) // given before this mark existed
  );

/**
 * For the wallet and checkout screens.
 * ELIGIBLE: can still earn it. WAITING: an order that earns it is on its way.
 * CLAIMED: already received. NOT_ELIGIBLE: the first delivered order was before the offer.
 */
async function getCashbackStatus(userId) {
  if (await hasClaimed(userId)) return { status: "CLAIMED" };
  if (await hadEarlierDelivery(userId, null)) return { status: "NOT_ELIGIBLE" };
  const order = await Order.findOne({
    userId, orderStatus: { $in: ["CONFIRMED", "SHIPPED"] }, "cashbackEarn.amount": { $gt: 0 }, isDeleted: { $ne: true },
  }).select("orderNumber cashbackEarn").sort({ createdAt: 1 }).lean();
  if (!order) return { status: "ELIGIBLE" };
  return { status: "WAITING", orderNumber: order.orderNumber, amount: calculateOrderCashback(order.cashbackEarn.products)?.amount };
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
      let takenBack = reward.status !== "REDEEMED";
      if (reward.status === "REDEEMED") {
        reward.earnedOrderCancelled = true; // already spent on another order
      } else {
        if (reward.status === "CREDITED_TO_WALLET") {
          const moved = await moveMoney({
            session, userId, order, direction: "DEBIT", reason: "REVERSAL",
            amount: reward.amount, products: reward.products,
          });
          takenBack = moved === reward.amount;
        }
        reward.status = "CANCELLED";
      }
      await reward.save({ session });

      // A cancelled order never counted, so the customer may earn it again. A return does count.
      if (takenBack && ["CANCELLED", "RTO_RETURNED"].includes(order.orderStatus)) {
        await User.updateOne(
          { _id: userId, cashbackClaimedOrderId: order._id },
          { $set: { cashbackClaimedOrderId: null, cashbackClaimedAt: null } },
          { session }
        );
      } else {
        await User.updateOne(
          { _id: userId, cashbackClaimedOrderId: null },
          { $set: { cashbackClaimedOrderId: order._id, cashbackClaimedAt: new Date() } },
          { session }
        );
      }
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
  const [firstCashback, wallet, rewards, transactions] = await Promise.all([
    getCashbackStatus(userId),
    Wallet.findById(userId).lean(),
    CashbackReward.find({ userId }).sort({ createdAt: -1 }).lean(),
    WalletTransaction.find({ userId }).select("-adminId -adminName -note -balanceBefore").sort({ createdAt: -1 }).lean(),
  ]);
  return {
    firstCashback,
    balance: wallet?.balance || 0,
    totalEarned: rewards
      .filter((r) => !["PENDING", "CANCELLED"].includes(r.status) && !r.earnedOrderCancelled)
      .reduce((sum, r) => sum + r.amount, 0),
    rewards,
    transactions,
  };
}
