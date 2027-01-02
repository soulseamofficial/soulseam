import { NextResponse } from "next/server";
import { connectDB } from "@/app/lib/db";
import { requireAdminAuth } from "@/app/lib/adminAuth";

/**
 * Run work(admin) for a logged-in admin and send its result as JSON. An error with a `status` is
 * shown to the admin; anything else becomes a general message.
 */
export async function asAdmin(req, work) {
  const send = (body, status) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
  try {
    const { authorized, admin, error } = await requireAdminAuth(req);
    if (!authorized) return send({ success: false, error: error || "Unauthorized" }, 401);
    await connectDB();
    return send({ success: true, ...(await work(admin)) }, 200);
  } catch (error) {
    if (error.status) return send({ success: false, error: error.message }, error.status);
    console.error("[ADMIN_REWARDS]", error.message);
    return send({ success: false, error: "Something went wrong. Please try again." }, 500);
  }
}

/** A page number from the address, 1 if it is missing or wrong. */
export const pageOf = (params) => Math.min(Math.max(1, parseInt(params.get("page"), 10) || 1), 100000);
