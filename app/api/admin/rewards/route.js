import { asAdmin } from "@/app/lib/adminRoute";
import { getRewardOverview } from "@/app/lib/adminRewards";

// GET /api/admin/rewards - totals and the latest manual changes
export async function GET(req) {
  return asAdmin(req, getRewardOverview);
}
