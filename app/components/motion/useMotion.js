"use client";

import { useLayoutEffect } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";

if (typeof window !== "undefined") {
  gsap.registerPlugin(ScrollTrigger);
}

export { gsap, ScrollTrigger };

export const MOTION_OK = "(prefers-reduced-motion: no-preference)";

// The page grows when products load or "Read More" opens. ScrollTrigger only
// measures once, so tell it to measure again whenever the page height changes.
let watchingPageHeight = false;
function watchPageHeight() {
  if (watchingPageHeight || typeof ResizeObserver === "undefined") return;
  watchingPageHeight = true;
  let lastHeight = document.body.offsetHeight;
  const refresh = gsap.delayedCall(0.2, () => ScrollTrigger.refresh()).pause();
  new ResizeObserver(() => {
    const height = document.body.offsetHeight;
    if (height === lastHeight) return;
    lastHeight = height;
    refresh.restart(true);
  }).observe(document.body);
}

/**
 * Runs GSAP code for one component and undoes all of it on unmount.
 * Does nothing when the visitor asked for reduced motion, so the content
 * must already be complete and visible without it.
 *
 * setup(element) may return a cleanup function. Change `key` to run it again.
 */
export function useMotion(ref, setup, key = "", query = MOTION_OK) {
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    watchPageHeight();
    const media = gsap.matchMedia(element);
    media.add(query, () => setup(element));
    return () => media.revert();
    // `setup` is a new function on every render; `key` decides when to re-run.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, query]);
}
