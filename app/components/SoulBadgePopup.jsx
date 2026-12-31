"use client";

import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { motion, useReducedMotion } from "framer-motion";
import SoulBadgeIcon from "./SoulBadgeIcon";
import FreeProductPicker from "./FreeProductPicker";
import { BADGES_PER_REWARD } from "../lib/soulBadgeRules";

const POLL_EVERY_MS = 3000;
const POLL_TIMES = 20;

const cashbackPopupIsOpen = () => Boolean(document.getElementById("cashback-title"));

/**
 * "You've earned a SoulBadge" and "You've unlocked a free product". Each is shown once.
 * @param {string} waitForOrderId - right after checkout: keep checking until this order's badge is ready
 * @param {Function} onDone - called when the popup is closed
 */
export default function SoulBadgePopup({ waitForOrderId = null, onDone }) {
  const router = useRouter();
  const reduceMotion = useReducedMotion();
  const [data, setData] = useState(null);
  const [picking, setPicking] = useState(false);

  useEffect(() => {
    let stopped = false;
    let timer;
    // One popup at a time: the cashback popup goes first
    const show = (found) => {
      if (stopped) return;
      if (cashbackPopupIsOpen()) timer = setTimeout(() => show(found), 400);
      else setData(found);
    };
    const look = async (left) => {
      try {
        const res = await fetch("/api/soulbadges", { credentials: "include" });
        if (res.status === 401 || stopped) return; // guests have no badges
        const json = await res.json();
        const badges = (json.badges || []).filter((b) => b.status === "ACTIVE" && !b.seen);
        const rewards = (json.rewards || []).filter((r) => r.status === "AVAILABLE" && !r.seen);
        const ready = waitForOrderId ? badges.some((b) => b._id === waitForOrderId) : badges.length + rewards.length > 0;
        if (stopped) return;
        if (ready) {
          timer = setTimeout(() => show({ ...json, newBadges: badges, newRewards: rewards }), 1200);
          return;
        }
      } catch {
        // try again below
      }
      if (waitForOrderId && left > 0 && !stopped) timer = setTimeout(() => look(left - 1), POLL_EVERY_MS);
    };
    look(POLL_TIMES);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [waitForOrderId]);

  const close = useCallback(() => {
    if (data) {
      fetch("/api/soulbadges/seen", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ badgeIds: data.newBadges.map((b) => b._id), rewardIds: data.newRewards.map((r) => r._id) }),
        keepalive: true,
      }).catch(() => {});
    }
    setData(null);
    setPicking(false);
    onDone?.();
  }, [data, onDone]);

  useEffect(() => {
    if (!data || picking) return;
    const onKey = (e) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      close();
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [data, picking, close]);

  if (!data) return null;
  if (picking) {
    return (
      <FreeProductPicker
        products={data.products}
        onClose={close}
        onPicked={() => {
          close();
          router.push("/cart");
        }}
      />
    );
  }

  const unlocked = data.newRewards.length > 0;
  const lit = unlocked ? BADGES_PER_REWARD : data.current || BADGES_PER_REWARD; // 0 = a set was just completed
  return createPortal(
    <div
      className="fixed inset-0 z-[10005] flex items-center justify-center bg-black/85 p-4 backdrop-blur-md"
      onClick={(e) => e.target === e.currentTarget && close()}
    >
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-labelledby="soulbadge-title"
        className="relative max-h-[90vh] w-full max-w-md overflow-y-auto overflow-x-hidden rounded-3xl border border-amber-200/25 bg-gradient-to-b from-zinc-900 via-black to-black px-6 py-9 text-center text-white shadow-[0_25px_90px_rgba(251,191,36,0.18)] sm:px-9"
        initial={reduceMotion ? false : { opacity: 0, scale: 0.9, y: 30 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ type: "spring", stiffness: 260, damping: 24 }}
      >
        <button type="button" onClick={close} aria-label="Close" className="absolute right-4 top-3 p-2 text-2xl leading-none text-white/50 hover:text-white">
          ×
        </button>
        <motion.div
          className="mx-auto w-fit drop-shadow-[0_0_35px_rgba(251,191,36,0.45)]"
          initial={reduceMotion ? false : { scale: 0, rotate: -200 }}
          animate={{ scale: 1, rotate: 0 }}
          transition={{ type: "spring", stiffness: 120, damping: 13, delay: 0.15 }}
        >
          <SoulBadgeIcon size={132} />
        </motion.div>

        <h2 id="soulbadge-title" className="mt-5 text-3xl font-bold leading-tight">
          {unlocked ? `AMAZING! You've collected ${BADGES_PER_REWARD} SoulBadges!` : "Congratulations! You've earned a SoulBadge!"}
        </h2>
        {unlocked && <p className="mt-3 text-xl font-extrabold text-amber-300">You&apos;ve unlocked a FREE PRODUCT!</p>}

        <div className="mt-6 flex justify-center gap-2">
          {Array.from({ length: BADGES_PER_REWARD }, (_, i) => (
            <motion.span
              key={i}
              initial={reduceMotion ? false : { opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.5 + i * 0.1 }}
            >
              <SoulBadgeIcon size={42} locked={i >= lit} />
            </motion.span>
          ))}
        </div>

        {unlocked ? (
          <>
            <button
              type="button"
              onClick={() => setPicking(true)}
              className="mt-7 w-full rounded-full bg-gradient-to-r from-amber-200 to-amber-400 py-3.5 font-bold text-black transition-transform hover:scale-[1.02] active:scale-[0.98]"
            >
              Grab Now for FREE
            </button>
            <button type="button" onClick={close} className="mt-3 w-full py-2 text-sm font-semibold text-white/60 hover:text-white">
              Keep it for later
            </button>
          </>
        ) : (
          <>
            <p className="mt-5 text-white/75">
              {data.remaining} more {data.remaining === 1 ? "order" : "orders"} until your next free SoulSeam product.
            </p>
            <button
              type="button"
              onClick={close}
              className="mt-6 w-full rounded-full bg-white py-3.5 font-bold text-black transition-transform hover:scale-[1.02] active:scale-[0.98]"
            >
              Done
            </button>
          </>
        )}
      </motion.div>
    </div>,
    document.body
  );
}
