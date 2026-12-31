import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { connectDB } from "@/app/lib/db";
import { getAuthUserFromCookies } from "@/app/lib/auth";
import { claimReward, markRewardSeen } from "@/app/lib/cashback";

// POST /api/wallet/claim { rewardId, choice: "WALLET" | "COUPON" | "SEEN" }
// SEEN moves no money: it only stops the "credited to your wallet" popup from showing again.
export async function POST(req) {
  try {
    await connectDB();
    const user = await getAuthUserFromCookies();
    if (!user) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const { rewardId, choice } = await req.json().catch(() => ({}));
    if (typeof rewardId !== "string" || !mongoose.Types.ObjectId.isValid(rewardId) || !["WALLET", "COUPON", "SEEN"].includes(choice)) {
      return NextResponse.json({ success: false, error: "Invalid request" }, { status: 400 });
    }

    if (choice === "SEEN") {
      await markRewardSeen({ userId: user._id, rewardId });
      return NextResponse.json({ success: true });
    }

    const { claimed, reward } = await claimReward({ userId: user._id, rewardId, choice });
    if (!reward) {
      return NextResponse.json({ success: false, error: "Cashback not found" }, { status: 404 });
    }
    if (!claimed) {
      return NextResponse.json(
        { success: false, error: "This cashback has already been claimed or is no longer available", reward },
        { status: 409 }
      );
    }
    return NextResponse.json({ success: true, reward });
  } catch (error) {
    console.error("[Wallet Claim] Error:", error);
    return NextResponse.json({ success: false, error: "Failed to claim cashback" }, { status: 500 });
  }
}
