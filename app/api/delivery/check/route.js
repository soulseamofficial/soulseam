import { NextResponse } from "next/server";
import { checkPincode } from "@/app/lib/delhivery";

/** POST /api/delivery/check - does Delhivery deliver to this pincode? Used by the checkout page. */
export async function POST(req) {
  const body = await req.json().catch(() => null);
  const pin = String(body?.address?.pin || "");
  if (!/^\d{6}$/.test(pin)) {
    return NextResponse.json({ error: "Valid 6-digit PIN code is required" }, { status: 400 });
  }

  try {
    return NextResponse.json(await checkPincode(pin));
  } catch (error) {
    // Checkout shows a message but does not block the order
    console.error("[Delivery Check] Error:", error.message);
    return NextResponse.json({ error: "Unable to check delivery" }, { status: 503 });
  }
}
