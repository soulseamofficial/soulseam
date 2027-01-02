"use client";

import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import RewardsOverview from "@/app/components/adminRewards/RewardsOverview";
import { activeButtonClass, buttonClass } from "@/app/components/adminRewards/shared";

// Animation utility
const FADE_IN_ANIMATION =
  "opacity-0 translate-y-6 animate-fade-in-up";

export default function AdminDashboardPage() {
  const router = useRouter();
  const showRewards = useSearchParams().get("tab") === "rewards";
  const [stats, setStats] = useState({
    products: 0,
    reels: 0,
    coupons: 0,
    users: 0,
    guestUsers: 0,
    orders: 0,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [years, setYears] = useState([]);

  const logout = async () => {
    await fetch("/api/admin/logout", {
      method: "POST",
      credentials: "include",
    });
    router.replace("/admin/login");
  };

  // ✅ FETCH STATS FROM DB - Single API call for all stats
  useEffect(() => {
    async function fetchStats() {
      try {
        const res = await fetch("/api/admin/stats", {
          credentials: "include",
          cache: "no-store",
        });
        
        if (!res.ok) {
          throw new Error("Failed to fetch stats");
        }

        const data = await res.json();
        // Set stats with fallback values to prevent crashes
        setStats({
          products: data?.products ?? 0,
          reels: data?.reels ?? 0,
          coupons: data?.coupons ?? 0,
          users: data?.totalUsers ?? data?.users ?? 0,
          guestUsers: data?.totalGuestUsers ?? 0,
          orders: data?.totalOrders ?? data?.orders ?? 0,
        });
      } catch (err) {
        console.error("[Dashboard] Failed to load stats:", err);
        setError("Failed to load dashboard stats");
        // Keep default values (0) on error to prevent UI crash
      } finally {
        setLoading(false);
      }
    }

    fetchStats();
  }, []);

  // Year wise totals. Customers come from the customers page API, so both always show the same number.
  useEffect(() => {
    async function fetchYears() {
      const get = (url) => fetch(url, { credentials: "include", cache: "no-store" }).then((res) => res.json());
      try {
        const data = await get("/api/admin/stats/yearly");
        setYears(
          await Promise.all(
            (data.years || []).map(async (y) => ({
              ...y,
              customers: (await get(`/api/admin/customers?limit=1&year=${y.year}`)).pagination?.total ?? "-",
            }))
          )
        );
      } catch (err) {
        console.error("[Dashboard] Failed to load yearly totals:", err);
      }
    }

    fetchYears();
  }, []);

  return (
    <div className="min-h-screen px-8 py-10 flex flex-col items-center">
      <h1 className="text-4xl font-extrabold mb-10 bg-gradient-to-br from-white via-white/96 to-zinc-200/80 bg-clip-text text-transparent drop-shadow-[0_4px_26px_rgba(255,255,255,0.11)] tracking-tight">
        Admin Dashboard
      </h1>

      {/* ===== Tabs ===== */}
      <div className="mb-10 flex w-full max-w-6xl gap-2">
        {[["Overview", false, "/admin/dashboard"], ["Customer Rewards", true, "/admin/dashboard?tab=rewards"]].map(([label, rewards, path]) => (
          <button
            key={label}
            type="button"
            aria-pressed={rewards === showRewards}
            onClick={() => router.replace(path)}
            className={rewards === showRewards ? activeButtonClass : buttonClass}
          >
            {label}
          </button>
        ))}
      </div>

      {showRewards && <RewardsOverview />}

      {/* ===== Stats Cards ===== */}
      {!showRewards && <div
        className={`grid grid-cols-2 lg:grid-cols-6 gap-8 mb-14 w-full max-w-6xl ${FADE_IN_ANIMATION}`}
        style={{ animationDelay: "0.15s", animationFillMode: "forwards" }}
      >
        {loading ? (
          <>
            <StatCard label="Products" value="..." icon="🛍️" />
            <StatCard label="Reels" value="..." icon="🎬" />
            <StatCard label="Coupons" value="..." icon="🏷️" />
            <StatCard label="Customers" value="..." icon="👥" />

            {/* Orders (loading) */}
            <div className="bg-gradient-to-b from-white/10 to-white/0 border border-white/15 rounded-2xl p-6 shadow-[0_20px_80px_rgba(255,255,255,0.13)] backdrop-blur-xl flex items-center space-x-4">
              <span className="text-4xl">📦</span>
              <div>
                <p className="text-sm text-white/70">Orders</p>
                <h2 className="text-3xl font-extrabold text-white">...</h2>
              </div>
            </div>
          </>
        ) : error ? (
          <div className="col-span-6 text-red-500 text-lg font-bold text-center">
            {error}
          </div>
        ) : (
          <>
            <StatCard label="Products" value={stats?.products ?? 0} icon="🛍️" />
            <StatCard label="Reels" value={stats?.reels ?? 0} icon="🎬" />
            <StatCard label="Coupons" value={stats?.coupons ?? 0} icon="🏷️" />
            <StatCard 
              label="Customers" 
              value={(stats?.users ?? 0) + (stats?.guestUsers ?? 0)} 
              icon="👥" 
              onClick={() => router.push("/admin/customers")}
            />

            {/* ✅ Orders (SUCCESS) */}
            <div
              onClick={() => router.push("/admin/orders")}
              className="cursor-pointer bg-gradient-to-b from-white/10 to-white/0 border border-white/15 rounded-2xl p-6 shadow-[0_20px_80px_rgba(255,255,255,0.13)] backdrop-blur-xl hover:-translate-y-1 hover:scale-105 hover:shadow-[0_32px_100px_rgba(255,255,255,0.19)] hover:border-white/25 transition-all duration-300 flex items-center space-x-4"
            >
              <span className="text-4xl">📦</span>
              <div>
                <p className="text-sm text-white/70">Orders</p>
                <h2 className="text-3xl font-extrabold text-white">
                  {stats?.orders ?? 0}
                </h2>
              </div>
            </div>
          </>
        )}
      </div>}

      {/* ===== Year wise ===== */}
      {!showRewards && years.length > 0 && (
        <div className="w-full max-w-6xl">
          <h2 className="text-2xl font-bold text-white">Year wise</h2>
          <p className="text-sm text-white/60 mt-1 mb-4">Confirmed orders only. Click a year to see its customers.</p>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {years.map((y) => (
              <button
                key={y.year}
                type="button"
                onClick={() => router.push(`/admin/customers?year=${y.year}`)}
                className="text-left bg-gradient-to-b from-white/10 to-white/0 border border-white/15 rounded-2xl p-6 hover:border-white/30 transition-colors"
              >
                <span className="block text-3xl font-extrabold text-white mb-4">{y.year}</span>
                <span className="grid grid-cols-3 gap-4">
                  {[
                    ["Customers", y.customers],
                    ["Orders", y.orders],
                    ["Order value", `₹${Math.round(y.amount).toLocaleString("en-IN")}`],
                  ].map(([label, value]) => (
                    <span key={label}>
                      <span className="block text-sm text-white/70">{label}</span>
                      <span className="block text-xl font-bold text-white">{value}</span>
                    </span>
                  ))}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/* ---------- Stat Card ---------- */
function StatCard({ label, value, icon, onClick }) {
  const cardClasses = onClick 
    ? "cursor-pointer bg-gradient-to-b from-white/10 to-white/0 border border-white/15 rounded-2xl p-6 shadow-[0_20px_80px_rgba(255,255,255,0.13)] backdrop-blur-xl hover:-translate-y-1 hover:scale-105 hover:shadow-[0_32px_100px_rgba(255,255,255,0.19)] hover:border-white/25 transition-all duration-300 flex items-center space-x-4"
    : "bg-gradient-to-b from-white/10 to-white/0 border border-white/15 rounded-2xl p-6 shadow-[0_20px_80px_rgba(255,255,255,0.13)] backdrop-blur-xl hover:-translate-y-1 hover:scale-105 hover:shadow-[0_32px_100px_rgba(255,255,255,0.19)] hover:border-white/25 transition-all duration-300 flex items-center space-x-4";
  
  return (
    <div onClick={onClick} className={cardClasses}>
      <span className="text-4xl">{icon}</span>
      <div>
        <p className="text-sm text-white/70">{label}</p>
        <h2 className="text-3xl font-extrabold text-white">{value}</h2>
      </div>
    </div>
  );
}