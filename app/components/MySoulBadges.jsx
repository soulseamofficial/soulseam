"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { motion, useReducedMotion } from "framer-motion";
import SoulBadgeIcon from "./SoulBadgeIcon";
import FreeProductPicker from "./FreeProductPicker";
import { useFreshData } from "./useFreshData";
import { BADGES_PER_REWARD } from "../lib/soulBadgeRules";

const formatDate = (value) =>
  new Date(value).toLocaleDateString("en-IN", { year: "numeric", month: "short", day: "numeric" });

const STATUS = {
  LOCKED: { label: "Locked", className: "border-white/20 text-white/50" },
  AVAILABLE: { label: "Available", className: "border-amber-300/50 bg-amber-300/10 text-amber-200" },
  REDEEMED: { label: "Redeemed", className: "border-green-400/40 bg-green-400/10 text-green-300" },
};

export default function MySoulBadges() {
  const router = useRouter();
  const reduceMotion = useReducedMotion();
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(false);
  const [picking, setPicking] = useState(false);

  const load = useCallback(() => {
    fetch("/api/soulbadges", { credentials: "include" })
      .then((res) => res.json())
      .then((json) => (json?.success ? setData(json) : setFailed(true)))
      .catch(() => setFailed(true));
  }, []);
  useEffect(() => load(), [load]);
  useFreshData(load);

  if (failed && !data) return <div className="text-white/60 text-center py-8">Could not load your SoulBadges. Please refresh the page.</div>;
  if (!data) return <div className="text-white/60 text-center py-8">Loading SoulBadges...</div>;

  const { totalBadges, available, redeemed, unlocked, remaining, current, badges, rewards } = data;
  // Just reached a milestone: show the full 5 / 5 until the free product is used
  const full = available > 0 && current === 0;
  const shown = full ? BADGES_PER_REWARD : current;
  const percent = Math.round((shown / BADGES_PER_REWARD) * 100);
  const nextMilestone = totalBadges + remaining;
  const rows = rewards.some((r) => r.milestone === nextMilestone)
    ? rewards
    : [...rewards, { _id: "next", milestone: nextMilestone, status: "LOCKED" }];

  return (
    <div className="space-y-8">
      <div className="rounded-2xl border border-amber-300/25 bg-gradient-to-b from-amber-300/10 to-transparent p-5 sm:p-6">
        <h3 className="text-xs font-semibold uppercase tracking-[0.2em] text-amber-200/80">SoulSeam Loyalty Rewards</h3>
        <p className="mt-3 text-2xl font-bold text-white">
          SoulBadges: <span className="text-amber-300">{shown} / {BADGES_PER_REWARD}</span>
        </p>
        <div
          role="progressbar"
          aria-valuenow={percent}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Progress to your next free product"
          className="mt-4 h-3 overflow-hidden rounded-full bg-white/10"
        >
          <motion.div
            className="h-full rounded-full bg-gradient-to-r from-amber-600 via-amber-300 to-amber-100"
            initial={reduceMotion ? false : { width: 0 }}
            animate={{ width: `${percent}%` }}
            transition={{ duration: 0.9, ease: "easeOut" }}
          />
        </div>
        <p className="mt-1 text-right text-xs font-semibold text-white/60">{percent}%</p>
        {available > 0 && (
          <>
            <p className="mt-2 text-lg font-bold text-amber-200">Congratulations! You&apos;ve unlocked a FREE PRODUCT!</p>
            <button
              type="button"
              onClick={() => setPicking(true)}
              className="mt-4 w-full rounded-full bg-gradient-to-r from-amber-200 to-amber-400 px-8 py-3.5 font-bold text-black transition-transform hover:scale-[1.02] active:scale-[0.98] sm:w-auto"
            >
              Grab Now for FREE
            </button>
          </>
        )}
        {!full && (
          <p className="mt-3 text-white/80">
            You&apos;re just {remaining} {remaining === 1 ? "order" : "orders"} away from your {available > 0 ? "next " : ""}FREE SoulSeam product!
          </p>
        )}
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          ["Total SoulBadges", totalBadges],
          ["Free products unlocked", unlocked],
          ["Rewards redeemed", redeemed],
          ["Badges to next reward", remaining],
        ].map(([label, value]) => (
          <div key={label} className="rounded-2xl border border-white/10 bg-black/40 p-4">
            <p className="text-2xl font-bold text-white">{value}</p>
            <p className="mt-1 text-xs text-white/60">{label}</p>
          </div>
        ))}
      </div>

      <div>
        <h3 className="mb-4 text-sm font-bold uppercase tracking-wider text-white/90">My Badges</h3>
        <div className="grid grid-cols-3 gap-4 sm:grid-cols-5">
          {badges.map((b, i) => (
            <motion.div
              key={b._id}
              className="text-center"
              initial={reduceMotion ? false : { opacity: 0, scale: 0.4, rotate: -40 }}
              animate={{ opacity: 1, scale: 1, rotate: 0 }}
              transition={{ type: "spring", stiffness: 170, damping: 14, delay: Math.min(i, 10) * 0.07 }}
            >
              <SoulBadgeIcon size={72} locked={b.status === "CANCELLED"} className="mx-auto" />
              <p className="mt-1.5 text-xs font-bold text-white/90">{b.orderNumber || "SoulSeam"}</p>
              <p className="text-[11px] text-white/55">{b.status === "CANCELLED" ? (b.removedByAdmin ? "Removed by SoulSeam" : "Order cancelled") : formatDate(b.createdAt)}</p>
            </motion.div>
          ))}
          {!full && Array.from({ length: Math.min(remaining, BADGES_PER_REWARD) }, (_, i) => (
            <div key={`empty-${i}`} className="text-center">
              <SoulBadgeIcon size={72} locked className="mx-auto" />
              <p className="mt-1.5 text-[11px] text-white/40">Next order</p>
            </div>
          ))}
        </div>
      </div>

      <div className="space-y-3">
        <h3 className="text-sm font-bold uppercase tracking-wider text-white/90">Free Product Rewards</h3>
        {rows.map((r) => (
          <div key={r._id} className="flex items-center justify-between gap-4 rounded-2xl border border-white/10 bg-black/40 p-4">
            <div className="min-w-0 text-sm">
              <p className="font-bold text-white">{r.milestone} SoulBadges: 1 free product</p>
              {r.status === "REDEEMED" && (
                <p className="text-white/60">
                  {r.productName} ({r.size}) · Order {r.redeemedOrderNumber} · {formatDate(r.redeemedAt)}
                </p>
              )}
            </div>
            <span className={`shrink-0 rounded-full border px-3 py-1 text-xs font-bold ${STATUS[r.status].className}`}>
              {STATUS[r.status].label}
            </span>
          </div>
        ))}
      </div>
      <p className="text-xs leading-relaxed text-white/50">
        You get 1 SoulBadge for each order once it is delivered. Rewards can not be exchanged for cash.
      </p>

      {picking && (
        <FreeProductPicker products={data.products} onClose={() => setPicking(false)} onPicked={() => router.push("/cart")} />
      )}
    </div>
  );
}
