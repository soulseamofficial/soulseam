"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ChangesTable, CustomerLink, Notice, Pager, activeButtonClass, buttonClass, callRewards, cardClass, formatDateTime, kindLabel,
} from "./shared";

const TABS = [
  ["wallet", "All wallet transactions"],
  ["walletManual", "Manual wallet changes"],
  ["badgesManual", "Manual badge changes"],
  ["badgesEarned", "Badges from orders"],
  ["freeProducts", "Free products"],
];

/** History of all customers. It can only be read. */
export default function RewardHistory() {
  const router = useRouter();
  const [{ type, page }, setView] = useState({ type: "wallet", page: 1 });
  const [data, setData] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let stale = false;
    callRewards(`/history?type=${type}&page=${page}`)
      .then((found) => {
        if (stale) return;
        setData({ ...found, type });
        setError("");
      })
      .catch((err) => !stale && setError(err.message));
    return () => {
      stale = true;
    };
  }, [type, page]);

  const ready = data?.type === type;
  const isBadges = type === "badgesManual";
  return (
    <>
      <h1 className="mb-8 pr-40 text-3xl font-extrabold text-white">Reward History</h1>
      <div className="mb-6 flex flex-wrap gap-2">
        {TABS.map(([value, label]) => (
          <button
            key={value}
            type="button"
            aria-pressed={value === type}
            onClick={() => setView({ type: value, page: 1 })}
            className={value === type ? activeButtonClass : buttonClass}
          >
            {label}
          </button>
        ))}
      </div>
      {error && <p role="alert" className="mb-4 font-semibold text-rose-400">{error}</p>}
      {!ready && !error && <Notice>Loading...</Notice>}
      {ready && (
        <div className={cardClass}>
          {type.startsWith("wallet") || isBadges ? (
            <ChangesTable entries={data.entries} unit={isBadges ? "badges" : "wallet"} showCustomer />
          ) : data.entries.length === 0 ? (
            <Notice>Nothing here yet.</Notice>
          ) : (
            <ul>
              {data.entries.map((e) => (
                <li key={e._id} className="flex flex-wrap justify-between gap-4 border-t border-white/10 py-3 text-sm first:border-t-0">
                  <CustomerLink entry={e} onOpen={() => router.push(`/admin/rewards/badges?customer=${e.userId}`)} />
                  <span className="text-right text-white/70">
                    <span className="block font-semibold text-white">{kindLabel(e.kind)}</span>
                    {e.milestone && (
                      <span className="block">{e.milestone} SoulBadges{e.productName && `: ${e.productName} (${e.size})`}</span>
                    )}
                    {e.orderNumber && <span className="block">Order {e.orderNumber}</span>}
                    <span className="block text-white/50">{formatDateTime(e.createdAt)}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
          <Pager page={data.page} pages={data.pages} total={data.total} onPage={(next) => setView({ type, page: next })} />
        </div>
      )}
    </>
  );
}
