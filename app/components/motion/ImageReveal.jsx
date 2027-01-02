"use client";

import { useRef } from "react";
import { gsap, useMotion } from "./useMotion";

/**
 * Photo frame that opens like a curtain, then drifts slightly while scrolling.
 * The frame needs its own height and `relative overflow-hidden`.
 */
export default function ImageReveal({ children, ...rest }) {
  const ref = useRef(null);
  const innerRef = useRef(null);

  useMotion(ref, (frame) => {
    const inner = innerRef.current;
    gsap.set([frame, inner], { transitionProperty: "none" });
    gsap
      .timeline({
        defaults: { duration: 1.5, ease: "power4.inOut" },
        scrollTrigger: { trigger: frame, start: "top 80%", once: true },
      })
      .fromTo(
        frame,
        { clipPath: "inset(100% 0% 0% 0%)" },
        { clipPath: "inset(0% 0% 0% 0%)", clearProps: "clipPath" }
      )
      .fromTo(inner, { scale: 1.4 }, { scale: 1.12 }, 0);

    gsap.fromTo(
      inner,
      { yPercent: -5 },
      {
        yPercent: 5,
        ease: "none",
        scrollTrigger: { trigger: frame, start: "top bottom", end: "bottom top", scrub: true },
      }
    );
  });

  return (
    <div ref={ref} {...rest}>
      <div ref={innerRef} className="absolute inset-0">
        {children}
      </div>
    </div>
  );
}
