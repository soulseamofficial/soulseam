import mongoose from "mongoose";
import Order from "@/app/models/Order";
import User from "@/app/models/User";
import GuestUser from "@/app/models/GuestUser";
import SoulBadge from "@/app/models/SoulBadge";

/**
 * Customers per year. From 2027 each year has its own collection (2027_users, 2028_users, ...) with
 * one document per customer who has a confirmed order in that year. It is an extra list for the
 * admin: login, addresses, wallet and badges keep using `users`.
 *
 *   order confirmed or cancelled -> recordYearlyCustomer()  updates that customer
 *   admin opens a year           -> getYearlyCustomers()    updates the whole year, then reads it
 *
 * Every update is worked out again from the orders, so it is safe to repeat and corrects itself.
 * Years before 2027 are only read from the orders; nothing is saved for them.
 */

const FIRST_SAVED_YEAR = 2027;
const TIMEZONE = "Asia/Kolkata";
const CONFIRMED = { orderStatus: { $in: ["CONFIRMED", "SHIPPED", "DELIVERED"] }, isDeleted: { $ne: true } };

const yearOf = (date) => Number(new Intl.DateTimeFormat("en", { year: "numeric", timeZone: TIMEZONE }).format(date));
const startOf = (year) => new Date(`${year}-01-01T00:00:00+05:30`);
const isSaved = (year) => year >= FIRST_SAVED_YEAR && year <= yearOf(new Date());
const collectionOf = (year) => mongoose.connection.collection(`${year}_users`);

const customersFromOrders = (year, customer = {}) => [
  {
    $match: {
      ...CONFIRMED,
      createdAt: { $gte: startOf(year), $lt: startOf(year + 1) },
      $or: [{ userId: { $ne: null } }, { guestUserId: { $ne: null } }],
      ...customer,
    },
  },
  { $sort: { createdAt: 1 } },
  {
    $group: {
      _id: { $ifNull: ["$userId", "$guestUserId"] },
      userId: { $last: "$userId" },
      address: { $last: "$shippingAddress" },
      ordersCount: { $sum: 1 },
      deliveredCount: { $sum: { $cond: [{ $eq: ["$orderStatus", "DELIVERED"] }, 1, 0] } },
      totalAmount: { $sum: "$totalAmount" },
      firstOrderAt: { $first: "$createdAt" },
      lastOrderAt: { $last: "$createdAt" },
      lastOrderNumber: { $last: "$orderNumber" },
    },
  },
  { $lookup: { from: User.collection.name, localField: "_id", foreignField: "_id", as: "user" } },
  { $lookup: { from: GuestUser.collection.name, localField: "_id", foreignField: "_id", as: "guest" } },
  {
    $lookup: {
      from: SoulBadge.collection.name, localField: "_id", foreignField: "userId", as: "badges",
      pipeline: [{ $match: { status: "ACTIVE" } }, { $project: { _id: 1 } }],
    },
  },
  { $set: { person: { $first: { $concatArrays: ["$user", "$guest"] } } } },
  {
    $project: {
      customerType: { $cond: [{ $ifNull: ["$userId", false] }, "USER", "GUEST"] },
      name: firstFilled("$person.name", "$address.fullName"),
      email: firstFilled("$person.email"),
      phone: firstFilled("$person.phone", "$address.phone"),
      ordersCount: 1,
      deliveredCount: 1,
      soulBadges: { $size: "$badges" }, // all years together
      cashbackClaimed: { $gt: ["$person.cashbackClaimedOrderId", null] }, // the real mark is on the user
      totalAmount: 1,
      firstOrderAt: 1,
      lastOrderAt: 1,
      lastOrderNumber: 1,
    },
  },
];

function firstFilled(...fields) {
  return fields.reduceRight((rest, field) => ({ $cond: [{ $gt: [field, ""] }, field, rest] }), "");
}

/** Save the year's customers (or one customer) and remove those without a confirmed order left. */
async function syncYear(year, customerId, customer) {
  const syncedAt = new Date();
  const save = () =>
    Order.aggregate([
      ...customersFromOrders(year, customer),
      { $set: { syncedAt } },
      {
        $merge: {
          into: `${year}_users`,
          // An update that started earlier must not overwrite a newer one
          whenMatched: [{ $replaceWith: { $cond: [{ $gte: ["$$new.syncedAt", "$syncedAt"] }, "$$new", "$$ROOT"] } }],
          whenNotMatched: "insert",
        },
      },
    ]);
  try {
    await save();
  } catch (error) {
    if (error.code !== 11000) throw error;
    await save(); // two first orders at the same moment: the customer exists now
  }
  await collectionOf(year).deleteMany({ ...(customerId && { _id: customerId }), syncedAt: { $lt: syncedAt } });
}

/** Call after an order is confirmed or cancelled. Never throws: this list must not break an order. */
export async function recordYearlyCustomer(orderId) {
  try {
    const order = await Order.findById(orderId).select("userId guestUserId createdAt").lean();
    const customerId = order?.userId || order?.guestUserId;
    if (!customerId || !isSaved(yearOf(order.createdAt))) return;
    await syncYear(yearOf(order.createdAt), customerId, order.userId ? { userId: customerId } : { guestUserId: customerId });
  } catch (error) {
    console.error("[YEARLY_CUSTOMERS] Update failed", { orderId: String(orderId), error: error.message });
  }
}

/** Everyone with a confirmed order in that year. */
export async function getYearlyCustomers(year) {
  if (!isSaved(year)) return Order.aggregate(customersFromOrders(year));
  await syncYear(year);
  return collectionOf(year).find({}).toArray();
}

/** Confirmed orders and their value for each year, newest first. Always includes the current year. */
export async function getYearlyTotals() {
  const totals = await Order.aggregate([
    { $match: CONFIRMED },
    {
      $group: {
        _id: { $year: { date: "$createdAt", timezone: TIMEZONE } },
        orders: { $sum: 1 },
        amount: { $sum: "$totalAmount" },
      },
    },
    { $match: { _id: { $ne: null } } },
    { $project: { _id: 0, year: "$_id", orders: 1, amount: 1 } },
    { $sort: { year: -1 } },
  ]);
  const current = yearOf(new Date());
  return totals.some((t) => t.year === current) ? totals : [{ year: current, orders: 0, amount: 0 }, ...totals];
}
