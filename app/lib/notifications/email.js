import nodemailer from "nodemailer";
import { SendError } from "./sendError";

// SMTP. Env: SMTP_HOST, SMTP_PORT (465), SMTP_USER, SMTP_PASS, EMAIL_FROM (optional).
// Gmail always sends from the account in SMTP_USER. Never log the password or the recipient.

export const isSmtpConfigured = () =>
  Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);

/**
 * @param {{to: string, subject: string, html: string, text: string, messageId?: string}} email
 * @returns {Promise<string>} the message id. Throws SendError.
 */
export async function sendSmtpEmail({ to, subject, html, text, messageId }) {
  if (!isSmtpConfigured()) throw new SendError("SKIPPED", "Email is not set up");

  const port = Number(process.env.SMTP_PORT) || 465;
  const transport = nodemailer.createTransport({
    host: process.env.SMTP_HOST.trim(),
    port,
    secure: port === 465,
    auth: {
      user: process.env.SMTP_USER.trim(),
      // Google shows app passwords with spaces in them
      pass: process.env.SMTP_PASS.replace(/\s/g, ""),
    },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 20000,
  });

  try {
    // Connect and log in first: a problem here means nothing was sent
    try {
      await transport.verify();
    } catch (error) {
      const refused = error.responseCode >= 500 || error.code === "EAUTH";
      throw new SendError(refused ? "FAILED" : "RETRY", `Email login failed (${error.responseCode || error.code || "no connection"})`);
    }

    try {
      const info = await transport.sendMail({
        from: { name: "SoulSeam", address: process.env.EMAIL_FROM?.trim() || process.env.SMTP_USER.trim() },
        to,
        subject,
        html,
        text,
        messageId,
      });
      return info.messageId;
    } catch (error) {
      if (error.responseCode) {
        throw new SendError(
          error.responseCode >= 500 ? "FAILED" : "RETRY",
          `Email was not accepted (${error.responseCode})`
        );
      }
      throw new SendError(error.code === "EENVELOPE" ? "FAILED" : "UNKNOWN", `Email connection broke (${error.code || error.name})`);
    }
  } finally {
    transport.close();
  }
}
