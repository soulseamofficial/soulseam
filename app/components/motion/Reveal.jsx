"use client";

import { useRef } from "react";
import { gsap, useMotion } from "./useMotion";

/**
 * Fades its content up when it scrolls into view.
 * `each` animates the direct children one after another instead of the box.
 * Change `motionKey` when the children are replaced (e.g. products loaded).
 */
export default function Reveal({
  each = false,
  y = 48,
  delay = 0,
  motionKey = "",
  children,
  ...rest
}) {
  const ref = useRef(null);

  useMotion(
    ref,
    (element) => {
      const targets = each ? Array.from(element.children) : element;
      // Tailwind transitions on the same element would fight with GSAP.
      gsap.set(targets, { transitionProperty: "none" });
      gsap.from(targets, {
        y,
        opacity: 0,
        duration: 1.1,
        delay,
        ease: "power3.out",
        stagger: each ? 0.12 : 0,
        clearProps: "transform,opacity,transitionProperty",
        scrollTrigger: { trigger: element, start: "top 88%", once: true },
      });
    },
    motionKey
  );

  return (
    <div ref={ref} {...rest}>
      {children}
    </div>
  );
}
