import Order from "@/app/models/Order";
import { settleUserOrders } from "@/app/lib/cashback";
import { settleOrderBadges } from "@/app/lib/soulBadges";
import { recordYearlyCustomer } from "@/app/lib/yearlyCustomers";

/**
 * Call once an order has become DELIVERED: first-time cashback, SoulBadge, and the yearly list.
 * Safe to call any number of times. Never throws: rewards must not break a delivery update.
 * Anything missed is picked up when the customer opens the wallet or the SoulBadges.
 */
export async function rewardDeliveredOrder(orderId) {
  try {
    const order = await Order.findById(orderId).select("userId").lean();
    if (!order?.userId) return; // guests have no account to reward
    await settleUserOrders(order.userId); // all of them, so the order delivered first comes first
    await settleOrderBadges(orderId);
    await recordYearlyCustomer(orderId);
  } catch (error) {
    console.error("[REWARDS] Delivery rewards failed", { orderId: String(orderId), error: error.message });
  }
}
