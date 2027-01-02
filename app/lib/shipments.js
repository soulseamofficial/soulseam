import Order from "@/app/models/Order";
import { sendOrderToDelhivery } from "@/app/lib/delhivery";
import { orderHasGenuinePrices } from "@/app/lib/cashback";
import { runAfterResponse } from "@/app/lib/runAfterResponse";

/**
 * Delhivery shipments.
 *
 *   prepaid order confirmed -> autoCreateShipment()   creates the shipment after the response, once
 *   COD order               -> nothing automatic; the admin decides with "Create Shipment"
 *   admin bell              -> getShipmentNews(), markShipmentsSeen()
 *
 * An order that needs a look first is HELD with a reason instead of being shipped. Nothing is tried
 * again automatically after Delhivery was asked: the admin checks the reason and uses "Create
 * Shipment". Older orders have no `shipmentNotice` and are never shipped automatically.
 */

const MINUTE = 60 * 1000;
const WAITING_TOO_LONG_MS = 2 * MINUTE; // the server stopped before it started
const STUCK_AFTER_MS = 5 * MINUTE; // the server stopped while asking Delhivery
const LIST_LIMIT = 50;

const PREPAID_CONFIRMED = {
  paymentMethod: "ONLINE",
  paymentStatus: "PAID",
  orderStatus: "CONFIRMED",
  isDeleted: { $ne: true },
};

/**
 * Create the shipment for one order. The lock on `isShipmentCreated` makes sure it is done once.
 * @param {{auto?: boolean}} options - auto: only if the order is still waiting for it
 * @returns {Promise<Object>} Delhivery's answer, or { locked: true } if it was already processed
 */
export async function createShipment(orderId, { auto = false } = {}) {
  const order = await Order.findOneAndUpdate(
    { _id: orderId, isShipmentCreated: false, ...(auto && { ...PREPAID_CONFIRMED, "shipmentNotice.status": "QUEUED" }) },
    { $set: { isShipmentCreated: true, "shipmentNotice.startedAt": new Date() } },
    { new: true }
  );
  if (!order) return { success: false, locked: true };

  let result;
  try {
    result = await sendOrderToDelhivery(order);
  } catch (error) {
    result = {
      success: false,
      error: error.name === "TimeoutError"
        ? "Delhivery did not answer in time. Check in Delhivery if the shipment exists before trying again."
        : error.message || "Shipment creation failed",
    };
  }

  if (!result.success) {
    result.error ||= "Shipment creation failed";
    await releaseFailed(orderId, result.error, auto);
    console.error("❌ Failed to create shipment (lock released):", { orderId: String(orderId), auto, error: result.error });
    return result;
  }

  await Order.updateOne(
    { _id: orderId },
    {
      $set: {
        delhiveryAWB: result.waybill,
        delivery_status: "CREATED",
        courierResponse: result,
        delhiveryWaybill: result.waybill,
        delhiveryCourierName: result.courier_name,
        delhiveryDeliveryStatus: result.delivery_status,
        delhiveryTrackingUrl: result.tracking_url,
        delhiverySent: true,
        delhiveryError: null,
        delivery_provider: "DELHIVERY",
        delhiveryTrackingId: result.waybill,
        delhiveryPartner: result.courier_name,
        "shipmentNotice.status": "CREATED",
        "shipmentNotice.auto": auto,
        "shipmentNotice.at": new Date(),
        "shipmentNotice.seen": !auto, // the admin already knows about a shipment they made
      },
      $unset: { "shipmentNotice.reason": "" },
    }
  );
  console.log("✅ Shipment created successfully:", { orderId: String(orderId), auto, waybill: result.waybill });
  return result;
}

const noticeOf = (status, reason) => ({
  "shipmentNotice.status": status,
  "shipmentNotice.reason": reason,
  "shipmentNotice.at": new Date(),
  "shipmentNotice.seen": false,
});

/** Let the admin try again, and say why it failed. */
const releaseFailed = (orderId, error, auto) =>
  Order.updateOne(
    { _id: orderId },
    {
      $set: {
        isShipmentCreated: false,
        delhiveryError: error,
        delhiverySent: false,
        delivery_status: "FAILED",
        ...(auto && noticeOf("FAILED", error)),
      },
    }
  );

/** Why a paid order should not ship before the admin has looked at it. Null if it can go. */
async function getHoldReason(order) {
  if (!order.items?.length) return "This order has no products.";
  if (order.stockStatus === "SHORT") {
    return `Sold out while the customer was paying: ${order.stockShort?.join(", ")}.`;
  }
  if (order.stockStatus === "PENDING") return "The stock could not be updated for this order.";
  if (order.freeProduct && order.freeProduct.status !== "REDEEMED") {
    return "The free SoulBadge product was not confirmed for this order.";
  }
  if (order.cashbackShortfall > 0) {
    return `₹${order.cashbackShortfall} of the cashback was already used on another order.`;
  }
  // The admin chooses the price of admin orders
  if (order.orderSource !== "ADMIN" && !(await orderHasGenuinePrices(order))) {
    return "The amount paid does not match the product prices or the coupon.";
  }
  return null;
}

async function processQueued(orderId) {
  try {
    const order = await Order.findOne({ _id: orderId, ...PREPAID_CONFIRMED, "shipmentNotice.status": "QUEUED" }).lean();
    if (!order) return; // cancelled or changed meanwhile
    const reason = await getHoldReason(order);
    if (!reason) {
      await createShipment(orderId, { auto: true });
      return;
    }
    await Order.updateOne(
      { _id: orderId, isShipmentCreated: false, "shipmentNotice.status": "QUEUED" },
      { $set: { ...noticeOf("HELD", reason), delhiveryError: `Not shipped automatically. ${reason}` } }
    );
  } catch (error) {
    console.error("[SHIPMENT] Automatic shipment failed", { orderId: String(orderId), error: error.message });
  }
}

/**
 * Call once an order is confirmed, after stock, cashback and badges are settled. Does nothing for
 * COD orders. Safe to call any number of times. Never throws: shipping must not break an order.
 * @param {string} [holdReason] - a problem the caller already knows about
 */
export async function autoCreateShipment(orderId, holdReason) {
  try {
    const result = await Order.updateOne(
      { _id: orderId, ...PREPAID_CONFIRMED, isShipmentCreated: false, shipmentNotice: { $exists: false } },
      {
        $set: {
          shipmentNotice: {
            status: holdReason ? "HELD" : "QUEUED", reason: holdReason, auto: true, at: new Date(), seen: false,
          },
          ...(holdReason && { delhiveryError: `Not shipped automatically. ${holdReason}` }),
        },
      }
    );
    if (result.modifiedCount === 1 && !holdReason) await runAfterResponse(() => processQueued(orderId));
  } catch (error) {
    console.error("[SHIPMENT] Could not queue shipment", { orderId: String(orderId), error: error.message });
  }
}

/** Finish work that was cut off by a server restart. */
async function recoverInterrupted() {
  const stuck = await Order.find({
    isShipmentCreated: true,
    delhiveryWaybill: null,
    "shipmentNotice.startedAt": { $lt: new Date(Date.now() - STUCK_AFTER_MS) },
    "shipmentNotice.status": { $ne: "CREATED" },
  }).select("_id").limit(LIST_LIMIT).lean();
  for (const { _id } of stuck) {
    await releaseFailed(
      _id,
      "Stopped while creating the shipment. Check in Delhivery if it exists before trying again.",
      true
    );
  }

  const waiting = await Order.find({
    ...PREPAID_CONFIRMED,
    isShipmentCreated: false,
    "shipmentNotice.status": "QUEUED",
    "shipmentNotice.at": { $lt: new Date(Date.now() - WAITING_TOO_LONG_MS) },
  }).select("_id").limit(10).lean();
  if (waiting.length > 0) {
    await runAfterResponse(async () => {
      for (const { _id } of waiting) await processQueued(_id);
    });
  }
}

const startOfToday = () =>
  new Date(`${new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date())}T00:00:00+05:30`);

/**
 * For the admin bell: prepaid orders that need a look, today's shipments (automatic and manual),
 * and automatic shipments from earlier days that nobody has seen yet.
 */
export async function getShipmentNews() {
  await recoverInterrupted();

  const today = startOfToday();
  const fields =
    "orderNumber customer shippingAddress paymentMethod totalAmount orderStatus delhiveryWaybill delhiveryTrackingUrl shipmentNotice";
  const find = (filter) =>
    Order.find({ isDeleted: { $ne: true }, ...filter }).select(fields).sort({ "shipmentNotice.at": -1 }).lean();

  const [problems, shipments] = await Promise.all([
    find({ "shipmentNotice.status": { $in: ["HELD", "FAILED"] }, orderStatus: "CONFIRMED", isShipmentCreated: false })
      .limit(LIST_LIMIT),
    find({
      "shipmentNotice.status": "CREATED",
      $or: [{ "shipmentNotice.at": { $gte: today } }, { "shipmentNotice.seen": false }],
    }),
  ]);

  const toItem = (order) => ({
    _id: order._id,
    orderNumber: order.orderNumber,
    customer: order.shippingAddress?.fullName || order.customer?.firstName || "Customer",
    city: order.shippingAddress?.city || "",
    paymentMethod: order.paymentMethod,
    amount: order.totalAmount,
    cancelled: order.orderStatus === "CANCELLED",
    waybill: order.delhiveryWaybill,
    trackingUrl: order.delhiveryTrackingUrl,
    auto: order.shipmentNotice.auto === true,
    reason: order.shipmentNotice.reason || null,
    at: order.shipmentNotice.at,
    seen: order.shipmentNotice.seen !== false,
  });
  return {
    problems: problems.map(toItem),
    today: shipments.filter((o) => o.shipmentNotice.at >= today).map(toItem),
    earlier: shipments.filter((o) => o.shipmentNotice.at < today).map(toItem),
  };
}

/** Only the orders the admin had on screen, so news that came in meanwhile stays highlighted. */
export async function markShipmentsSeen(items) {
  await Promise.all(
    items.map(({ _id, at }) =>
      Order.updateOne({ _id, "shipmentNotice.at": new Date(at) }, { $set: { "shipmentNotice.seen": true } })
    )
  );
}
