import { NextResponse } from "next/server";
import { connectDB } from "@/app/lib/db";
import { requireAdminAuth } from "@/app/lib/adminAuth";
import Order from "@/app/models/Order";
import { createShipment } from "@/app/lib/shipments";
import { isReadyToShip } from "@/app/lib/shippingRules";

/**
 * POST /api/admin/orders/[orderId]/create-shipment
 * Creates a Delhivery shipment for an order (admin-only)
 * 
 * CRITICAL SAFETY FEATURES:
 * - Hard safety checks: Order exists, payment allows shipping (see isReadyToShip)
 * - Atomic locking: Prevents double clicks and race conditions
 * - Lock release on failure: Prevents permanent blocking
 * - Used for COD, and for prepaid orders whose automatic shipment was held or failed (lib/shipments.js)
 */
export async function POST(req, { params }) {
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

    // STEP 3: HARD SAFETY CHECKS
    const order = await Order.findById(orderId);
    if (!order) {
      return NextResponse.json(
        { success: false, error: "Order not found" },
        { status: 404 }
      );
    }

    if (!isReadyToShip(order)) {
      return NextResponse.json(
        { success: false, error: "Cannot ship unpaid order" },
        { status: 400 }
      );
    }

    if (order.isShipmentCreated) {
      return NextResponse.json(
        { success: false, message: "Shipment already created" },
        { status: 200 }
      );
    }

    // Locks the order, calls Delhivery and saves the waybill, or releases the lock on failure
    const result = await createShipment(orderId);

    if (result.locked) {
      return NextResponse.json(
        { success: false, message: "Shipment already processed" },
        { status: 200 }
      );
    }

    if (!result.success) {
      return NextResponse.json(
        { success: false, error: result.error, details: result.rawResponse },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      message: "Shipment created successfully",
      shipment: {
        waybill: result.waybill,
        awb: result.waybill,
        trackingUrl: result.tracking_url,
        courierName: result.courier_name,
        deliveryStatus: result.delivery_status,
        isMock: result.isMock || false,
      },
    });
  } catch (error) {
    console.error("[Admin Create Shipment] Error:", error);
    return NextResponse.json(
      { success: false, error: "Failed to create shipment" },
      { status: 500 }
    );
  }
}
