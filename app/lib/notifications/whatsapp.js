import { SendError } from "./sendError";

// WhatsApp Cloud API (Meta). Env: WHATSAPP_PHONE_NUMBER_ID, WHATSAPP_ACCESS_TOKEN.
// Never log the token or a full phone number.

const GRAPH_URL = "https://graph.facebook.com/v23.0";
const TIMEOUT_MS = 15000;

// Too many messages, or a temporary problem at Meta
const TEMPORARY_CODES = new Set([1, 2, 4, 80007, 130429, 131000, 131016, 131048, 131056]);
// No connection was made, so nothing can have been sent
const NOT_CONNECTED = new Set(["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "ENETUNREACH", "UND_ERR_CONNECT_TIMEOUT"]);

/** Indian mobile number in WhatsApp format (919876543210), or null. */
export function toWhatsAppNumber(phone) {
  const digits = String(phone ?? "").replace(/\D/g, "").replace(/^0+/, "");
  const local = digits.length === 12 && digits.startsWith("91") ? digits.slice(2) : digits;
  return /^[6-9]\d{9}$/.test(local) ? `91${local}` : null;
}

/**
 * Send an approved template. Meta only allows shops to start a chat with a template.
 * @param {{to: string, template: string, language: string, params: string[]}} message
 * @returns {Promise<string>} the WhatsApp message id. Throws SendError.
 */
export async function sendWhatsAppTemplate({ to, template, language, params }) {
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();
  const token = process.env.WHATSAPP_ACCESS_TOKEN?.trim();
  if (!phoneNumberId || !token) throw new SendError("SKIPPED", "WhatsApp is not set up");

  let res;
  try {
    res = await fetch(`${GRAPH_URL}/${phoneNumberId}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        to,
        type: "template",
        template: {
          name: template,
          language: { code: language },
          components: [
            {
              type: "body",
              // Meta refuses line breaks and long gaps inside a value
              parameters: params.map((text) => ({ type: "text", text: String(text).replace(/\s+/g, " ").trim() })),
            },
          ],
        },
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
  } catch (error) {
    const code = error.cause?.code;
    throw new SendError(NOT_CONNECTED.has(code) ? "RETRY" : "UNKNOWN", `No answer from WhatsApp (${code || error.name})`);
  }

  const data = await res.json().catch(() => null);
  const messageId = data?.messages?.[0]?.id;
  if (res.ok && messageId) return messageId;
  if (res.ok) throw new SendError("UNKNOWN", "WhatsApp answered without a message id");

  const code = data?.error?.code;
  const temporary = res.status === 429 || res.status >= 500 || TEMPORARY_CODES.has(code);
  throw new SendError(
    temporary ? "RETRY" : "FAILED",
    `WhatsApp error ${code ?? res.status}: ${data?.error?.message || "unknown"}`
  );
}
