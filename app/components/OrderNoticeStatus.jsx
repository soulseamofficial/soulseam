"use client";

import { useState } from "react";

const LABELS = {
  PENDING: ["Waiting to send", "text-yellow-400"],
  SENDING: ["Sending", "text-yellow-400"],
  SENT: ["Sent", "text-green-400"],
  FAILED: ["Not sent", "text-red-400"],
  UNKNOWN: ["May not have arrived", "text-red-400"],
  SKIPPED: ["Not sent", "text-white/60"],
};

/** Admin order card: did the WhatsApp and email confirmation go out? */
export default function OrderNoticeStatus({ orderId, notice: initialNotice }) {
  const [notice, setNotice] = useState(initialNotice);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");

  const channels = [["Email", notice.email], ["WhatsApp", notice.whatsapp]];
  const canResend = channels.some(([, c]) => ["FAILED", "UNKNOWN", "SKIPPED", "PENDING"].includes(c?.status));

  const resend = async () => {
    setSending(true);
    setError("");
    try {
      const res = await fetch("/api/admin/orders/notifications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ orderId }),
      });
      const data = await res.json();
      if (!data.success) throw new Error(data.error);
      setNotice(data.confirmationNotice);
    } catch (err) {
      setError(err.message || "Could not send the message");
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="mb-4 p-4 rounded-xl bg-white/5 border border-white/10 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="font-semibold text-white/90">Order confirmation message</p>
        {canResend && (
          <button
            type="button"
            onClick={resend}
            disabled={sending}
            className="px-3 py-1.5 rounded-lg border border-white/20 text-xs font-semibold hover:bg-white/10 transition-colors disabled:opacity-50"
          >
            {sending ? "Sending..." : "Send again"}
          </button>
        )}
      </div>
      {channels.map(([name, channel]) => {
        const [label, color] = LABELS[channel?.status] || LABELS.PENDING;
        return (
          <p key={name} className="mt-2 text-white/70 break-words">
            {name}: <span className={`font-semibold ${color}`}>{label}</span>
            {channel?.status === "SENT"
              ? ` on ${new Date(channel.sentAt).toLocaleString("en-IN")}`
              : channel?.error && ` (${channel.error})`}
          </p>
        );
      })}
      {error && <p className="mt-2 text-red-400">{error}</p>}
    </div>
  );
}
