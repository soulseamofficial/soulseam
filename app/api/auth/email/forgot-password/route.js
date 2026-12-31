import { randomBytes } from "crypto";
import { createUserWithEmailAndPassword, sendPasswordResetEmail, signOut } from "firebase/auth";
import { auth } from "../../../../lib/firebase";
import { connectDB } from "../../../../lib/db";
import User from "../../../../models/User";
import { NextResponse } from "next/server";

// Same answer whether or not the account exists
const SENT_MESSAGE = "If this email is registered, a password reset link has been sent. Please also check your spam folder.";

/**
 * Accounts live in MongoDB; Firebase is only used to send the reset email.
 * The link opens /reset-password (set as the action URL in the Firebase console).
 */
export async function POST(req) {
  try {
    const body = await req.json();
    const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";

    if (!email) {
      return NextResponse.json(
        { message: "Email required" },
        { status: 400 }
      );
    }

    await connectDB();
    if (!(await User.exists({ email }))) {
      return NextResponse.json({ message: SENT_MESSAGE }, { status: 200 });
    }

    // Firebase only emails addresses it knows, and our register page does not add them
    try {
      await createUserWithEmailAndPassword(auth, email, randomBytes(24).toString("hex"));
      await signOut(auth);
    } catch (error) {
      if (error.code !== "auth/email-already-in-use") throw error;
    }

    await sendPasswordResetEmail(auth, email);

    return NextResponse.json({ message: SENT_MESSAGE }, { status: 200 });
  } catch (error) {
    console.error("Forgot password error:", error.code || error.message);
    const tooMany = error.code === "auth/too-many-requests";
    return NextResponse.json(
      { message: tooMany ? "Too many requests. Please try again later." : "Could not send the reset email. Please try again." },
      { status: tooMany ? 429 : 500 }
    );
  }
}
