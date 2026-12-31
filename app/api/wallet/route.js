import { NextResponse } from "next/server";
import { connectDB } from "@/app/lib/db";
import { getAuthUserFromCookies } from "@/app/lib/auth";
import { getWalletSummary } from "@/app/lib/cashback";

// GET /api/wallet - balance, rewards and history of the logged-in user
export async function GET() {
  try {
    await connectDB();
    const user = await getAuthUserFromCookies();
    if (!user) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }
    return NextResponse.json({ success: true, ...(await getWalletSummary(user._id)) });
  } catch (error) {
    console.error("[Wallet] Fetch error:", error);
    return NextResponse.json({ success: false, error: "Failed to load wallet" }, { status: 500 });
  }
}
