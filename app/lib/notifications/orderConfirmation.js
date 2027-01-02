import Order from "@/app/models/Order";
import User from "@/app/models/User";
import GuestUser from "@/app/models/GuestUser";
import { runAfterResponse } from "@/app/lib/runAfterResponse";
import { SendError } from "./sendError";
import { sendSmtpEmail } from "./email";
import { sendWhatsAppTemplate, toWhatsAppNumber } from "./whatsapp";
import { buildOrderConfirmationEmail } from "./orderConfirmationEmail";

/**
 * WhatsApp and email "your order is confirmed" messages.
 *
 *   order confirmed -> notifyOrderConfirmed()      records the event once, sends after the response
 *   later           -> retryDueConfirmations()     messages that are waiting for another try
 *   admin           -> resendOrderConfirmation()   sends the ones that did not go out
 *
 * Progress is kept on the order in `confirmationNotice`, per channel:
 *   PENDING -> SENDING -> SENT, or FAILED / UNKNOWN / SKIPPED (see sendError.js)
 * Every step is one atomic update on the order, so two requests can never send the same message.
 * Older orders have no `confirmationNotice` and never get a message.
 */

const CHANNELS = ["email", "whatsapp"];
const MINUTE = 60 * 1000;
// Wait after try 1, 2, 3, 4. After try 5 it is FAILED. Short waits happen right away.
const RETRY_DELAYS_MS = [2000, 8000, 10 * MINUTE, 60 * MINUTE];
const WAIT_HERE_MS = 10 * 1000;
const STUCK_AFTER_MS = 5 * MINUTE;
const MAX_AGE_MS = 24 * 60 * MINUTE; // a confirmation that arrives days later only confuses

const field = (channel, name) => `confirmationNotice.${channel}.${name}`;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const rupees = (amount) => `₹${Number(amount || 0).toLocaleString("en-IN")}`;

export function getTrackingUrl(order) {
  const site = (process.env.SITE_URL?.trim() || "https://www.soulseamofficial.com").replace(/\/+$/, "");
  return `${site}/?track=${encodeURIComponent(order.orderNumber)}`;
}

/** The customer's registered email and phone, then what was given with the order. */
async function getContact(order) {
  const customer = order.userId
    ? await User.findById(order.userId).select("name email phone").lean()
    : order.guestUserId
      ? await GuestUser.findById(order.guestUserId).select("name email phone").lean()
      : null;
  return {
    name: order.shippingAddress?.fullName || customer?.name || "Customer",
    email: customer?.email || order.customer?.email || "",
    phone: customer?.phone || order.shippingAddress?.phone || "",
  };
}

async function send(channel, order) {
  const contact = await getContact(order);
  const date = new Date(order.createdAt).toLocaleDateString("en-IN", {
    day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata",
  });
  const amount = rupees(order.totalAmount);
  const trackingUrl = getTrackingUrl(order);

  if (channel === "email") {
    if (!/^\S+@\S+\.\S+$/.test(contact.email)) throw new SendError("SKIPPED", "The customer has no email address");
    const content = buildOrderConfirmationEmail({
      name: contact.name,
      orderNumber: order.orderNumber,
      date,
      amount,
      payOnDelivery: order.paymentMethod === "COD" && order.remainingCOD > 0 ? rupees(order.remainingCOD) : null,
      items: order.items.map((i) => `${i.quantity || 1} × ${i.name}${i.size ? ` (${i.size})` : ""}`),
      trackingUrl,
    });
    return sendSmtpEmail({ to: contact.email, ...content });
  }

  const template = process.env.WHATSAPP_ORDER_TEMPLATE?.trim();
  if (!template) throw new SendError("SKIPPED", "WhatsApp is not set up");
  const to = toWhatsAppNumber(contact.phone);
  if (!to) throw new SendError("SKIPPED", "The customer has no valid mobile number");
  return sendWhatsAppTemplate({
    to,
    template,
    language: process.env.WHATSAPP_TEMPLATE_LANG?.trim() || "en",
    // Same order as {{1}} to {{5}} in the template
    params: [contact.name, order.orderNumber, date, amount, trackingUrl],
  });
}

/** Send one channel, with quick retries. Only the request that gets the order from PENDING to SENDING sends. */
async function deliver(orderId, channel) {
  for (;;) {
    const order = await Order.findOneAndUpdate(
      { _id: orderId, [field(channel, "status")]: "PENDING", [field(channel, "nextTryAt")]: { $lte: new Date() } },
      { $set: { [field(channel, "status")]: "SENDING", [field(channel, "lastTryAt")]: new Date() }, $inc: { [field(channel, "attempts")]: 1 } },
      { new: true }
    )
      .select("+confirmationNotice")
      .lean();
    if (!order) return;

    const { attempts } = order.confirmationNotice[channel];
    const log = { orderNumber: order.orderNumber, channel, attempt: attempts };
    // Only finish what this try started
    const mine = { _id: orderId, [field(channel, "status")]: "SENDING", [field(channel, "attempts")]: attempts };

    try {
      if (order.orderStatus === "CANCELLED") throw new SendError("SKIPPED", "The order was cancelled");
      const messageId = await send(channel, order);
      await Order.updateOne(mine, {
        $set: { [field(channel, "status")]: "SENT", [field(channel, "sentAt")]: new Date(), [field(channel, "messageId")]: messageId },
        $unset: { [field(channel, "error")]: "", [field(channel, "nextTryAt")]: "" },
      });
      console.log("[NOTIFY] Order confirmation sent", log);
      return;
    } catch (error) {
      // Anything unexpected might have happened after sending, so it is not repeated
      let outcome = error instanceof SendError ? error.outcome : "UNKNOWN";
      const delay = RETRY_DELAYS_MS[attempts - 1];
      if (outcome === "RETRY" && delay === undefined) outcome = "FAILED";
      const message = String(error.message).slice(0, 300);

      await Order.updateOne(mine, {
        $set: {
          [field(channel, "status")]: outcome === "RETRY" ? "PENDING" : outcome,
          [field(channel, "error")]: message,
          ...(outcome === "RETRY" && { [field(channel, "nextTryAt")]: new Date(Date.now() + delay) }),
        },
      });
      if (outcome === "SKIPPED") console.log("[NOTIFY] Order confirmation skipped", { ...log, reason: message });
      else console.error("[NOTIFY] Order confirmation not sent", { ...log, outcome, error: message });

      if (outcome !== "RETRY" || delay > WAIT_HERE_MS) return;
      await sleep(delay + 50);
    }
  }
}

const deliverAll = (orderId) =>
  Promise.all(
    CHANNELS.map((channel) =>
      deliver(orderId, channel).catch((error) =>
        console.error("[NOTIFY] Error", { orderId: String(orderId), channel, error: error.message })
      )
    )
  );

/** Messages waiting for another try. There is no cron: this runs with new orders and the admin orders page. */
export async function retryDueConfirmations() {
  try {
    const now = new Date();
    const recent = { "confirmationNotice.queuedAt": { $gte: new Date(now - MAX_AGE_MS) } };

    // The server stopped while sending: nobody knows if the message went out
    for (const channel of CHANNELS) {
      await Order.updateMany(
        { ...recent, [field(channel, "status")]: "SENDING", [field(channel, "lastTryAt")]: { $lt: new Date(now - STUCK_AFTER_MS) } },
        { $set: { [field(channel, "status")]: "UNKNOWN", [field(channel, "error")]: "Stopped while sending" } }
      );
    }

    const due = await Order.find({
      ...recent,
      $or: CHANNELS.map((channel) => ({ [field(channel, "status")]: "PENDING", [field(channel, "nextTryAt")]: { $lte: now } })),
    })
      .select("_id")
      .limit(10)
      .lean();
    for (const order of due) await deliverAll(order._id);
  } catch (error) {
    console.error("[NOTIFY] Retry failed", { error: error.message });
  }
}

/**
 * Call once an order is saved as CONFIRMED. Safe to call any number of times.
 * Never throws: a message problem must not break an order.
 */
export async function notifyOrderConfirmed(orderId) {
  try {
    const now = new Date();
    const waiting = { status: "PENDING", attempts: 0, nextTryAt: now };
    const result = await Order.updateOne(
      { _id: orderId, orderStatus: "CONFIRMED", isDeleted: { $ne: true }, confirmationNotice: { $exists: false } },
      { $set: { confirmationNotice: { queuedAt: now, email: waiting, whatsapp: waiting } } }
    );
    if (result.modifiedCount === 0) return; // not confirmed, or already handled

    await runAfterResponse(async () => {
      await deliverAll(orderId);
      await retryDueConfirmations();
    });
  } catch (error) {
    console.error("[NOTIFY] Could not start order confirmation", { orderId: String(orderId), error: error.message });
  }
}

/**
 * Admin "Send again": only channels that did not go out. Sent messages are never repeated.
 * @returns {Promise<Object|null>} the order's confirmationNotice, or null if it has none
 */
export async function resendOrderConfirmation(orderId) {
  for (const channel of CHANNELS) {
    await Order.updateOne(
      { _id: orderId, isDeleted: { $ne: true }, [field(channel, "status")]: { $in: ["FAILED", "UNKNOWN", "SKIPPED", "PENDING"] } },
      { $set: { [field(channel, "status")]: "PENDING", [field(channel, "attempts")]: 0, [field(channel, "nextTryAt")]: new Date() } }
    );
  }
  await deliverAll(orderId);
  const order = await Order.findById(orderId).select("confirmationNotice").lean();
  return order?.confirmationNotice || null;
}
