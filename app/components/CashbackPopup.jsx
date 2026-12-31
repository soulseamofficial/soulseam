"use client";

import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { motion, AnimatePresence, useReducedMotion } from "framer-motion";
import { showToast } from "./Toast";

const DISMISSED_KEY = "soulseam_cashback_later";
const POLL_EVERY_MS = 3000;
const POLL_TIMES = 20;

const COINS = [8, 20, 33, 47, 60, 72, 84, 93];

/**
 * One-piece order: tells the customer the cashback was credited to the wallet.
 * Two or more pieces: lets the customer pick wallet or coupon.
 * @param {string} waitForOrderId - right after checkout: keep checking until this order's reward is ready
 * @param {Object} reward - show this reward directly instead of looking one up (My Wallet)
 * @param {Function} onDone - called after a claim or when the popup is closed
 */
export default function CashbackPopup({ waitForOrderId = null, reward: givenReward = null, onDone }) {
  const [found, setFound] = useState(null);
  const [closed, setClosed] = useState(false);
  const [claiming, setClaiming] = useState(false);
  const [result, setResult] = useState("");
  const [error, setError] = useState("");
  const reduceMotion = useReducedMotion();
  const reward = givenReward || found;
  const isOpen = Boolean(reward) && !closed;
  const credited = Boolean(reward?.autoCredited); // already in the wallet, nothing to choose

  useEffect(() => {
    if (givenReward) return;
    let stopped = false;
    let timer;
    const look = async (left) => {
      try {
        const res = await fetch("/api/wallet", { credentials: "include" });
        if (res.status === 401 || stopped) return; // guests have no wallet
        const data = await res.json();
        const later = (sessionStorage.getItem(DISMISSED_KEY) || "").split(",");
        const next = (data.rewards || []).find(
          (r) =>
            (r.status === "PENDING" || (r.status === "CREDITED_TO_WALLET" && r.autoCredited && !r.seen)) &&
            (waitForOrderId ? r._id === waitForOrderId : !later.includes(r._id))
        );
        if (stopped) return;
        if (next) return setFound(next);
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
  }, [waitForOrderId, givenReward]);

  const close = useCallback(() => {
    if (credited) {
      fetch("/api/wallet/claim", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ rewardId: reward._id, choice: "SEEN" }),
      }).catch(() => {});
    } else if (!result && reward) {
      const later = sessionStorage.getItem(DISMISSED_KEY) || "";
      sessionStorage.setItem(DISMISSED_KEY, `${later},${reward._id}`);
    }
    setClosed(true);
    onDone?.();
  }, [result, reward, credited, onDone]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e) => e.key === "Escape" && close();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [isOpen, close]);

  async function claim(choice) {
    setClaiming(true);
    setError("");
    try {
      const res = await fetch("/api/wallet/claim", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ rewardId: reward._id, choice }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Something went wrong. Please try again.");
        return;
      }
      const message =
        choice === "WALLET"
          ? `₹${reward.amount} cashback successfully added to your wallet!`
          : `Your ₹${reward.amount} coupon ${data.reward.couponCode} is ready. It will be applied automatically on your next checkout.`;
      setResult(message);
      showToast(message, "success");
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setClaiming(false);
    }
  }

  if (!reward) return null;

  // In the body, so no parent section can clip it
  return createPortal(
    <AnimatePresence>
      {isOpen && (
        <motion.div
          className="fixed inset-0 z-[10000] flex items-center justify-center p-4 bg-black/75 backdrop-blur-md"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.3 }}
          onClick={(e) => e.target === e.currentTarget && !claiming && close()}
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby="cashback-title"
            className="relative w-full max-w-md max-h-[90vh] overflow-y-auto overflow-x-hidden rounded-3xl border border-amber-200/25 bg-gradient-to-b from-zinc-900 via-black to-black px-6 py-9 sm:px-9 text-center text-white shadow-[0_25px_90px_rgba(251,191,36,0.18)]"
            initial={reduceMotion ? false : { opacity: 0, scale: 0.85, y: 40 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95 }}
            transition={{ type: "spring", stiffness: 260, damping: 24 }}
          >
            {!reduceMotion &&
              COINS.map((left, i) => (
                <motion.span
                  key={left}
                  aria-hidden="true"
                  className="pointer-events-none absolute top-0 flex h-6 w-6 items-center justify-center rounded-full border border-amber-200/60 bg-gradient-to-br from-amber-200 to-amber-500 text-xs font-bold text-black/70"
                  style={{ left: `${left}%` }}
                  initial={{ y: -30, opacity: 0, rotate: 0 }}
                  animate={{ y: 420, opacity: [0, 0.9, 0.9, 0], rotate: 360 }}
                  transition={{ duration: 2.4, delay: 0.2 + (i % 4) * 0.25, ease: "easeIn" }}
                >
                  ₹
                </motion.span>
              ))}

            <button
              type="button"
              onClick={close}
              disabled={claiming}
              aria-label="Close"
              className="absolute right-4 top-3 p-2 text-2xl leading-none text-white/50 transition-colors hover:text-white"
            >
              ×
            </button>

            <p className="text-xs font-semibold uppercase tracking-[0.3em] text-white/50">SoulSeam Cashback</p>
            <h2 id="cashback-title" className="mt-4 text-3xl font-bold">🎉 Congratulations!</h2>
            <motion.p
              className="my-5 text-6xl font-extrabold text-amber-300"
              initial={reduceMotion ? false : { scale: 0.4 }}
              animate={{ scale: 1 }}
              transition={{ type: "spring", stiffness: 200, damping: 11, delay: 0.25 }}
            >
              ₹{reward.amount}
            </motion.p>

            {result || credited ? (
              <>
                <p className="text-white/85 leading-relaxed" role="status">
                  {result || `₹${reward.amount} cashback has been credited to your wallet. Thank you for shopping with SoulSeam.`}
                </p>
                <button
                  type="button"
                  onClick={close}
                  className="mt-7 w-full rounded-full bg-white py-3.5 font-bold text-black transition-transform hover:scale-[1.02] active:scale-[0.98]"
                >
                  Done
                </button>
              </>
            ) : (
              <>
                <p className="text-lg font-bold">You&apos;ve received ₹{reward.amount} Cashback!</p>
                <p className="mt-2 text-sm leading-relaxed text-white/70">
                  Thank you for shopping with SoulSeam. Choose how you would like to use your cashback.
                </p>
                <div className="mt-7 flex flex-col gap-3 sm:flex-row">
                  <button
                    type="button"
                    disabled={claiming}
                    onClick={() => claim("WALLET")}
                    className="flex-1 rounded-full bg-white py-3.5 font-bold text-black transition-transform hover:scale-[1.02] active:scale-[0.98] disabled:opacity-50"
                  >
                    Add to Wallet
                  </button>
                  <button
                    type="button"
                    disabled={claiming}
                    onClick={() => claim("COUPON")}
                    className="flex-1 rounded-full border border-amber-300/50 bg-amber-300/10 py-3.5 font-bold text-amber-200 transition-transform hover:scale-[1.02] active:scale-[0.98] disabled:opacity-50"
                  >
                    Use Now
                  </button>
                </div>
                <p className="mt-4 text-xs text-white/50">
                  This order is already paid, so &quot;Use Now&quot; gives you a coupon for your next purchase.
                </p>
                {error && <p className="mt-3 text-sm font-semibold text-rose-400" role="alert">{error}</p>}
              </>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
}
