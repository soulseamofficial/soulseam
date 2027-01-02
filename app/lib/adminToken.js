import jwt from "jsonwebtoken";

// The admin_token cookie: a signed token, not the admin's database id. An id alone is never a
// login. No database here, because proxy.js uses this too.
export const ADMIN_SESSION_SECONDS = 60 * 60 * 24 * 7;

export function signAdminToken(adminId) {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error("JWT_SECRET missing");
  return jwt.sign({ adminId: String(adminId) }, secret, { expiresIn: ADMIN_SESSION_SECONDS });
}

/** The admin's id, or null if the token is wrong, expired, or belongs to a customer. */
export function readAdminToken(token) {
  try {
    const { adminId } = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ["HS256"] });
    return typeof adminId === "string" ? adminId : null;
  } catch {
    return null;
  }
}
