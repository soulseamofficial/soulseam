"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

const EMPTY = { loggedIn: false, earnAmount: 0, balance: 0, coupons: [] };

/** Loads the customer's cashback for the checkout page and keeps track of what is applied. */
export function useCheckoutCashback({ cartItems, total, minPayable }) {
  const [quote, setQuote] = useState(EMPTY);
  const [picked, setPicked] = useState(null);
  const items = Array.isArray(cartItems) ? cartItems : [];
  const itemsKey = JSON.stringify(
    items.map((i) => ({ productId: i.productId || i._id || i.id, quantity: i.quantity }))
  );

  useEffect(() => {
    if (itemsKey === "[]") return;
    let stopped = false;
    fetch("/api/wallet/quote", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: `{"items":${itemsKey}}`,
    })
      .then((res) => res.json())
      .then((data) => {
        if (stopped || !data?.success) return;
        setQuote(data);
        // A coupon comes from "Use Now", so apply it unless the customer already chose something
        setPicked((current) => current ?? (data.coupons[0] ? { type: "COUPON", rewardId: data.coupons[0].rewardId } : null));
      })
      .catch(() => {}); // never block checkout
    return () => {
      stopped = true;
    };
  }, [itemsKey]);

  const room = total - minPayable;
  let discount = 0;
  if (picked?.type === "COUPON") {
    const coupon = quote.coupons.find((c) => c.rewardId === picked.rewardId);
    if (coupon && room >= coupon.amount) discount = coupon.amount;
  } else if (picked?.type === "WALLET") {
    discount = Math.max(0, Math.min(quote.balance, Math.floor(room)));
  }

  return {
    quote,
    discount,
    selection: discount > 0 ? picked : null,
    apply: setPicked,
    remove: useCallback(() => setPicked({ type: "NONE" }), []),
  };
}

function Option({ title, note, applied, onApply, onRemove }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-xl border border-white/15 bg-black/40 px-4 py-3">
      <div className="min-w-0">
        <p className="font-bold text-white/90">{title}</p>
        <p className="break-words text-xs text-white/55">{note}</p>
      </div>
      <button
        type="button"
        onClick={applied ? onRemove : onApply}
        className={`shrink-0 rounded-full px-4 py-2 text-sm font-bold transition-colors ${
          applied ? "border border-white/25 text-white/80 hover:bg-white/10" : "bg-white text-black hover:bg-white/90"
        }`}
      >
        {applied ? "Remove" : "Apply"}
      </button>
    </div>
  );
}

export default function CheckoutCashback({ cashback }) {
  const { quote, selection, apply, remove } = cashback;
  const hasSomething = quote.earnAmount > 0 || quote.balance > 0 || quote.coupons.length > 0;
  if (!hasSomething) return null;

  return (
    <div className="mt-6 space-y-3">
      {quote.coupons.map((c) => (
        <Option
          key={c.rewardId}
          title={`Available Cashback: ₹${c.amount}`}
          note={`Coupon ${c.couponCode}`}
          applied={selection?.type === "COUPON" && selection.rewardId === c.rewardId}
          onApply={() => apply({ type: "COUPON", rewardId: c.rewardId })}
          onRemove={remove}
        />
      ))}
      {quote.balance > 0 && (
        <Option
          title={`Available Cashback: ₹${quote.balance}`}
          note="Wallet balance"
          applied={selection?.type === "WALLET"}
          onApply={() => apply({ type: "WALLET" })}
          onRemove={remove}
        />
      )}
      {quote.earnAmount > 0 && (
        <p className="rounded-xl border border-amber-300/25 bg-amber-300/5 px-4 py-3 text-sm font-semibold text-amber-200/90">
          {quote.loggedIn ? (
            quote.earnMode === "AUTO" ? (
              <>₹{quote.earnAmount} first-time cashback will be credited to your wallet after delivery.</>
            ) : (
              <>You will get ₹{quote.earnAmount} first-time cashback after delivery. Add it to your wallet or use it on your next order.</>
            )
          ) : (
            <>
              <Link href="/login" className="underline">Log in or register</Link> to get ₹{quote.earnAmount} cashback after your first delivered order.
            </>
          )}
        </p>
      )}
    </div>
  );
}
