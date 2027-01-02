import { NextResponse } from "next/server";
import { connectDB } from "@/app/lib/db";
import { getAuthUserFromCookies } from "@/app/lib/auth";
import { getWalletSummary, quoteCashback } from "@/app/lib/cashback";

// POST /api/wallet/quote { items: [{ productId, quantity }] }
// For the checkout page: what the cart will earn, and what the user can spend.
export async function POST(req) {
  try {
    await connectDB();
    const { items } = await req.json().catch(() => ({}));
    const earn = Array.isArray(items) && items.length > 0 ? await quoteCashback(items) : null;

    const user = await getAuthUserFromCookies();
    const summary = user ? await getWalletSummary(user._id) : null;
    const canEarn = !summary || summary.firstCashback.status === "ELIGIBLE"; // once per customer
    return NextResponse.json({
      success: true,
      loggedIn: Boolean(user),
      earnAmount: (canEarn && earn?.amount) || 0,
      earnMode: earn?.mode || null,
      balance: summary?.balance || 0,
      coupons: (summary?.rewards || [])
        .filter((r) => r.status === "AVAILABLE_COUPON")
        .map((r) => ({ rewardId: r._id, amount: r.amount, couponCode: r.couponCode, expiresAt: r.expiresAt })),
    });
  } catch (error) {
    console.error("[Wallet Quote] Error:", error);
    return NextResponse.json({ success: false, error: "Failed to load cashback" }, { status: 500 });
  }
}
