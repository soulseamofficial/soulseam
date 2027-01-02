const escapeHtml = (value) =>
  String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const SERIF = "'Cormorant Garamond', Georgia, 'Times New Roman', serif";
const SANS = "Montserrat, 'Segoe UI', Helvetica, Arial, sans-serif";

const row = (label, value, strong) => `
  <tr>
    <td style="padding:12px 0;border-bottom:1px solid #eae3d5;color:#6f675a;font:400 14px ${SANS};">${label}</td>
    <td align="right" style="padding:12px 0;border-bottom:1px solid #eae3d5;color:#15120c;font:${strong ? 700 : 500} ${strong ? 16 : 14}px ${SANS};">${escapeHtml(value)}</td>
  </tr>`;

/**
 * Order confirmation email. Tables and inline styles on purpose: Gmail and Outlook need them.
 * @param {{name, orderNumber, date, amount, payOnDelivery, items: string[], trackingUrl}} details
 * @returns {{subject: string, html: string, text: string}}
 */
export function buildOrderConfirmationEmail({ name, orderNumber, date, amount, payOnDelivery, items, trackingUrl }) {
  const url = escapeHtml(trackingUrl);
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light">
  <title>Your SoulSeam order is confirmed</title>
</head>
<body style="margin:0;padding:0;background:#efeae0;">
  <div style="display:none;max-height:0;overflow:hidden;">Order ${escapeHtml(orderNumber)} is confirmed. Follow it every step of the way.</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#efeae0;">
    <tr><td align="center" style="padding:32px 12px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:580px;background:#fffdf8;">
        <tr><td align="center" bgcolor="#0b0906" style="padding:36px 24px 30px;background:#0b0906;border-bottom:3px solid #c9a45c;">
          <div style="color:#ffffff;font:400 34px ${SERIF};letter-spacing:8px;">SOUL SEAM</div>
          <div style="padding-top:10px;color:#e8c98a;font:400 13px ${SANS};">Every Seam Connects Your Soul</div>
        </td></tr>
        <tr><td style="padding:40px 32px 8px;">
          <h1 style="margin:0;color:#15120c;font:600 32px/1.2 ${SERIF};">Your order is confirmed</h1>
          <p style="margin:18px 0 0;color:#443e34;font:400 15px/1.7 ${SANS};">Dear ${escapeHtml(name)},<br>Thank you for choosing SoulSeam. We have your order and we are getting it ready with care.</p>
        </td></tr>
        <tr><td style="padding:20px 32px 0;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
            ${row("Order ID", orderNumber, true)}
            ${row("Order date", date)}
            ${items.map((item, index) => row(index === 0 ? (items.length > 1 ? "Items" : "Item") : "", item)).join("")}
            ${row("Order amount", amount, true)}
            ${payOnDelivery ? row("To pay on delivery", payOnDelivery) : ""}
          </table>
        </td></tr>
        <tr><td align="center" style="padding:34px 32px 12px;">
          <table role="presentation" cellpadding="0" cellspacing="0"><tr><td bgcolor="#c9a45c" style="border-radius:999px;background:#c9a45c;">
            <a href="${url}" style="display:inline-block;padding:15px 38px;color:#0b0906;font:600 15px ${SANS};text-decoration:none;">Track your order</a>
          </td></tr></table>
          <p style="margin:18px 0 0;color:#6f675a;font:400 12px/1.6 ${SANS};">You will need your Order ID and the phone number used for delivery.<br><a href="${url}" style="color:#7d6128;word-break:break-all;">${url}</a></p>
        </td></tr>
        <tr><td align="center" style="padding:28px 32px 34px;">
          <p style="margin:0;padding-top:22px;border-top:1px solid #eae3d5;color:#6f675a;font:400 12px/1.7 ${SANS};">Need help? Just reply to this email.<br>You received it because an order was placed at SoulSeam with this address.</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;

  const text = [
    `Dear ${name},`,
    "",
    "Your SoulSeam order is confirmed. Thank you for choosing us.",
    "",
    `Order ID: ${orderNumber}`,
    `Order date: ${date}`,
    ...items.map((item) => `Item: ${item}`),
    `Order amount: ${amount}`,
    ...(payOnDelivery ? [`To pay on delivery: ${payOnDelivery}`] : []),
    "",
    `Track your order: ${trackingUrl}`,
    "You will need your Order ID and the phone number used for delivery.",
    "",
    "Need help? Just reply to this email.",
    "SoulSeam",
  ].join("\n");

  return { subject: `Your SoulSeam order ${orderNumber} is confirmed`, html, text };
}
