"use client";

import { memo, useMemo, useRef } from "react";
import Image from "next/image";
import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { gsap, ScrollTrigger, MOTION_OK, useMotion } from "./useMotion";
import { getShowcasePieces } from "./showcaseLooks";
import SplitHeading from "./SplitHeading";
import "./motion.css";

const SIDE_ANGLE = 64;
// With fewer pieces the loop would show an empty side.
const MIN_PIECES_TO_LOOP = 5;
const clamp = gsap.utils.clamp;

function Hanger() {
  return (
    <svg className="rack-hanger" viewBox="0 0 120 48" fill="none" aria-hidden="true">
      <path
        d="M60 22V16c0-3 6-4 6-9a6 6 0 0 0-12-1M60 22 8 46h104L60 22Z"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function PieceDetails({ product }) {
  return (
    <>
      <h3 className="rack-name font-heading">{product.name}</h3>
      <p className="rack-price">₹{Number(product.price).toLocaleString("en-IN")}</p>
      <Link href={`/product/${product._id}`} className="rack-button">
        {product.totalStock > 0 ? "See availability" : "View details"}
      </Link>
    </>
  );
}

/**
 * The collection hanging on a rail. Holding the mouse left or right of the
 * middle moves the rail; on touch screens it is swiped. Page scrolling is not
 * affected. With reduced motion, or on very short screens, it is a normal row
 * that scrolls sideways.
 */
function CollectionShowcase({ products, notes = [] }) {
  const ref = useRef(null);
  const railRef = useRef(null);
  const pieces = useMemo(() => getShowcasePieces(products), [products]);
  const count = pieces.length;

  useMotion(
    ref,
    (section) => {
      if (count < 2) return;
      section.classList.add("is-live");

      const items = gsap.utils.toArray(".rack-item", section);
      const shades = gsap.utils.toArray(".rack-shade", section);
      const captions = gsap.utils.toArray(".rack-caption", section);
      const counter = section.querySelector(".rack-counter-now");
      const view = section.querySelector(".rack-view");
      const loops = count >= MIN_PIECES_TO_LOOP;
      const limit = (value) => (loops ? value : clamp(0, count - 1, value));
      const wrap = gsap.utils.wrap(0, count);

      let near = 0;
      let far = 0;
      const measure = () => {
        const width = items[0].offsetWidth;
        near = width * 0.84;
        far = width * 0.34;
      };

      let active = -1;
      const showCaption = (index) => {
        if (index === active) return;
        active = index;
        counter.textContent = String(index + 1).padStart(2, "0");
        captions.forEach((caption, i) => caption.classList.toggle("is-active", i === index));
        gsap.fromTo(
          captions[index].children,
          { y: 26, opacity: 0 },
          { y: 0, opacity: 1, duration: 0.7, stagger: 0.07, ease: "power3.out", overwrite: true }
        );
      };

      // `position` follows `target`; whole numbers mean one piece is in the middle.
      let position = loops ? -2 : 0;
      let target = position;
      let speed = 0; // pieces per second, while the mouse is at a side
      let sway = 0;

      const draw = () => {
        items.forEach((item, i) => {
          let offset = i - position;
          if (loops) offset = gsap.utils.wrap(-count / 2, count / 2, offset);
          const turned = clamp(-1, 1, offset);
          const distance = Math.abs(offset);
          gsap.set(item, {
            x: turned * near + (offset - turned) * far,
            rotationY: -turned * SIDE_ANGLE,
            rotation: sway,
            scale: 1 - Math.min(distance, 1) * 0.12,
            zIndex: 100 - Math.round(distance * 10),
            // Pieces change sides at the far end of the loop, so fade them there.
            autoAlpha: loops ? clamp(0, 1, (count / 2 - distance) * 1.6) : 1,
          });
          shades[i].style.opacity = Math.min(distance, 1) * 0.5;
        });
        showCaption(wrap(Math.round(position)));
      };

      const tick = (time, deltaMs) => {
        const seconds = Math.min(deltaMs, 50) / 1000;
        target = limit(target + speed * seconds);
        const gap = target - position;
        if (Math.abs(gap) < 0.0005 && Math.abs(sway) < 0.01) return;
        position += gap * (1 - Math.exp(-seconds * 6));
        // The clothes lean while the rail moves.
        sway += (clamp(-3, 3, gap * -5) - sway) * (1 - Math.exp(-seconds * 8));
        draw();
      };

      const settle = () => {
        speed = 0;
        target = limit(Math.round(target));
      };
      const step = (amount) => {
        speed = 0;
        target = limit(Math.round(target) + amount);
      };
      const goTo = (index) => {
        const amount = index - wrap(Math.round(target));
        step(loops ? gsap.utils.wrap(-count / 2, count / 2, amount) : amount);
      };

      // Mouse: the further from the middle, the faster the rail moves.
      const handleMouse = (event) => {
        if (event.pointerType !== "mouse") return;
        const box = view.getBoundingClientRect();
        const fromMiddle = event.clientX - (box.left + box.width / 2);
        const calmZone = items[0].offsetWidth * 0.55;
        const reach = (Math.abs(fromMiddle) - calmZone) / (box.width / 2 - calmZone);
        if (reach <= 0) {
          if (speed) settle();
          return;
        }
        speed = Math.sign(fromMiddle) * (0.6 + 1.4 * Math.min(reach, 1));
      };
      const handleLeave = (event) => {
        if (event.pointerType === "mouse" && speed) settle();
      };

      // Touch: swipe sideways. Up and down still scrolls the page (touch-action).
      let swipe = null;
      const handleDown = (event) => {
        if (event.pointerType === "mouse") return;
        swipe = { x: event.clientX, from: Math.round(target), moved: false };
      };
      const handleSwipe = (event) => {
        if (!swipe || event.pointerType === "mouse") return;
        const distance = event.clientX - swipe.x;
        if (Math.abs(distance) > 8) swipe.moved = true;
        if (swipe.moved) target = limit(swipe.from - distance / near);
      };
      const handleUp = (event) => {
        if (!swipe || event.pointerType === "mouse") return;
        const distance = event.clientX - swipe.x;
        const moved = target - swipe.from;
        // A short quick swipe still moves one piece.
        if (swipe.moved && Math.abs(distance) > 30 && Math.abs(moved) < 0.5) {
          target = limit(swipe.from - Math.sign(distance));
        }
        settle();
        swipe = null;
      };
      const handleCancel = () => {
        if (swipe) settle();
        swipe = null;
      };

      const listeners = [
        ["pointermove", handleMouse],
        ["pointerleave", handleLeave],
        ["pointerdown", handleDown],
        ["pointermove", handleSwipe],
        ["pointerup", handleUp],
        ["pointercancel", handleCancel],
      ];
      listeners.forEach(([name, handler]) => view.addEventListener(name, handler));

      railRef.current = {
        step,
        goTo,
        isInFront: (index) => wrap(Math.round(target)) === index,
      };

      measure();
      draw();
      gsap.ticker.add(tick);

      ScrollTrigger.create({
        trigger: section,
        start: "top 60%",
        once: true,
        // The first piece glides in when the rail comes into view.
        onEnter: () => goTo(0),
      });
      const resize = new ResizeObserver(() => {
        measure();
        draw();
      });
      resize.observe(view);

      return () => {
        gsap.ticker.remove(tick);
        resize.disconnect();
        listeners.forEach(([name, handler]) => view.removeEventListener(name, handler));
        railRef.current = null;
        section.classList.remove("is-live");
        captions.forEach((caption) => caption.classList.remove("is-active"));
      };
    },
    pieces.map((piece) => piece.src).join("|"),
    `${MOTION_OK} and (min-height: 620px)`
  );

  if (count === 0) return null;

  // Keyboard users: bring the focused piece to the front.
  const handleFocus = (event, index) => {
    if (event.currentTarget.matches(":focus-visible")) railRef.current?.goTo(index);
  };

  // A piece at the side comes to the front first; the front one opens its product.
  const handleClick = (event, index) => {
    const rail = railRef.current;
    if (!rail || rail.isInFront(index)) return;
    event.preventDefault();
    rail.goTo(index);
  };

  return (
    <section ref={ref} className="rack" aria-label="The wardrobe">
      <div className="rack-stage">
        <div className="rack-head">
          <SplitHeading text="The Wardrobe" className="rack-title" />
          <div className="rack-controls">
            <p className="rack-counter" aria-hidden="true">
              <span className="rack-counter-now">01</span> / {String(count).padStart(2, "0")}
            </p>
            <button type="button" aria-label="Previous piece" onClick={() => railRef.current?.step(-1)}>
              <ChevronLeft size={18} />
            </button>
            <button type="button" aria-label="Next piece" onClick={() => railRef.current?.step(1)}>
              <ChevronRight size={18} />
            </button>
          </div>
        </div>

        <div className="rack-view">
          <span className="rack-ghost" aria-hidden="true">SOUL SEAM</span>
          <div className="rack-rail" aria-hidden="true" />
          <ul className="rack-items">
            {pieces.map(({ src, product }, index) => (
              <li key={src} className="rack-item">
                <Link
                  href={`/product/${product._id}`}
                  className="rack-link"
                  aria-label={`View ${product.name}`}
                  onFocus={(event) => handleFocus(event, index)}
                  onClick={(event) => handleClick(event, index)}
                  draggable={false}
                >
                  <Hanger />
                  <span className="rack-photo">
                    <Image
                      src={src}
                      alt=""
                      fill
                      sizes="(max-width: 768px) 70vw, 380px"
                      // Loaded during the logo intro, so no empty frame is seen
                      loading="eager"
                      // Cloudinary photos are already resized (see showcaseLooks.js)
                      unoptimized={src.includes("res.cloudinary.com")}
                      fetchPriority="low"
                      draggable={false}
                    />
                    <span className="rack-shade" />
                  </span>
                </Link>
                <div className="rack-item-details">
                  <PieceDetails product={product} />
                </div>
              </li>
            ))}
          </ul>
        </div>

        <div className="rack-captions">
          {pieces.map(({ src, product }) => (
            <div key={src} className="rack-caption">
              <PieceDetails product={product} />
            </div>
          ))}
        </div>

        {notes.length > 0 && (
          <div className="rack-strip" aria-hidden="true">
            <div className="rack-strip-track">
              {[0, 1, 2, 3].map((copy) => (
                <span key={copy}>
                  {notes.map((note) => (
                    <span key={note} className="rack-strip-note">{note}</span>
                  ))}
                </span>
              ))}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

export default memo(CollectionShowcase);
