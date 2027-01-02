import { NextResponse } from "next/server";
import { connectDB } from "@/app/lib/db";
import { requireAdminAuth } from "@/app/lib/adminAuth";
import { getYearlyTotals } from "@/app/lib/yearlyCustomers";

/** Confirmed orders per year, for the admin dashboard and the year menu on the customers page. */
export async function GET(req) {
  try {
    const { authorized, error } = await requireAdminAuth(req);
    if (!authorized) {
      return NextResponse.json({ success: false, error: error || "Unauthorized" }, { status: 401 });
    }
    await connectDB();
    return NextResponse.json({ success: true, years: await getYearlyTotals() });
  } catch (error) {
    console.error("[ADMIN_YEARLY_STATS]", error);
    return NextResponse.json({ success: false, error: "Failed to load yearly totals" }, { status: 500 });
  }
}
