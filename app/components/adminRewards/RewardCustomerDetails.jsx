"use client";

import { useCallback, useEffect, useState } from "react";
import AdjustForm from "./AdjustForm";
import { ChangesTable, Notice, buttonClass, callRewards, cardClass, formatDateTime, kindLabel, rupees } from "./shared";

const CASHBACK = { ELIGIBLE: "Available", WAITING: "On its way", CLAIMED: "Claimed", NOT_ELIGIBLE: "Not eligible" };

/** Wallet or SoulBadges of one customer. `unit` is "wallet" or "badges". */
export default function RewardCustomerDetails({ unit, userId, onBack }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");

  const load = useCallback(
    () =>
      callRewards(`/customers/${encodeURIComponent(userId)}`)
        .then((found) => {
          setData(found);
          setError("");
        })
        .catch((err) => setError(err.message)),
    [userId]
  );
  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="space-y-6">
      <button type="button" onClick={onBack} className={buttonClass}>← All customers</button>
      {error && <p role="alert" className="font-semibold text-rose-400">{error}</p>}
      {!data && !error && <Notice>Loading...</Notice>}
      {data && (
        <>
          <div>
            <h2 className="text-2xl font-bold text-white">{data.customer.name || "No name"}</h2>
            <p className="break-all text-sm text-white/60">
              {[data.customer.email, data.customer.phone, `Customer ID ${data.customer._id}`].filter(Boolean).join(" · ")}
            </p>
          </div>
          {unit === "wallet" ? <WalletDetails data={data} onSaved={load} /> : <BadgeDetails data={data} onSaved={load} />}
        </>
      )}
    </div>
  );
}

function WalletDetails({ data: { customer, wallet }, onSaved }) {
  return (
    <>
      <Numbers
        items={[
          ["Wallet balance", rupees(wallet.balance)],
          ["Cashback earned", rupees(wallet.totalEarned)],
          ["First-time cashback", CASHBACK[wallet.firstCashback]],
          ["Transactions", wallet.transactions.length],
        ]}
      />
      {wallet.owed > 0 && (
        <p className="text-sm text-amber-200">
          {rupees(wallet.owed)} of reversed cashback was already spent. It is taken from the next refund to this wallet.
        </p>
      )}
      <AdjustForm unit="wallet" customer={customer} current={wallet.balance} onSaved={onSaved} />
      <Section title="Wallet history">
        <ChangesTable entries={wallet.transactions} unit="wallet" />
      </Section>
    </>
  );
}

function BadgeDetails({ data: { customer, soulBadges: b }, onSaved }) {
  return (
    <>
      <Numbers
        items={[
          ["SoulBadges", b.totalBadges],
          ["Free products available", b.available],
          ["Free products redeemed", b.redeemed],
          ["Badges to next free product", b.remaining],
        ]}
      />
      <AdjustForm unit="badges" customer={customer} current={b.totalBadges} onSaved={onSaved} />
      <Section title="Manual changes">
        <ChangesTable entries={b.adjustments} unit="badges" />
      </Section>
      <div className="grid gap-6 lg:grid-cols-2">
        <Section title="All badges">
          <PlainList
            items={b.badges.map((x) => ({
              key: x._id,
              title: x.addedByAdmin ? "Added by admin" : `Order ${x.orderNumber}`,
              date: x.createdAt,
              kind: x.addedByAdmin && x.kind === "EARNED" ? "Active" : kindLabel(x.kind),
            }))}
          />
        </Section>
        <Section title="Free product rewards">
          <PlainList
            items={b.rewards.map((r) => ({
              key: r._id,
              title: `${r.milestone} SoulBadges`,
              note: r.productName && `${r.productName} (${r.size}) · Order ${r.orderNumber}`,
              date: r.createdAt,
              kind: kindLabel(r.kind),
            }))}
          />
        </Section>
      </div>
    </>
  );
}

function Numbers({ items }) {
  return (
    <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
      {items.map(([label, value]) => (
        <div key={label} className={cardClass}>
          <p className="text-sm text-white/70">{label}</p>
          <p className="mt-1 text-2xl font-extrabold text-white">{value}</p>
        </div>
      ))}
    </div>
  );
}

function Section({ title, children }) {
  return (
    <section className={cardClass}>
      <h2 className="mb-4 text-lg font-bold text-white">{title}</h2>
      {children}
    </section>
  );
}

function PlainList({ items }) {
  if (items.length === 0) return <Notice>Nothing here yet.</Notice>;
  return (
    <ul className="max-h-96 overflow-y-auto text-sm">
      {items.map((i) => (
        <li key={i.key} className="flex justify-between gap-4 border-t border-white/10 py-3 first:border-t-0">
          <span>
            <span className="block font-semibold text-white">{i.title}</span>
            {i.note && <span className="block text-white/70">{i.note}</span>}
            <span className="block text-white/50">{formatDateTime(i.date)}</span>
          </span>
          <span className="shrink-0 text-white/80">{i.kind}</span>
        </li>
      ))}
    </ul>
  );
}
