"use client";

import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import RewardCustomerDetails from "./RewardCustomerDetails";
import { Notice, Pager, buttonClass, callRewards, cardClass, inputClass, rupees } from "./shared";

const SCREENS = {
  wallet: {
    path: "/admin/rewards/wallets",
    title: "Wallet Management",
    filters: [["", "All customers"], ["withBalance", "With balance"], ["noBalance", "No balance"]],
    sorts: [["balance", "Highest balance"], ["name", "Name"], ["newest", "Newest customer"]],
    columns: ["Wallet balance"],
  },
  badges: {
    path: "/admin/rewards/badges",
    title: "SoulBadge Management",
    filters: [["", "All customers"], ["withBadges", "With SoulBadges"], ["eligible", "Free product available"]],
    sorts: [["badges", "Most SoulBadges"], ["name", "Name"], ["newest", "Newest customer"]],
    columns: ["SoulBadges", "Free products"],
  },
};
const selectClass = `${inputClass} [&>option]:bg-black`;

/** Customer list with search and filters. `?customer=<id>` opens one customer. */
export default function RewardCustomers({ unit }) {
  const router = useRouter();
  const customerId = useSearchParams().get("customer");
  const { path, title, filters, sorts, columns } = SCREENS[unit];

  const [typed, setTyped] = useState({ search: "", min: "", max: "" });
  const [query, setQuery] = useState({ search: "", min: "", max: "", filter: "", sort: sorts[0][0], page: 1 });
  const [data, setData] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (customerId) return; // the list loads again when the admin comes back
    let stale = false;
    callRewards(`/customers?${new URLSearchParams(query)}`)
      .then((found) => {
        if (stale) return;
        setData(found);
        setError("");
      })
      .catch((err) => !stale && setError(err.message));
    return () => {
      stale = true;
    };
  }, [query, customerId]);

  const update = (next) => setQuery((q) => ({ ...q, page: 1, ...next }));
  const type = (field) => (e) => setTyped((t) => ({ ...t, [field]: e.target.value }));
  const search = (e) => {
    e.preventDefault();
    update(typed);
  };

  if (customerId) {
    return (
      <>
        <h1 className="mb-8 pr-40 text-3xl font-extrabold text-white">{title}</h1>
        <RewardCustomerDetails key={customerId} unit={unit} userId={customerId} onBack={() => router.push(path)} />
      </>
    );
  }

  return (
    <>
      <h1 className="mb-8 pr-40 text-3xl font-extrabold text-white">{title}</h1>
      <form onSubmit={search} className="mb-6 flex flex-wrap gap-3">
        <input
          type="search" aria-label="Search customers" placeholder="Name, email or customer ID"
          value={typed.search} onChange={type("search")} className={`min-w-60 flex-1 ${inputClass}`}
        />
        {unit === "wallet" && (
          <>
            <input type="number" min="0" step="any" aria-label="Lowest balance" placeholder="Min ₹" value={typed.min} onChange={type("min")} className={`w-28 ${inputClass}`} />
            <input type="number" min="0" step="any" aria-label="Highest balance" placeholder="Max ₹" value={typed.max} onChange={type("max")} className={`w-28 ${inputClass}`} />
          </>
        )}
        <button type="submit" className={buttonClass}>Search</button>
        <select aria-label="Filter" value={query.filter} onChange={(e) => update({ filter: e.target.value })} className={selectClass}>
          {filters.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
        <select aria-label="Sort" value={query.sort} onChange={(e) => update({ sort: e.target.value })} className={selectClass}>
          {sorts.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </form>

      {error && <p role="alert" className="mb-4 font-semibold text-rose-400">{error}</p>}
      {!data && !error && <Notice>Loading...</Notice>}
      {data && (
        <div className={cardClass}>
          {data.customers.length === 0 ? (
            <Notice>No customers found.</Notice>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-left">
                <thead className="text-sm text-white/60">
                  <tr>
                    {["Customer", "Customer ID", ...columns].map((h) => <th key={h} className="pb-3 pr-4 font-semibold">{h}</th>)}
                    <th aria-label="Actions" />
                  </tr>
                </thead>
                <tbody>
                  {data.customers.map((c) => (
                    <tr key={c._id} className="border-t border-white/10">
                      <td className="py-3 pr-4">
                        <p className="font-semibold text-white">{c.name || "No name"}</p>
                        <p className="break-all text-sm text-white/60">{c.email}</p>
                      </td>
                      <td className="py-3 pr-4 font-mono text-xs text-white/60">{c._id}</td>
                      <td className="py-3 pr-4 text-lg font-bold text-white">{unit === "wallet" ? rupees(c.balance) : c.totalBadges}</td>
                      {unit === "badges" && (
                        <td className="py-3 pr-4 text-sm text-white/70">
                          <span className={c.available > 0 ? "font-bold text-[#e8c98a]" : ""}>{c.available} available</span> · {c.redeemed} redeemed
                        </td>
                      )}
                      <td className="py-3 text-right">
                        <button type="button" onClick={() => router.push(`${path}?customer=${c._id}`)} className={buttonClass}>Manage</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <Pager page={data.page} pages={data.pages} total={data.total} onPage={(page) => update({ page })} />
        </div>
      )}
    </>
  );
}
