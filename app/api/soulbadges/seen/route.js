import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { connectDB } from "@/app/lib/db";
import { getAuthUserFromCookies } from "@/app/lib/auth";
import { markBadgesSeen } from "@/app/lib/soulBadges";

const strings = (list) => (Array.isArray(list) ? list.filter((x) => typeof x === "string").slice(0, 200) : []);

// POST /api/soulbadges/seen { badgeIds, rewardIds } - only stops the popup from showing again
export async function POST(req) {
  try {
    await connectDB();
    const user = await getAuthUserFromCookies();
    if (!user) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }
    const body = await req.json().catch(() => ({}));
    await markBadgesSeen({
      userId: user._id,
      badgeIds: strings(body?.badgeIds).filter((id) => mongoose.isValidObjectId(id)),
      rewardIds: strings(body?.rewardIds),
    });
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("[SoulBadges Seen] Error:", error);
    return NextResponse.json({ success: false, error: "Failed to update" }, { status: 500 });
  }
}
