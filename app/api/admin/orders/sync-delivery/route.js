import { NextResponse } from "next/server";
import { connectDB } from "@/app/lib/db";
import { requireAdminAuth } from "@/app/lib/adminAuth";
import { trackShipments } from "@/app/lib/delhivery";
import { rewardDeliveredOrder } from "@/app/lib/deliveryRewards";
import { runAfterResponse } from "@/app/lib/runAfterResponse";
import Order from "@/app/models/Order";

const BATCH_SIZE = 50; // orders per request
const MIN_AGE_MS = 10 * 60 * 1000; // do not ask again for 10 minutes

/**
 * POST /api/admin/orders/sync-delivery
 * Copies the latest Delhivery status onto shipped orders (admin-only).
 * Body: { orderId } refreshes one order now. No body refreshes orders still on the way.
 */
export async function POST(req) {
  try {
    const { authorized, error } = await requireAdminAuth(req);
    if (!authorized) {
      return NextResponse.json({ success: false, error: error || "Unauthorized" }, { status: 401 });
    }

    await connectDB();
    const { orderId } = await req.json().catch(() => ({}));

    const filter = { delhiveryWaybill: { $nin: [null, ""] }, isDeleted: { $ne: true } };
    if (orderId) {
      filter._id = String(orderId);
    } else {
      filter.orderStatus = { $in: ["CONFIRMED", "SHIPPED"] };
      filter.$or = [
        { delhiverySyncedAt: null },
        { delhiverySyncedAt: { $lt: new Date(Date.now() - MIN_AGE_MS) } },
      ];
    }

    const orders = await Order.find(filter)
      .sort({ delhiverySyncedAt: 1 })
      .limit(BATCH_SIZE)
      .select("delhiveryWaybill deliveredAt")
      .lean();
    if (orders.length === 0) return NextResponse.json({ success: true, orders: [] });

    const tracked = await trackShipments(orders.map((o) => o.delhiveryWaybill));

    const delivered = [];
    await Promise.all(
      orders.map(async (order) => {
        const info = tracked.get(order.delhiveryWaybill);
        const update = { delhiverySyncedAt: new Date() };
        if (info) {
          update.delhiveryDeliveryStatus = info.text;
          update.delhiveryStatusLocation = info.location;
          update.delhiveryStatusAt = info.at;
          if (info.deliveryStatus) update.delivery_status = info.deliveryStatus;
        }
        await Order.updateOne({ _id: order._id }, { $set: update }, { runValidators: true });

        // Move the order forward only. A cancelled or returned order is never changed here.
        if (info?.deliveryStatus === "IN_TRANSIT") {
          await Order.updateOne({ _id: order._id, orderStatus: "CONFIRMED" }, { $set: { orderStatus: "SHIPPED" } });
        } else if (info?.deliveryStatus === "DELIVERED") {
          const changed = await Order.updateOne(
            { _id: order._id, orderStatus: { $in: ["CONFIRMED", "SHIPPED"] } },
            { $set: { orderStatus: "DELIVERED", deliveredAt: order.deliveredAt || info.at || new Date() } }
          );
          if (changed.modifiedCount) delivered.push(order._id);
        }
      })
    );

    if (delivered.length > 0) {
      await runAfterResponse(async () => {
        for (const id of delivered) await rewardDeliveredOrder(id); // first-time cashback and SoulBadge
      });
    }

    const updated = await Order.find({ _id: { $in: orders.map((o) => o._id) } })
      .select("orderStatus deliveredAt delivery_status delhiveryDeliveryStatus delhiveryStatusLocation delhiveryStatusAt delhiverySyncedAt")
      .lean();
    return NextResponse.json({ success: true, orders: updated });
  } catch (error) {
    console.error("[Admin Sync Delivery] Error:", error.message);
    return NextResponse.json(
      { success: false, error: "Could not get the delivery status from Delhivery" },
      { status: 502 }
    );
  }
}
