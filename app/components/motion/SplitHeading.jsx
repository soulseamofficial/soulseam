"use client";

import { Fragment, useRef } from "react";
import { gsap, useMotion } from "./useMotion";
import "./motion.css";

/** A heading whose words rise into place. `text` must be plain text. */
export default function SplitHeading({ as: Tag = "h2", text, ...rest }) {
  const ref = useRef(null);

  useMotion(
    ref,
    (element) => {
      gsap.from(element.querySelectorAll(".split-word"), {
        yPercent: 115,
        duration: 1.2,
        ease: "power4.out",
        stagger: 0.09,
        scrollTrigger: { trigger: element, start: "top 90%", once: true },
      });
    },
    text
  );

  return (
    <Tag ref={ref} {...rest}>
      {text.split(" ").map((word, index) => (
        <Fragment key={index}>
          {index > 0 && " "}
          <span className="split-mask">
            <span className="split-word">{word}</span>
          </span>
        </Fragment>
      ))}
    </Tag>
  );
}
