import { asAdmin } from "@/app/lib/adminRoute";
import { adjustBadges } from "@/app/lib/adminRewards";

// POST /api/admin/rewards/badges { userId, requestId, action, count, expected?, note }
export async function POST(req) {
  return asAdmin(req, async (admin) => adjustBadges(admin, (await req.json().catch(() => null)) || {}));
}
