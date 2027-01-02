import { asAdmin } from "@/app/lib/adminRoute";
import { AdjustmentError, getRewardCustomer } from "@/app/lib/adminRewards";

// GET /api/admin/rewards/customers/:userId - wallet, SoulBadges and the complete history
export async function GET(req, { params }) {
  return asAdmin(req, async () => {
    const { userId } = await params;
    const found = /^[0-9a-f]{24}$/i.test(userId) && (await getRewardCustomer(userId));
    if (!found) throw new AdjustmentError("Customer not found", 404);
    return found;
  });
}
