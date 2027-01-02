"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ChangesTable, Notice, activeButtonClass, buttonClass, callRewards, cardClass, rupees } from "./shared";

/** Totals and the latest manual changes: the "Customer Rewards" tab of the admin dashboard. */
export default function RewardsOverview() {
  const router = useRouter();
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(false);
  const [unit, setUnit] = useState("wallet");

  useEffect(() => {
    callRewards("").then(setData).catch(() => setFailed(true));
  }, []);

  if (failed) return <Notice>Could not load the customer rewards.</Notice>;
  if (!data) return <Notice>Loading...</Notice>;

  const { totals, walletChanges, badgeChanges } = data;
  const cards = [
    ["Customers with wallet balance", totals.walletCustomers, "/admin/rewards/wallets"],
    ["Total wallet balance", rupees(totals.walletBalance), "/admin/rewards/wallets"],
    ["Total SoulBadges", totals.badges, "/admin/rewards/badges"],
    ["Customers with a free product", totals.eligibleCustomers, "/admin/rewards/badges"],
  ];
  return (
    <div className="w-full max-w-6xl">
      <div className="grid grid-cols-2 gap-6 lg:grid-cols-4">
        {cards.map(([label, value, path]) => (
          <button key={label} type="button" onClick={() => router.push(path)} className={`text-left transition-colors hover:border-white/30 ${cardClass}`}>
            <span className="block text-sm text-white/70">{label}</span>
            <span className="mt-1 block text-2xl font-extrabold text-white">{value}</span>
          </button>
        ))}
      </div>
      <div className={`mt-6 ${cardClass}`}>
        <div className="mb-5 flex flex-wrap items-center gap-2">
          <h2 className="mr-auto text-lg font-bold text-white">Latest manual changes</h2>
          {[["wallet", "Wallet"], ["badges", "SoulBadges"]].map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={value === unit}
              onClick={() => setUnit(value)}
              className={value === unit ? activeButtonClass : buttonClass}
            >
              {label}
            </button>
          ))}
        </div>
        <ChangesTable entries={unit === "wallet" ? walletChanges : badgeChanges} unit={unit} showCustomer short />
        <button type="button" onClick={() => router.push("/admin/rewards/history")} className="mt-4 text-sm font-semibold text-[#e8c98a] hover:underline">
          See the complete history
        </button>
      </div>
    </div>
  );
}
