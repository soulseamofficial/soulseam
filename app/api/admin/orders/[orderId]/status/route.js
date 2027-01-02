import { NextResponse } from "next/server";
import { connectDB } from "@/app/lib/db";
import { requireAdminAuth } from "@/app/lib/adminAuth";
import Order from "@/app/models/Order";
import { reverseOrderCashback } from "@/app/lib/cashback";
import { reverseOrderBadges } from "@/app/lib/soulBadges";
import { cancelUnshippedOrder, settleOrderStock } from "@/app/lib/orderStock";
import { notifyOrderConfirmed } from "@/app/lib/notifications/orderConfirmation";
import { recordYearlyCustomer } from "@/app/lib/yearlyCustomers";
import { rewardDeliveredOrder } from "@/app/lib/deliveryRewards";
import { autoCreateShipment } from "@/app/lib/shipments";

export async function PATCH(req, { params }) {
  try {
    const { orderId } = await params;
    if (!orderId) {
      return NextResponse.json(
        { success: false, error: "Order ID is required" },
        { status: 400 }
      );
    }

    // Verify admin authentication
    const { authorized, error } = await requireAdminAuth(req);
    if (!authorized) {
      return NextResponse.json(
        { success: false, error: error || "Unauthorized" },
        { status: 401 }
      );
    }

    await connectDB();

    const { orderStatus } = await req.json();

    if (!orderStatus) {
      return NextResponse.json(
        { success: false, error: "Order status is required" },
        { status: 400 }
      );
    }

    // Validate order status
    const validStatuses = ["CREATED", "CONFIRMED", "SHIPPED", "DELIVERED", "CANCELLED", "RTO_RETURNED"];
    if (!validStatuses.includes(orderStatus)) {
      return NextResponse.json(
        { success: false, error: "Invalid order status" },
        { status: 400 }
      );
    }

    // Find order
    const order = await Order.findById(orderId);
    if (!order) {
      return NextResponse.json(
        { success: false, error: "Order not found" },
        { status: 404 }
      );
    }

    // Prepare update data
    const updateData = {
      orderStatus,
    };

    // If status is DELIVERED and deliveredAt is not set, set it now
    if (orderStatus === "DELIVERED" && !order.deliveredAt) {
      updateData.deliveredAt = new Date();
    }

    const stockReturned = orderStatus === "CANCELLED" && (await cancelUnshippedOrder(orderId));

    // Update order
    await Order.findByIdAndUpdate(orderId, { $set: updateData });

    // Take back earned cashback and SoulBadge, and return what was spent
    if (orderStatus === "CANCELLED" || orderStatus === "RTO_RETURNED") {
      await reverseOrderCashback(orderId);
      await reverseOrderBadges(orderId);
    } else {
      await settleOrderStock(orderId); // an admin order that is confirmed now
      if (order.orderStatus === "CREATED") {
        await notifyOrderConfirmed(orderId);
        await autoCreateShipment(orderId); // only if it is now confirmed and prepaid
      }
      if (orderStatus === "DELIVERED") await rewardDeliveredOrder(orderId); // first-time cashback and SoulBadge
    }
    await recordYearlyCustomer(orderId);

    // Read again: an automatic shipment may have been created meanwhile
    const shipped = orderStatus === "CANCELLED" && (await Order.exists({ _id: orderId, isShipmentCreated: true }));

    return NextResponse.json({
      success: true,
      message: `Order status updated to ${orderStatus}${stockReturned ? ". Stock was added back." : ""}${
        shipped ? " A shipment was already created. Cancel it in Delhivery too." : ""
      }`,
      stockReturned,
      deliveredAt: updateData.deliveredAt || order.deliveredAt,
    });
  } catch (error) {
    console.error("[Admin Update Order Status] Error:", error);
    return NextResponse.json(
      { success: false, error: "Failed to update order status" },
      { status: 500 }
    );
  }
}
