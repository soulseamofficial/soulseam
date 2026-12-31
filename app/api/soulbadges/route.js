import { NextResponse } from "next/server";
import { connectDB } from "@/app/lib/db";
import { getAuthUserFromCookies } from "@/app/lib/auth";
import { getBadgeSummary } from "@/app/lib/soulBadges";

// GET /api/soulbadges - badges, rewards and (when one is available) the products to pick from
export async function GET() {
  try {
    await connectDB();
    const user = await getAuthUserFromCookies();
    if (!user) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }
    return NextResponse.json({ success: true, ...(await getBadgeSummary(user._id)) });
  } catch (error) {
    console.error("[SoulBadges] Fetch error:", error);
    return NextResponse.json({ success: false, error: "Failed to load SoulBadges" }, { status: 500 });
  }
}
