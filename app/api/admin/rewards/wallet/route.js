import { asAdmin } from "@/app/lib/adminRoute";
import { adjustWallet } from "@/app/lib/adminRewards";

// POST /api/admin/rewards/wallet { userId, requestId, action, amount, expected?, note }
export async function POST(req) {
  return asAdmin(req, async (admin) => adjustWallet(admin, (await req.json().catch(() => null)) || {}));
}
