"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { showToast } from "../../components/Toast";

const inputClass =
  "w-full rounded-2xl px-4 py-3 bg-black/70 border border-white/20 text-white placeholder-white/40 focus:outline-none focus:border-white/40 focus:ring-2 focus:ring-white/20 transition";
const buttonClass =
  "w-full mt-4 py-3 rounded-full font-extrabold tracking-widest text-black bg-gradient-to-r from-white to-zinc-200 hover:scale-[1.05] transition-all shadow-[0_15px_40px_rgba(255,255,255,0.2)] disabled:opacity-50";

function ResetPasswordForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const code = searchParams.get("mode") === "resetPassword" ? searchParams.get("oobCode") : null;

  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(e) {
    e.preventDefault();
    if (password.length < 6) return setError("Password must be at least 6 characters");
    if (password !== confirm) return setError("Passwords do not match");

    setError("");
    setLoading(true);
    try {
      const res = await fetch("/api/auth/email/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, password }),
      });
      const data = await res.json();
      if (res.ok) {
        showToast("Password changed. Please log in.", "success");
        router.replace("/login");
        return;
      }
      setError(data.error || "Could not reset the password");
    } catch {
      setError("Network error. Please try again.");
    }
    setLoading(false);
  }

  if (!code) {
    return (
      <>
        <p className="text-center text-white/70">This reset link is not valid. Please request a new one from the login page.</p>
        <button onClick={() => router.push("/login")} className={buttonClass}>Go to Login</button>
      </>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      <input
        type="password"
        autoComplete="new-password"
        placeholder="New password"
        aria-label="New password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        className={inputClass}
      />
      <input
        type="password"
        autoComplete="new-password"
        placeholder="Confirm new password"
        aria-label="Confirm new password"
        value={confirm}
        onChange={(e) => setConfirm(e.target.value)}
        className={inputClass}
      />
      {error && <p role="alert" className="text-sm text-red-400 text-center">{error}</p>}
      <button type="submit" disabled={loading} className={buttonClass}>
        {loading ? "Saving..." : "Save Password"}
      </button>
    </form>
  );
}

export default function ResetPasswordPage() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-black via-[#111] to-black px-4">
      <div className="w-full max-w-md rounded-3xl border border-white/15 bg-black/80 p-10 shadow-[0_30px_120px_rgba(255,255,255,0.18)]">
        <h1 className="text-3xl font-extrabold text-center mb-8 bg-gradient-to-r from-white to-zinc-300 bg-clip-text text-transparent tracking-widest">
          NEW PASSWORD
        </h1>
        <Suspense fallback={null}>
          <ResetPasswordForm />
        </Suspense>
      </div>
    </div>
  );
}
