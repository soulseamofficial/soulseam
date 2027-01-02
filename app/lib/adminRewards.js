import mongoose from "mongoose";
import User from "@/app/models/User";
import Wallet from "@/app/models/Wallet";
import WalletTransaction from "@/app/models/WalletTransaction";
import SoulBadge from "@/app/models/SoulBadge";
import SoulBadgeAccount from "@/app/models/SoulBadgeAccount";
import SoulBadgeAdjustment from "@/app/models/SoulBadgeAdjustment";
import SoulBadgeReward from "@/app/models/SoulBadgeReward";
import { getWalletSummary } from "@/app/lib/cashback";
import { getBadgeSummary, syncRewards } from "@/app/lib/soulBadges";
import { inTransaction } from "@/app/lib/transaction";

/**
 * Wallets and SoulBadges in the admin panel. Every function here expects an open DB connection.
 *
 *   adjustWallet()  add, deduct or correct money  -> one line in the wallet history
 *   adjustBadges()  add, remove or correct badges -> one line in soulbadge_adjustments
 *
 * The browser sends a request id with every change. It becomes the transaction reference, so a
 * double click or a repeated request is done once. These changes never touch first-time cashback.
 */

export const MAX_WALLET_ADJUSTMENT = 100000; // rupees at once, to catch typing mistakes
export const MAX_BADGE_ADJUSTMENT = 100;
const PAGE_SIZE = 20;
const MANUAL_REASONS = ["ADMIN_CREDIT", "ADMIN_DEBIT", "CORRECTION"];

/** A problem the admin can fix. Everything else is a technical error. */
export class AdjustmentError extends Error {
  expected = true; // see inTransaction()
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

const roundMoney = (n) => Math.round(n * 100) / 100;
const rupees = (n) => `₹${n.toLocaleString("en-IN")}`;

function checkRequest({ userId, requestId, note }) {
  if (typeof userId !== "string" || !/^[0-9a-f]{24}$/i.test(userId)) throw new AdjustmentError("Invalid customer");
  if (typeof requestId !== "string" || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(requestId)) {
    throw new AdjustmentError("Invalid request. Please reload the page.");
  }
  const reason = typeof note === "string" ? note.trim() : "";
  if (reason.length < 3) throw new AdjustmentError("Please write a reason");
  if (reason.length > 300) throw new AdjustmentError("The reason is too long (300 characters at most)");
  return reason;
}

async function checkCustomer(userId, session) {
  if (!(await User.exists({ _id: userId, isDeleted: { $ne: true } }).session(session))) {
    throw new AdjustmentError("Customer not found", 404);
  }
}

const alreadyUsed = () => new AdjustmentError("This request was already used for another change. Please reload the page.", 409);

/**
 * @param {Object} admin - from requireAdminAuth()
 * @param {{userId, requestId, note, action: "CREDIT"|"DEBIT"|"CORRECTION", amount: number, expected?: number}} request
 *   amount: rupees to add or deduct, or the right balance for a correction.
 *   expected (correction only): the balance the admin saw. It is only compared, never saved.
 * @returns {Promise<{entry: Object, repeated: boolean}>}
 */
export async function adjustWallet(admin, request) {
  const note = checkRequest(request);
  const { userId, action, amount, expected } = request;
  const correcting = action === "CORRECTION";
  if (!correcting && action !== "CREDIT" && action !== "DEBIT") throw new AdjustmentError("Invalid action");
  if (typeof amount !== "number" || !Number.isFinite(amount) || roundMoney(amount) !== amount) {
    throw new AdjustmentError("Enter a valid amount in rupees, with 2 decimals at most");
  }
  if (amount < 0 || (!correcting && amount === 0)) {
    throw new AdjustmentError(correcting ? "The balance can not be below ₹0" : "The amount must be more than ₹0");
  }
  if (correcting && typeof expected !== "number") throw new AdjustmentError("Please reload the page and try again");
  const reason = correcting ? "CORRECTION" : `ADMIN_${action}`;
  const _id = `ADMIN:${request.requestId.toLowerCase()}`;

  return inTransaction(async (session) => {
    const done = await WalletTransaction.findById(_id).session(session).lean();
    if (done) {
      const same = String(done.userId) === userId.toLowerCase() && done.reason === reason && done.note === note &&
        (correcting ? done.balanceAfter : done.amount) === amount;
      if (!same) throw alreadyUsed();
      return { entry: walletEntry(done), repeated: true };
    }
    await checkCustomer(userId, session);

    const wallet = (await Wallet.findById(userId).session(session)) || new Wallet({ _id: userId });
    const before = wallet.balance;
    if (correcting && before !== expected) {
      throw new AdjustmentError(`The balance has changed to ${rupees(before)}. Please check it and try again.`, 409);
    }
    const change = correcting ? roundMoney(amount - before) : action === "CREDIT" ? amount : -amount;
    if (change === 0) throw new AdjustmentError(`The balance is already ${rupees(before)}`);
    if (Math.abs(change) > MAX_WALLET_ADJUSTMENT) {
      throw new AdjustmentError(`${rupees(MAX_WALLET_ADJUSTMENT)} is the most you can change at once`);
    }
    if (before + change < 0) throw new AdjustmentError(`The wallet only has ${rupees(before)}`);

    wallet.balance = roundMoney(before + change);
    await wallet.save({ session });
    const [entry] = await WalletTransaction.create(
      [{
        _id, userId, type: change > 0 ? "CREDIT" : "DEBIT", reason, amount: Math.abs(change),
        balanceBefore: before, balanceAfter: wallet.balance, note, adminId: admin._id, adminName: admin.email,
      }],
      { session }
    );
    return { entry: walletEntry(entry.toObject()), repeated: false };
  });
}

/**
 * The same for SoulBadges. action: "ADD", "REMOVE" or "CORRECTION" (count is then the right total).
 * Badges are never deleted: a removed badge stays in the list as removed. Free product rewards are
 * worked out again from the new count; one milestone still gives one reward, ever.
 */
export async function adjustBadges(admin, request) {
  const note = checkRequest(request);
  const { userId, action, count, expected } = request;
  const correcting = action === "CORRECTION";
  if (!correcting && action !== "ADD" && action !== "REMOVE") throw new AdjustmentError("Invalid action");
  if (!Number.isInteger(count) || count < (correcting ? 0 : 1)) throw new AdjustmentError("Enter a whole number of badges");
  if (correcting && typeof expected !== "number") throw new AdjustmentError("Please reload the page and try again");
  const type = correcting ? "CORRECTION" : `ADMIN_${action}`;
  const _id = `BADGE:${request.requestId.toLowerCase()}`;

  return inTransaction(async (session) => {
    const done = await SoulBadgeAdjustment.findById(_id).session(session).lean();
    if (done) {
      const same = String(done.userId) === userId.toLowerCase() && done.type === type && done.note === note &&
        (correcting ? done.countAfter : Math.abs(done.change)) === count;
      if (!same) throw alreadyUsed();
      return { entry: badgeEntry(done), repeated: true };
    }
    await checkCustomer(userId, session);

    // Written first, so that badge changes of one customer are counted one after the other
    await SoulBadgeAccount.updateOne({ _id: userId }, { $inc: { changes: 1 } }, { session, upsert: true });
    const before = await SoulBadge.countDocuments({ userId, status: "ACTIVE" }).session(session);
    if (correcting && before !== expected) {
      throw new AdjustmentError(`The customer now has ${before} SoulBadges. Please check it and try again.`, 409);
    }
    const change = correcting ? count - before : action === "ADD" ? count : -count;
    if (change === 0) throw new AdjustmentError(`The customer already has ${before} SoulBadges`);
    if (Math.abs(change) > MAX_BADGE_ADJUSTMENT) {
      throw new AdjustmentError(`${MAX_BADGE_ADJUSTMENT} badges is the most you can change at once`);
    }
    if (before + change < 0) throw new AdjustmentError(`The customer only has ${before} SoulBadges`);

    let badges;
    if (change > 0) {
      // seen: the "you've earned a SoulBadge" popup is only for orders
      badges = await SoulBadge.insertMany(
        Array.from({ length: change }, () => ({ _id: new mongoose.Types.ObjectId(), userId, addedByAdmin: true, seen: true })),
        { session }
      );
    } else {
      // Badges an admin added go first, then the newest ones
      badges = await SoulBadge.find({ userId, status: "ACTIVE" })
        .sort({ addedByAdmin: -1, createdAt: -1 }).limit(-change).select("_id").session(session).lean();
      await SoulBadge.updateMany(
        { _id: { $in: badges.map((b) => b._id) } },
        { $set: { status: "CANCELLED", cancelledAt: new Date(), removedByAdmin: true } },
        { session }
      );
    }
    await syncRewards(session, userId);
    const [entry] = await SoulBadgeAdjustment.create(
      [{
        _id, userId, type, countBefore: before, change, countAfter: before + change,
        badgeIds: badges.map((b) => b._id), note, adminId: admin._id, adminName: admin.email,
      }],
      { session }
    );
    return { entry: badgeEntry(entry.toObject()), repeated: false };
  });
}

/* ---------- Reading ---------- */

// The email says who it was; the end of the id is enough to tell two admins apart
const byAdmin = (e) => ({ adminName: e.adminName || null, adminRef: e.adminId ? `…${String(e.adminId).slice(-6)}` : null });

const walletEntry = (t) => ({
  _id: t._id, userId: t.userId, kind: t.reason, amount: t.type === "CREDIT" ? t.amount : -t.amount,
  before: t.balanceBefore ?? roundMoney(t.balanceAfter + (t.type === "CREDIT" ? -t.amount : t.amount)),
  after: t.balanceAfter, orderNumber: t.orderNumber || "", note: t.note || "", partial: t.status === "PARTIAL",
  createdAt: t.createdAt, ...byAdmin(t),
});

const badgeEntry = (a) => ({
  _id: a._id, userId: a.userId, kind: a.type, amount: a.change, before: a.countBefore, after: a.countAfter,
  note: a.note, createdAt: a.createdAt, ...byAdmin(a),
});

const earnedEntry = (b) => ({
  _id: String(b._id), userId: b.userId, kind: b.status === "ACTIVE" ? "EARNED" : b.removedByAdmin ? "REMOVED" : "ORDER_CANCELLED",
  orderNumber: b.orderNumber, createdAt: b.createdAt, cancelledAt: b.cancelledAt,
});

const freeProductEntry = (r) => ({
  _id: r._id, userId: r.userId, kind: r.status, milestone: r.milestone, productName: r.productName, size: r.size,
  orderNumber: r.redeemedOrderNumber, createdAt: r.redeemedAt || r.createdAt,
});

/** Customers with their balance and badges. */
export async function listRewardCustomers({ search = "", filter = "", min = null, max = null, sort = "", page = 1 }) {
  const match = { isDeleted: { $ne: true } };
  if (search) {
    const text = { $regex: search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" };
    match.$or = [{ name: text }, { email: text }, { $expr: { $regexMatch: { input: { $toString: "$_id" }, regex: text.$regex, options: "i" } } }];
  }
  if (filter === "eligible") match._id = { $in: await SoulBadgeReward.distinct("userId", { status: "AVAILABLE" }) };

  const numbers = {};
  if (filter === "withBalance") numbers.balance = { $gt: 0 };
  if (filter === "noBalance") numbers.balance = 0;
  if (filter === "withBadges") numbers.totalBadges = { $gt: 0 };
  const range = { ...(min !== null && { $gte: min }), ...(max !== null && { $lte: max }) };

  const order = { badges: { totalBadges: -1 }, name: { name: 1 }, newest: { createdAt: -1 } }[sort] || { balance: -1 };
  const first = (field) => ({ $ifNull: [{ $first: field }, 0] });
  const [result] = await User.aggregate([
    { $match: match },
    { $project: { name: 1, email: 1, createdAt: 1 } },
    { $lookup: { from: Wallet.collection.name, localField: "_id", foreignField: "_id", as: "wallet" } },
    { $lookup: { from: SoulBadgeAccount.collection.name, localField: "_id", foreignField: "_id", as: "account" } },
    {
      $project: {
        name: 1, email: 1, createdAt: 1,
        balance: first("$wallet.balance"), totalBadges: first("$account.totalBadges"),
      },
    },
    { $match: { $and: [numbers, Object.keys(range).length ? { balance: range } : {}] } },
    { $sort: { ...order, _id: 1 } },
    { $facet: { customers: [{ $skip: (page - 1) * PAGE_SIZE }, { $limit: PAGE_SIZE }], count: [{ $count: "total" }] } },
  ]);

  const rewards = await SoulBadgeReward.find({ userId: { $in: result.customers.map((c) => c._id) } }).select("userId status").lean();
  const total = result.count[0]?.total || 0;
  return {
    customers: result.customers.map((c) => {
      const own = rewards.filter((r) => String(r.userId) === String(c._id));
      return {
        ...c,
        available: own.filter((r) => r.status === "AVAILABLE").length,
        redeemed: own.filter((r) => r.status === "REDEEMED").length,
      };
    }),
    page, total, pages: Math.max(1, Math.ceil(total / PAGE_SIZE)),
  };
}

/** One customer, with the same numbers the customer sees and the complete history. Null if not found. */
export async function getRewardCustomer(userId) {
  const customer = await User.findOne({ _id: userId, isDeleted: { $ne: true } }).select("name email phone createdAt").lean();
  if (!customer) return null;
  const [wallet, soulBadges] = await Promise.all([getWalletSummary(userId), getBadgeSummary(userId)]);
  const [debt, transactions, adjustments] = await Promise.all([
    Wallet.findById(userId).select("owed").lean(),
    WalletTransaction.find({ userId }).sort({ createdAt: -1 }).lean(),
    SoulBadgeAdjustment.find({ userId }).sort({ createdAt: -1 }).lean(),
  ]);
  const { totalBadges, available, redeemed, remaining, current, badges, rewards } = soulBadges;
  return {
    customer,
    wallet: {
      balance: wallet.balance, owed: debt?.owed || 0, totalEarned: wallet.totalEarned,
      firstCashback: wallet.firstCashback.status, transactions: transactions.map(walletEntry),
    },
    soulBadges: {
      totalBadges, available, redeemed, remaining, current,
      adjustments: adjustments.map(badgeEntry),
      badges: badges.map((b) => ({ ...earnedEntry(b), addedByAdmin: Boolean(b.addedByAdmin) })).reverse(),
      rewards: rewards.map(freeProductEntry),
    },
  };
}

async function withCustomers(entries) {
  const users = await User.find({ _id: { $in: entries.map((e) => e.userId) } }).select("name email").lean();
  const byId = new Map(users.map((u) => [String(u._id), u]));
  return entries.map((e) => ({ ...e, customer: byId.get(String(e.userId)) || null }));
}

const HISTORY = {
  wallet: [WalletTransaction, {}, { createdAt: -1 }, walletEntry],
  walletManual: [WalletTransaction, { reason: { $in: MANUAL_REASONS } }, { createdAt: -1 }, walletEntry],
  badgesManual: [SoulBadgeAdjustment, {}, { createdAt: -1 }, badgeEntry],
  badgesEarned: [SoulBadge, { addedByAdmin: { $ne: true } }, { createdAt: -1 }, earnedEntry],
  freeProducts: [SoulBadgeReward, { status: { $ne: "LOCKED" } }, { updatedAt: -1 }, freeProductEntry],
};
export const isHistoryType = (type) => Object.hasOwn(HISTORY, type);

/** One page of the history of all customers, newest first. */
export async function getRewardHistory(type, page = 1, limit = PAGE_SIZE) {
  const [Model, filter, sort, toEntry] = HISTORY[type];
  const [found, total] = await Promise.all([
    Model.find(filter).sort({ ...sort, _id: 1 }).skip((page - 1) * limit).limit(limit).lean(),
    Model.countDocuments(filter),
  ]);
  return { entries: await withCustomers(found.map(toEntry)), page, total, pages: Math.max(1, Math.ceil(total / limit)) };
}

/** Totals and the latest manual changes, for the admin dashboard. Deleted customers are left out. */
export async function getRewardOverview() {
  const notDeleted = { $nin: await User.distinct("_id", { isDeleted: true }) };
  const [wallets, totalBadges, eligible, walletChanges, badgeChanges] = await Promise.all([
    Wallet.aggregate([
      { $match: { balance: { $gt: 0 }, _id: notDeleted } },
      { $group: { _id: null, customers: { $sum: 1 }, balance: { $sum: "$balance" } } },
    ]),
    SoulBadge.countDocuments({ status: "ACTIVE", userId: notDeleted }),
    SoulBadgeReward.distinct("userId", { status: "AVAILABLE", userId: notDeleted }),
    getRewardHistory("walletManual", 1, 5),
    getRewardHistory("badgesManual", 1, 5),
  ]);
  return {
    totals: {
      walletCustomers: wallets[0]?.customers || 0,
      walletBalance: roundMoney(wallets[0]?.balance || 0),
      badges: totalBadges,
      eligibleCustomers: eligible.length,
    },
    walletChanges: walletChanges.entries,
    badgeChanges: badgeChanges.entries,
  };
}
