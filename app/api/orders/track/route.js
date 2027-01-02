import { NextResponse } from "next/server";
import { connectDB } from "@/app/lib/db";
import Order from "@/app/models/Order";

// 9876543210, +91 98765 43210 and 09876543210 are the same phone
const lastTenDigits = (value) => String(value ?? "").replace(/\D/g, "").slice(-10);

/**
 * POST /api/orders/track { orderId, phone } - order status for anyone, signed in or not.
 * Order numbers are easy to guess, so the phone on the order must match too. A wrong
 * phone and an unknown order get the same answer, and no address, phone or price is sent.
 */
export async function POST(req) {
  const body = await req.json().catch(() => null);
  const orderId = String(body?.orderId ?? "").replace(/[#\s]/g, "").toUpperCase();
  const phone = lastTenDigits(body?.phone);

  const isOrderNumber = /^SS\d{4,}$/.test(orderId);
  const isDatabaseId = /^[0-9A-F]{24}$/.test(orderId);
  if ((!isOrderNumber && !isDatabaseId) || phone.length !== 10) {
    return NextResponse.json(
      { success: false, error: "A valid Order ID and phone number are required" },
      { status: 400 }
    );
  }

  try {
    await connectDB();
    const order = await Order.findOne({
      ...(isOrderNumber ? { orderNumber: orderId } : { _id: orderId.toLowerCase() }),
      isDeleted: { $ne: true },
    })
      .select("orderNumber orderStatus createdAt delhiveryTrackingUrl shippingAddress.phone")
      .lean();

    if (!order || lastTenDigits(order.shippingAddress?.phone) !== phone) {
      return NextResponse.json({ success: false, error: "Order not found" }, { status: 404 });
    }

    return NextResponse.json({
      success: true,
      order: {
        _id: order._id,
        orderNumber: order.orderNumber,
        orderStatus: order.orderStatus,
        createdAt: order.createdAt,
        delhiveryTrackingUrl: order.delhiveryTrackingUrl,
      },
    });
  } catch (error) {
    console.error("[Track Order] Error:", error);
    return NextResponse.json({ success: false, error: "Failed to check the order" }, { status: 500 });
  }
}
