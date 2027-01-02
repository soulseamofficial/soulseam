"use client";

import { useCallback, useEffect, useState } from "react";
import CashbackPopup from "./CashbackPopup";
import { useFreshData } from "./useFreshData";

const REASONS = {
  CASHBACK: "Cashback earned",
  SPENT: "Used at checkout",
  REVERSAL: "Cashback reversed (order cancelled or returned)",
  REFUND: "Returned to wallet (order cancelled or returned)",
  ADMIN_CREDIT: "Added by SoulSeam",
  ADMIN_DEBIT: "Deducted by SoulSeam",
  CORRECTION: "Balance corrected by SoulSeam",
};

const REWARD_STATUS = {
  PENDING: "Waiting for your choice",
  CREDITED_TO_WALLET: "Credited to wallet",
  AVAILABLE_COUPON: "Coupon available",
  REDEEMED: "Coupon used",
  EXPIRED: "Expired",
  CANCELLED: "Cancelled",
};

const FIRST_CASHBACK = {
  ELIGIBLE: ["Available", "Get up to ₹250 when your first T-shirt or shirt order is delivered."],
  WAITING: ["On its way"],
  CLAIMED: ["Claimed", "First-time cashback is given once per customer. Thank you for shopping with us."],
  NOT_ELIGIBLE: ["Not available", "This offer is for a customer's first delivered T-shirt or shirt order."],
};

const formatDate = (value) =>
  new Date(value).toLocaleDateString("en-IN", { year: "numeric", month: "short", day: "numeric" });

const productNames = (products) =>
  (products || []).map((p) => (p.quantity > 1 ? `${p.quantity}x ${p.name}` : p.name)).join(", ");

const rowClass = "border border-white/10 rounded-2xl p-4 bg-black/40 flex items-start justify-between gap-4";

export default function MyWallet() {
  const [wallet, setWallet] = useState(null);
  const [failed, setFailed] = useState(false);
  const [claiming, setClaiming] = useState(null);

  const load = useCallback(() => {
    fetch("/api/wallet", { credentials: "include" })
      .then((res) => res.json())
      .then((data) => (data?.success ? (setWallet(data), setFailed(false)) : setFailed(true)))
      .catch(() => setFailed(true));
  }, []);
  useEffect(() => load(), [load]);
  useFreshData(load);

  if (failed && !wallet) return <div className="text-white/60 text-center py-8">Could not load your wallet. Please refresh the page.</div>;
  if (!wallet) return <div className="text-white/60 text-center py-8">Loading wallet...</div>;

  // Rewards already in the wallet are listed in the history below
  const coupons = wallet.rewards.filter((r) => r.status !== "CREDITED_TO_WALLET" && !(r.status === "CANCELLED" && r.cashbackType === "WALLET"));

  const first = wallet.firstCashback;
  const [firstLabel, firstNote] = FIRST_CASHBACK[first.status];

  return (
    <div className="space-y-8">
      <div className="grid grid-cols-2 gap-4">
        <div className="rounded-2xl border border-amber-300/25 bg-amber-300/5 p-5">
          <p className="text-xs font-semibold uppercase tracking-wider text-white/60">Wallet Balance</p>
          <p className="mt-1 text-3xl font-bold text-amber-300">₹{wallet.balance.toLocaleString("en-IN")}</p>
        </div>
        <div className="rounded-2xl border border-white/10 bg-black/40 p-5">
          <p className="text-xs font-semibold uppercase tracking-wider text-white/60">Cashback Earned</p>
          <p className="mt-1 text-3xl font-bold text-white">₹{wallet.totalEarned.toLocaleString("en-IN")}</p>
        </div>
      </div>

      <div className={rowClass}>
        <div className="min-w-0 text-sm">
          <p className="font-bold text-white">First-time cashback</p>
          <p className="mt-1 text-white/60">
            {firstNote || `₹${first.amount} is yours after order ${first.orderNumber} is delivered.`}
          </p>
        </div>
        <span
          className={`shrink-0 rounded-full border px-3 py-1 text-xs font-bold ${
            ["ELIGIBLE", "WAITING"].includes(first.status)
              ? "border-amber-300/50 bg-amber-300/10 text-amber-200"
              : "border-white/20 text-white/60"
          }`}
        >
          {firstLabel}
        </span>
      </div>

      {coupons.length > 0 && (
        <div className="space-y-3">
          <h3 className="text-sm font-bold uppercase tracking-wider text-white/90">Cashback Rewards</h3>
          {coupons.map((r) => (
            <div key={r._id} className={rowClass}>
              <div className="min-w-0 text-sm">
                <p className="font-bold text-white">₹{r.amount} · {REWARD_STATUS[r.status]}</p>
                {r.couponCode && <p className="text-white/70 break-all">Code: {r.couponCode}</p>}
                <p className="text-white/60">Order {r.orderNumber} · {formatDate(r.createdAt)}</p>
                <p className="text-white/60">{productNames(r.products)}</p>
              </div>
              {r.status === "PENDING" && (
                <button
                  type="button"
                  onClick={() => setClaiming(r)}
                  className="shrink-0 rounded-full bg-white px-4 py-2 text-sm font-bold text-black hover:bg-white/90"
                >
                  Claim
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      <div className="space-y-3">
        <h3 className="text-sm font-bold uppercase tracking-wider text-white/90">Transaction History</h3>
        {wallet.transactions.length === 0 ? (
          <div className="text-white/60 text-center py-6 italic">No wallet transactions yet.</div>
        ) : (
          wallet.transactions.map((t) => (
            <div key={t._id} className={rowClass}>
              <div className="min-w-0 text-sm">
                <p className="font-bold text-white">{REASONS[t.reason] || "Wallet change"}</p>
                <p className="text-white/60">{t.orderNumber && `Order ${t.orderNumber} · `}{formatDate(t.createdAt)}</p>
                {t.products.length > 0 && <p className="text-white/60">{productNames(t.products)}</p>}
              </div>
              <div className="shrink-0 text-right">
                <p className={`font-bold ${t.type === "CREDIT" ? "text-green-400" : "text-rose-400"}`}>
                  {t.type === "CREDIT" ? "+" : "-"}₹{t.amount.toLocaleString("en-IN")}
                </p>
                <p className="text-xs text-white/50">{t.status === "PARTIAL" ? "Partial" : "Completed"}</p>
              </div>
            </div>
          ))
        )}
      </div>

      {claiming && (
        <CashbackPopup
          key={claiming._id}
          reward={claiming}
          onDone={() => {
            setClaiming(null);
            load();
          }}
        />
      )}
    </div>
  );
}
