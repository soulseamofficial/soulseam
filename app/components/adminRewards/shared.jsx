"use client";

import { useRouter } from "next/navigation";

export const cardClass = "rounded-2xl border border-white/15 bg-gradient-to-b from-white/10 to-white/0 p-6";
export const inputClass =
  "rounded-lg border border-white/20 bg-white/10 px-4 py-2 text-white placeholder:text-white/40 focus:border-white/40 focus:outline-none";
export const buttonClass =
  "rounded-lg border border-white/20 bg-white/10 px-4 py-2 font-semibold text-white transition-colors hover:border-white/40 disabled:cursor-not-allowed disabled:opacity-40";
export const activeButtonClass = "rounded-lg border border-white bg-white px-4 py-2 font-semibold text-black";

export const rupees = (n) => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
export const formatDateTime = (value) =>
  new Date(value).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });

const KINDS = {
  CASHBACK: "Cashback", SPENT: "Used at checkout", REVERSAL: "Cashback reversed", REFUND: "Returned to wallet",
  ADMIN_CREDIT: "Admin Credit", ADMIN_DEBIT: "Admin Debit", CORRECTION: "Correction",
  ADMIN_ADD: "Admin Added", ADMIN_REMOVE: "Admin Removed",
  EARNED: "Earned", REMOVED: "Removed by admin", ORDER_CANCELLED: "Order cancelled",
  AVAILABLE: "Available", REDEEMED: "Redeemed", LOCKED: "Locked",
};
export const kindLabel = (kind) => KINDS[kind] || kind;

/** Call the admin rewards API. Throws an Error with a message for the admin. */
export async function callRewards(path, body) {
  let res;
  try {
    res = await fetch(`/api/admin/rewards${path}`, {
      credentials: "include",
      cache: "no-store",
      ...(body && { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
    });
  } catch {
    throw new Error("No connection. Please try again.");
  }
  const data = await res.json().catch(() => null);
  if (!data?.success) throw new Error(data?.error || "Something went wrong. Please try again.");
  return data;
}

export function Notice({ children }) {
  return <p className="py-8 text-center text-white/60">{children}</p>;
}

export function CustomerLink({ entry, onOpen }) {
  if (!entry.customer) return <span className="text-white/50">Deleted customer</span>;
  return (
    <button type="button" onClick={onOpen} className="text-left hover:underline">
      <span className="block font-semibold text-white">{entry.customer.name || "No name"}</span>
      <span className="block break-all text-xs text-white/60">{entry.customer.email}</span>
    </button>
  );
}

/** Wallet or SoulBadge changes. `unit` is "wallet" or "badges". `short` leaves out ids. */
export function ChangesTable({ entries, unit, showCustomer = false, short = false }) {
  const router = useRouter();
  if (entries.length === 0) return <Notice>Nothing here yet.</Notice>;
  const format = unit === "wallet" ? rupees : String;
  const screen = `/admin/rewards/${unit === "wallet" ? "wallets" : "badges"}`;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[760px] text-left text-sm">
        <thead className="text-white/60">
          <tr>
            {["Date", ...(showCustomer ? ["Customer"] : []), "Type", "Before", "Change", "After", "Details"].map((h) => (
              <th key={h} className="whitespace-nowrap pb-3 pr-4 font-semibold">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {entries.map((e) => (
            <tr key={e._id} className="border-t border-white/10 align-top">
              <td className="whitespace-nowrap py-3 pr-4 text-white/70">{formatDateTime(e.createdAt)}</td>
              {showCustomer && (
                <td className="py-3 pr-4">
                  <CustomerLink entry={e} onOpen={() => router.push(`${screen}?customer=${e.userId}`)} />
                </td>
              )}
              <td className="whitespace-nowrap py-3 pr-4 font-semibold text-white">{kindLabel(e.kind)}</td>
              <td className="py-3 pr-4 text-white/70">{format(e.before)}</td>
              <td className={`whitespace-nowrap py-3 pr-4 font-bold ${e.amount < 0 ? "text-rose-400" : "text-green-400"}`}>
                {e.amount < 0 ? "-" : "+"}{format(Math.abs(e.amount))}{e.partial && " (partial)"}
              </td>
              <td className="py-3 pr-4 text-white">{format(e.after)}</td>
              <td className="py-3 text-white/70">
                {e.orderNumber && <p>Order {e.orderNumber}</p>}
                {e.note && <p className="break-words text-white">{e.note}</p>}
                {e.adminName && <p>By {e.adminName}{!short && ` (ID ${e.adminRef})`}</p>}
                {!short && <p className="break-all font-mono text-xs text-white/40">{e._id}</p>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Pager({ page, pages, total, onPage }) {
  return (
    <div className="mt-6 flex flex-wrap items-center justify-between gap-4 text-sm text-white/70">
      <span>{total.toLocaleString("en-IN")} in total</span>
      <span className="flex items-center gap-3">
        <button type="button" className={buttonClass} disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</button>
        Page {page} of {pages}
        <button type="button" className={buttonClass} disabled={page >= pages} onClick={() => onPage(page + 1)}>Next</button>
      </span>
    </div>
  );
}
