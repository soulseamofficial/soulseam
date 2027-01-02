import { asAdmin, pageOf } from "@/app/lib/adminRoute";
import { listRewardCustomers } from "@/app/lib/adminRewards";

const numberOrNull = (value) => (value && Number.isFinite(Number(value)) ? Number(value) : null);

// GET /api/admin/rewards/customers?search=&filter=&min=&max=&sort=&page=
export async function GET(req) {
  return asAdmin(req, () => {
    const params = new URL(req.url).searchParams;
    return listRewardCustomers({
      search: (params.get("search") || "").trim().slice(0, 100),
      filter: params.get("filter") || "",
      min: numberOrNull(params.get("min")),
      max: numberOrNull(params.get("max")),
      sort: params.get("sort") || "",
      page: pageOf(params),
    });
  });
}
