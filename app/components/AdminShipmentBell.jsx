"use client";

import { useCallback, useEffect, useRef, useState } from "react";

const REFRESH_MS = 60 * 1000;
const EMPTY = { problems: [], today: [], earlier: [] };

/** Bell in the admin panel: today's shipments, and prepaid orders that could not ship by themselves. */
export default function AdminShipmentBell() {
  const [news, setNews] = useState(EMPTY);
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const boxRef = useRef(null);
  const openRef = useRef(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/shipments", { credentials: "include", cache: "no-store" });
      const data = await res.json();
      if (!data.success) throw new Error(data.error);
      if (!openRef.current) setNews({ problems: data.problems, today: data.today, earlier: data.earlier });
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === "visible" && !openRef.current) load();
    };
    const first = setTimeout(refresh, 0);
    const timer = setInterval(refresh, REFRESH_MS);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [load]);

  const all = [...news.problems, ...news.today, ...news.earlier];
  const unseen = all.filter((i) => !i.seen);

  const show = () => {
    openRef.current = true;
    setOpen(true);
    if (unseen.length === 0) return;
    fetch("/api/admin/shipments", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ items: unseen.map(({ _id, at }) => ({ _id, at })) }),
    }).catch(() => {});
  };

  // New items stay marked while the list is open, and lose the highlight when it closes
  const hide = useCallback(() => {
    if (!openRef.current) return;
    openRef.current = false;
    setOpen(false);
    const seen = (items) => items.map((i) => ({ ...i, seen: true }));
    setNews((n) => ({ problems: seen(n.problems), today: seen(n.today), earlier: [] }));
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e) => e.key === "Escape" && hide();
    const onDown = (e) => !boxRef.current?.contains(e.target) && hide();
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onDown);
    };
  }, [open, hide]);

  const highlighted = unseen.length > 0 && !open;

  return (
    <div ref={boxRef} className="absolute top-5 right-36 z-50">
      <button
        type="button"
        onClick={open ? hide : show}
        aria-expanded={open}
        aria-label={highlighted ? `Shipments, ${unseen.length} new` : "Shipments"}
        className={`relative flex h-11 w-11 items-center justify-center rounded-full border transition-colors ${
          highlighted
            ? "border-[#e8c98a] bg-[#c9a45c] text-black shadow-[0_0_22px_rgba(201,164,92,0.55)]"
            : "border-white/20 bg-white/10 text-white hover:border-white/40"
        }`}
      >
        <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="M6 9a6 6 0 1 1 12 0c0 5 2 6 2 7H4c0-1 2-2 2-7M10 20a2 2 0 0 0 4 0" />
        </svg>
        {highlighted && (
          <span className="absolute -right-1.5 -top-1.5 min-w-5 rounded-full bg-red-600 px-1 text-center text-xs font-bold leading-5 text-white">
            {unseen.length > 99 ? "99+" : unseen.length}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Shipments"
          className="fixed right-4 top-20 max-h-[75vh] w-[min(420px,calc(100vw-2rem))] overflow-y-auto rounded-2xl border border-white/20 bg-[#111] p-5 text-left shadow-2xl"
        >
          <Section title="Needs your attention" items={news.problems} />
          <Section title="Today's shipments" items={news.today} empty="No shipments created today yet." />
          <Section title="Earlier, not seen yet" items={news.earlier} />
          {failed && <p className="mt-3 text-sm text-red-400">Could not load the latest shipments.</p>}
        </div>
      )}
    </div>
  );
}

function Section({ title, items, empty }) {
  if (items.length === 0 && !empty) return null;
  return (
    <section className="mb-5 last:mb-0">
      <h2 className="mb-3 text-lg font-bold text-white">
        {title}
        {items.length > 0 && ` (${items.length})`}
      </h2>
      {items.length === 0 && <p className="text-sm text-white/60">{empty}</p>}
      <ul className="space-y-2">
        {items.map((item) => (
          <li
            key={item._id}
            className={`rounded-xl border p-3 text-sm ${
              item.seen ? "border-white/10 bg-white/5" : "border-[#c9a45c] bg-[#c9a45c]/15"
            }`}
          >
            <div className="flex items-baseline justify-between gap-3">
              <a href={`/admin/orders?search=${encodeURIComponent(item.orderNumber || "")}`} className="font-bold text-[#e8c98a] underline">
                {item.orderNumber}
              </a>
              <span className="text-xs text-white/60">
                {new Date(item.at).toLocaleString("en-IN", {
                  day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata",
                })}
              </span>
            </div>
            <p className="mt-1 break-words text-white/90">
              {[item.customer, item.city].filter(Boolean).join(", ")}
            </p>
            <p className="text-white/60">
              {item.paymentMethod === "COD" ? "COD" : "Prepaid"} · ₹{Number(item.amount || 0).toLocaleString("en-IN")}
              {item.waybill && ` · ${item.auto ? "Automatic" : "Created by admin"}`}
            </p>
            {item.reason && <p className="mt-1 break-words text-red-300">{item.reason}</p>}
            {item.cancelled && (
              <p className="mt-1 text-red-300">Order cancelled. Cancel this shipment in Delhivery too.</p>
            )}
            {item.waybill && (
              <a href={item.trackingUrl} target="_blank" rel="noopener noreferrer" className="mt-1 inline-block text-white/80 underline">
                AWB {item.waybill}
              </a>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
