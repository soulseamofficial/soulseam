"use client";

import { useRef, useState } from "react";
import GlobalModal from "@/app/components/GlobalModal";
import { showToast } from "@/app/components/Toast";
import { activeButtonClass, buttonClass, callRewards, cardClass, inputClass, rupees } from "./shared";

const UNITS = {
  wallet: {
    path: "/wallet", field: "amount", format: rupees, step: "0.01",
    actions: [["CREDIT", "Add money"], ["DEBIT", "Deduct money"], ["CORRECTION", "Correct balance"]],
    labels: { CREDIT: "Amount to add (₹)", DEBIT: "Amount to deduct (₹)", CORRECTION: "Right balance (₹)" },
  },
  badges: {
    path: "/badges", field: "count", format: (n) => `${n} SoulBadge${n === 1 ? "" : "s"}`, step: "1",
    actions: [["ADD", "Add badges"], ["REMOVE", "Remove badges"], ["CORRECTION", "Correct count"]],
    labels: { ADD: "Badges to add", REMOVE: "Badges to remove", CORRECTION: "Right number of badges" },
  },
};

/**
 * Add, take away or correct, with a reason and a confirmation.
 * @param {"wallet"|"badges"} unit
 * @param {number} current - the balance or badge count on screen
 * @param {Function} onSaved - loads the customer again
 */
export default function AdjustForm({ unit, customer, current, onSaved }) {
  const { path, field, format, step, actions, labels } = UNITS[unit];
  const [action, setAction] = useState(actions[0][0]);
  const [value, setValue] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [request, setRequest] = useState(null);
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);
  const busy = useRef(false); // a double click comes before `saving` is on screen

  const change = (setter, next) => {
    setter(next);
    setRequest(null);
    setError("");
  };

  const number = Number(value);
  const correcting = action === "CORRECTION";
  const taking = action === actions[1][0];
  const after = correcting ? number : Math.round((current + (taking ? -number : number)) * 100) / 100;
  const label = actions.find(([a]) => a === action)[1];

  const check = (e) => {
    e.preventDefault();
    const valid = value !== "" && Number.isFinite(number) && (correcting ? number >= 0 : number > 0);
    if (!valid) return setError("Enter a valid number.");
    if (after < 0) return setError(`The customer only has ${format(current)}.`);
    if (after === current) return setError("That changes nothing.");
    if (note.trim().length < 3) return setError("Please write a reason.");
    // After a lost connection the same request is sent again, and the server does it only once.
    // A correction depends on the balance on screen, so it needs a new request when that changed.
    if (!request || (correcting && request.expected !== current)) {
      setRequest({
        userId: customer._id, requestId: crypto.randomUUID(), action, [field]: number, expected: current, note: note.trim(),
      });
    }
    setConfirming(true);
  };

  const save = async () => {
    if (busy.current) return;
    busy.current = true;
    setConfirming(false);
    setSaving(true);
    setError("");
    try {
      const { entry } = await callRewards(path, request);
      showToast(`Saved. ${customer.name || "The customer"} now has ${format(entry.after)}.`, "success");
      setValue("");
      setNote("");
      setRequest(null);
    } catch (err) {
      setError(err.message);
    }
    await onSaved(); // also after an error: the balance may have changed meanwhile
    setSaving(false);
    busy.current = false;
  };

  return (
    <>
      <form onSubmit={check} noValidate className={cardClass}>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Kind of change">
          {actions.map(([a, text]) => (
            <button
              key={a}
              type="button"
              aria-pressed={a === action}
              disabled={saving}
              onClick={() => change(setAction, a)}
              className={a === action ? activeButtonClass : buttonClass}
            >
              {text}
            </button>
          ))}
        </div>
        <div className="mt-5 grid gap-4 md:grid-cols-[220px_1fr]">
          <label className="text-sm text-white/70">
            {labels[action]}
            <input
              name="value" type="number" min="0" step={step} inputMode="decimal" value={value} disabled={saving}
              onChange={(e) => change(setValue, e.target.value)}
              className={`mt-1 w-full ${inputClass}`}
            />
          </label>
          <label className="text-sm text-white/70">
            Reason (required, the customer does not see it)
            <input
              name="note" type="text" maxLength={300} value={note} disabled={saving}
              onChange={(e) => change(setNote, e.target.value)}
              className={`mt-1 w-full ${inputClass}`}
            />
          </label>
        </div>
        {error && <p role="alert" className="mt-4 text-sm font-semibold text-rose-400">{error}</p>}
        <button
          type="submit"
          disabled={saving}
          className="mt-5 rounded-lg bg-white px-6 py-2.5 font-bold text-black transition-colors hover:bg-white/90 disabled:opacity-50"
        >
          {saving ? "Saving..." : "Continue"}
        </button>
      </form>

      {/* Outside the form: its buttons would submit the form */}
      <GlobalModal
        isOpen={confirming}
        onClose={() => setConfirming(false)}
        title={`${label}?`}
        message={`${customer.name || "Customer"} (${customer.email || customer.phone}): ${format(current)} → ${format(after)}. Reason: ${note.trim()}`}
        primaryButtonText="Confirm"
        primaryButtonVariant={after < current ? "danger" : "default"}
        onPrimaryAction={save}
      />
    </>
  );
}
