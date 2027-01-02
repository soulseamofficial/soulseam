"use client";

import { useEffect } from "react";

const REFRESH_MS = 30 * 1000;

/** Load again when the customer comes back to this tab, and every 30 seconds while it is open. */
export function useFreshData(load) {
  useEffect(() => {
    const refresh = () => document.visibilityState === "visible" && load();
    const timer = setInterval(refresh, REFRESH_MS);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [load]);
}
