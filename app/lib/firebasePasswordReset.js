const API = "https://identitytoolkit.googleapis.com/v1/accounts:";

async function callFirebase(action, body) {
  const res = await fetch(`${API}${action}?key=${process.env.NEXT_PUBLIC_FIREBASE_API_KEY}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
  });
  return res.ok ? res.json() : null;
}

/**
 * Reset emails open Firebase's own page, which saves the new password in Firebase only.
 * True when this password was set there through the emailed link, after the customer asked for a reset.
 *
 * Anyone can create a Firebase account for someone else's email, so a correct Firebase password
 * alone proves nothing. Firebase marks the email verified only when the emailed link is used.
 */
export async function isNewPasswordFromReset(user, password) {
  if (!user.email || !user.passwordResetRequestedAt) return false;
  try {
    const login = await callFirebase("signInWithPassword", { email: user.email, password, returnSecureToken: true });
    if (!login?.idToken) return false;
    const account = (await callFirebase("lookup", { idToken: login.idToken }))?.users?.[0];
    return (
      account?.email?.toLowerCase() === user.email &&
      account.emailVerified === true &&
      Number(account.passwordUpdatedAt) > new Date(user.passwordResetRequestedAt).getTime()
    );
  } catch (error) {
    console.error("Firebase password check failed:", error.message);
    return false;
  }
}
