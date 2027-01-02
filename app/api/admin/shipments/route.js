import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { connectDB } from "@/app/lib/db";
import { requireAdminAuth } from "@/app/lib/adminAuth";
import { getShipmentNews, markShipmentsSeen } from "@/app/lib/shipments";

async function asAdmin(req, work) {
  try {
    const { authorized, error } = await requireAdminAuth(req);
    if (!authorized) {
      return NextResponse.json({ success: false, error: error || "Unauthorized" }, { status: 401 });
    }
    await connectDB();
    return await work();
  } catch (error) {
    console.error("[ADMIN_SHIPMENTS]", error);
    return NextResponse.json({ success: false, error: "Failed to load shipments" }, { status: 500 });
  }
}

/** Shipments for the bell in the admin panel. */
export async function GET(req) {
  return asAdmin(req, async () => NextResponse.json({ success: true, ...(await getShipmentNews()) }));
}

/** Body: { items: [{ _id, at }] }. The admin has seen these. */
export async function POST(req) {
  return asAdmin(req, async () => {
    const { items } = await req.json().catch(() => ({}));
    const valid =
      Array.isArray(items) &&
      items.length <= 1000 &&
      items.every((i) => typeof i?._id === "string" && mongoose.isValidObjectId(i._id) && !isNaN(new Date(i.at)));
    if (!valid) return NextResponse.json({ success: false, error: "Invalid items" }, { status: 400 });
    await markShipmentsSeen(items);
    return NextResponse.json({ success: true });
  });
}
