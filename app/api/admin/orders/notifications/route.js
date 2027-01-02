import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { connectDB } from "@/app/lib/db";
import { requireAdminAuth } from "@/app/lib/adminAuth";
import { resendOrderConfirmation, retryDueConfirmations } from "@/app/lib/notifications/orderConfirmation";

/**
 * POST /api/admin/orders/notifications (admin-only)
 * Body: { orderId } sends that order's confirmation again where it did not go out.
 * No body: tries the messages that are waiting for another try.
 */
export async function POST(req) {
  const { authorized, error } = await requireAdminAuth(req);
  if (!authorized) {
    return NextResponse.json({ success: false, error: error || "Unauthorized" }, { status: 401 });
  }

  try {
    await connectDB();
    const { orderId } = await req.json().catch(() => ({}));
    if (!orderId) {
      await retryDueConfirmations();
      return NextResponse.json({ success: true });
    }
    if (!mongoose.isValidObjectId(orderId)) {
      return NextResponse.json({ success: false, error: "Invalid order" }, { status: 400 });
    }
    const confirmationNotice = await resendOrderConfirmation(String(orderId));
    if (!confirmationNotice) {
      return NextResponse.json({ success: false, error: "This order has no confirmation message" }, { status: 404 });
    }
    return NextResponse.json({ success: true, confirmationNotice });
  } catch (err) {
    console.error("[Admin Order Notifications] Error:", err.message);
    return NextResponse.json({ success: false, error: "Could not send the message" }, { status: 500 });
  }
}
