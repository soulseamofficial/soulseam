import { asAdmin, pageOf } from "@/app/lib/adminRoute";
import { AdjustmentError, getRewardHistory, isHistoryType } from "@/app/lib/adminRewards";

// GET /api/admin/rewards/history?type=wallet|walletManual|badgesManual|badgesEarned|freeProducts&page=1
export async function GET(req) {
  return asAdmin(req, async () => {
    const params = new URL(req.url).searchParams;
    const type = params.get("type") || "wallet";
    if (!isHistoryType(type)) throw new AdjustmentError("Invalid history type");
    return getRewardHistory(type, pageOf(params));
  });
}
