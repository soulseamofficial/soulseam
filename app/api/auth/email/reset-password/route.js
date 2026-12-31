import bcrypt from "bcryptjs";
import { confirmPasswordReset, verifyPasswordResetCode } from "firebase/auth";
import { NextResponse } from "next/server";
import { auth } from "@/app/lib/firebase";
import { connectDB } from "@/app/lib/db";
import User from "@/app/models/User";

/** POST /api/auth/email/reset-password - { code, password }. The code comes from the emailed link. */
export async function POST(req) {
  try {
    const { code, password } = await req.json();

    if (!code || typeof code !== "string") {
      return NextResponse.json({ error: "This reset link is not valid. Please request a new one." }, { status: 400 });
    }
    if (typeof password !== "string" || password.length < 6) {
      return NextResponse.json({ error: "Password must be at least 6 characters" }, { status: 400 });
    }

    // Firebase tells us which email the link was sent to; never trust an email from the browser
    const email = (await verifyPasswordResetCode(auth, code)).toLowerCase();

    await connectDB();
    const user = await User.findOne({ email }).select("_id").lean();
    if (!user) {
      return NextResponse.json({ error: "No account found for this email" }, { status: 404 });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    await confirmPasswordReset(auth, code, password); // uses up the link
    await User.updateOne({ _id: user._id }, { $set: { passwordHash }, $unset: { passwordResetRequestedAt: 1 } }); // login checks this one

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Reset password error:", error.code || error.message);
    if (["auth/expired-action-code", "auth/invalid-action-code"].includes(error.code)) {
      return NextResponse.json(
        { error: "This reset link has expired or was already used. Please request a new one." },
        { status: 400 }
      );
    }
    return NextResponse.json({ error: "Could not reset the password. Please try again." }, { status: 500 });
  }
}
