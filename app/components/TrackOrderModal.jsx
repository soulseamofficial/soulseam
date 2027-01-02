"use client";

import { useEffect, useId, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { ArrowUpRight, Loader2, Search, X } from "lucide-react";
import { gsap, useMotion } from "./motion/useMotion";
import "./trackOrder.css";

const DELHIVERY_TRACKING_URL = "https://www.delhivery.com/tracking";

const STEPS = [
  { status: "CREATED", label: "Placed" },
  { status: "CONFIRMED", label: "Confirmed" },
  { status: "SHIPPED", label: "Shipped" },
  { status: "DELIVERED", label: "Delivered" },
];

const STATUS_MESSAGES = {
  CREATED: "We have received your order.",
  CONFIRMED: "Your order is confirmed and being prepared.",
  SHIPPED: "Your order is on its way to you.",
  DELIVERED: "Your order has been delivered.",
  CANCELLED: "This order was cancelled.",
};

const cleanOrderId = (value) => value.replace(/[#\s]/g, "").toUpperCase();

// SS0001, or the full database id very old orders have
const isOrderId = (id) => /^SS\d{4,}$/.test(id) || /^[0-9A-F]{24}$/.test(id);

// Same rule as the API: +91 and a leading 0 do not matter
const lastTenDigits = (value) => value.replace(/\D/g, "").slice(-10);

/** Parcel and its journey, drawn as one stitched gold seam. Decoration only. */
function ParcelJourney() {
  const maskId = useId();
  const seam = "M-20 372C110 420 176 300 290 322S420 440 540 380 640 190 760 214";
  return (
    <svg className="track-art" viewBox="0 0 760 460" preserveAspectRatio="xMaxYMin meet" fill="none" aria-hidden="true">
      <mask id={maskId} maskUnits="userSpaceOnUse" x="-20" y="0" width="800" height="460">
        <path className="track-seam-mask" d={seam} pathLength="1" stroke="#fff" strokeWidth="12" />
      </mask>
      <path d={seam} mask={`url(#${maskId})`} stroke="currentColor" strokeWidth="2" strokeDasharray="12 9" strokeLinecap="round" />

      <g className="track-parcel" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round">
        <path d="M560 92 672 136v118l-112 48-112-48V136l112-44Z" fill="#0d0a06" />
        <path d="M448 136l112 46 112-46M560 182v120" />
        {/* Ribbon */}
        <path d="M504 114l112 45v119M616 114l-112 45v119" opacity=".55" />
        {/* Butterfly bow, after the logo */}
        <path d="M560 136c-10-26-44-34-48-18-3 14 22 24 48 18Zm0 0c10-26 44-34 48-18 3 14-22 24-48 18Zm0 0c-14 2-28 14-22 22 7 8 20-6 22-22Zm0 0c14 2 28 14 22 22-7 8-20-6-22-22Z" fill="#0d0a06" />
      </g>
    </svg>
  );
}

function OrderResult({ order }) {
  const ref = useRef(null);
  const status = order.orderStatus || "CREATED";
  const reached = STEPS.findIndex((step) => step.status === status);
  const placedOn = new Date(order.createdAt).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });

  useMotion(
    ref,
    (card) => {
      gsap.from(card, { y: 20, opacity: 0, duration: 0.7, ease: "power3.out", clearProps: "transform,opacity" });
      const line = card.querySelector(".track-progress");
      if (line) gsap.from(line, { scaleX: 0, duration: 1.1, delay: 0.25, ease: "power3.inOut" });
    },
    `${order._id}-${status}`
  );

  return (
    <div ref={ref} className="track-result">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h3 className="font-heading text-2xl font-semibold">
          Order {order.orderNumber || order._id.slice(-8).toUpperCase()}
        </h3>
        <p className="text-xs text-white/60">Placed on {placedOn}</p>
      </div>
      <p className="mt-1 text-sm text-white/80">{STATUS_MESSAGES[status]}</p>

      {reached >= 0 && (
        <div className="track-steps">
          <span className="track-progress" style={{ width: `${(reached / (STEPS.length - 1)) * 75}%` }} />
          <ol>
            {STEPS.map((step, index) => (
              <li
                key={step.status}
                className={index <= reached ? "is-done" : ""}
                aria-current={index === reached ? "step" : undefined}
              >
                {step.label}
              </li>
            ))}
          </ol>
        </div>
      )}

      {order.delhiveryTrackingUrl && (
        <a href={order.delhiveryTrackingUrl} target="_blank" rel="noopener noreferrer" className="track-link mt-4">
          Follow the parcel live <ArrowUpRight size={15} aria-hidden="true" />
        </a>
      )}
    </div>
  );
}

function TrackOrderPanel({ onClose, initialOrder, defaultOrderId }) {
  const ref = useRef(null);
  const closeRef = useRef(null);
  const orderIdRef = useRef(null);
  const phoneRef = useRef(null);
  const [orderId, setOrderId] = useState(defaultOrderId || "");
  const [loading, setLoading] = useState(false);
  const [phone, setPhone] = useState("");
  const [error, setError] = useState(null); // { field, message }
  const [order, setOrder] = useState(initialOrder || null);

  useEffect(() => {
    const opener = document.activeElement;
    // From a tracking link the Order ID is already filled in, so only the phone is missing
    const field = orderIdRef.current?.value ? phoneRef.current : orderIdRef.current;
    (field || closeRef.current)?.focus({ preventScroll: true });
    return () => opener?.focus?.({ preventScroll: true });
  }, []);

  // Keep the Tab key inside the window
  const handleKeyDown = (event) => {
    if (event.key !== "Tab") return;
    const items = ref.current.querySelectorAll("a[href], button:not(:disabled), input");
    const first = items[0];
    const last = items[items.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  useMotion(ref, (panel) => {
    const lines = panel.querySelectorAll("[data-track-in]");
    gsap.set(lines, { transitionProperty: "none" });
    gsap
      .timeline({ defaults: { ease: "power3.out" } })
      .from(panel, { y: 36, duration: 0.8 })
      .from(lines, { y: 26, opacity: 0, duration: 0.8, stagger: 0.09, clearProps: "transform,opacity,transitionProperty" }, 0.12)
      .from(panel.querySelector(".track-parcel"), { y: 24, opacity: 0, duration: 1.1 }, 0.2)
      .fromTo(
        panel.querySelector(".track-seam-mask"),
        { strokeDasharray: "1 1", strokeDashoffset: 1 },
        { strokeDashoffset: 0, duration: 2.2, ease: "power2.inOut" },
        0.25
      );
  });

  const showError = (field, message) => {
    setError({ field, message });
    (field === "phone" ? phoneRef : orderIdRef).current?.focus();
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (loading) return;
    setError(null);
    setOrder(null);

    const id = cleanOrderId(orderId);
    if (!id) return showError("orderId", "Please enter your Order ID.");
    if (!isOrderId(id)) return showError("orderId", "That doesn't look right. Order IDs look like SS0001.");
    if (!phone.trim()) return showError("phone", "Please enter the phone number used for this order.");
    if (lastTenDigits(phone).length !== 10) return showError("phone", "Please enter a 10-digit phone number.");

    setLoading(true);
    try {
      const res = await fetch("/api/orders/track", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId: id, phone }),
      });
      if (res.status === 404) {
        showError("orderId", "We couldn't find an order with this Order ID and phone number. Please check both.");
        return;
      }
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error);
      setOrder(data.order);
    } catch {
      showError("orderId", "We couldn't check your order just now. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      ref={ref}
      role="dialog"
      aria-modal="true"
      aria-labelledby="track-order-title"
      className="track-panel"
      onKeyDown={handleKeyDown}
    >
      <ParcelJourney />

      <button ref={closeRef} type="button" onClick={onClose} className="track-close" aria-label="Close">
        <X size={20} />
      </button>

      <div className="track-content">
        <h2 id="track-order-title" data-track-in className="track-title">
          Track Your Order
        </h2>
        <p data-track-in className="track-subtitle">
          Your SoulSeam order, every step of the way.
        </p>

        {!initialOrder && (
          <form data-track-in onSubmit={handleSubmit} noValidate className="track-form">
            <label htmlFor="track-order-id" className="sr-only">
              Order ID
            </label>
            <input
              ref={orderIdRef}
              id="track-order-id"
              value={orderId}
              onChange={(event) => {
                setOrderId(event.target.value);
                setError(null);
              }}
              placeholder="Enter your Order ID"
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              maxLength={30}
              aria-invalid={error?.field === "orderId"}
              aria-describedby="track-order-message"
            />
            <label htmlFor="track-order-phone" className="sr-only">
              Phone number used for the order
            </label>
            <input
              ref={phoneRef}
              id="track-order-phone"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              value={phone}
              onChange={(event) => {
                setPhone(event.target.value);
                setError(null);
              }}
              placeholder="Phone number"
              maxLength={20}
              aria-invalid={error?.field === "phone"}
              aria-describedby="track-order-message"
            />
            <button type="submit" disabled={loading} className="track-button">
              {loading ? (
                <Loader2 size={18} className="animate-spin" aria-hidden="true" />
              ) : (
                <Search size={18} aria-hidden="true" />
              )}
              {loading ? "Checking..." : "Track Order"}
            </button>
          </form>
        )}

        <div id="track-order-message" aria-live="polite">
          {error && <p className="track-error">{error.message}</p>}
          {order && <OrderResult order={order} />}
        </div>

        <p data-track-in className="track-note">
          Have a courier tracking number?{" "}
          <a href={DELHIVERY_TRACKING_URL} target="_blank" rel="noopener noreferrer" className="track-link">
            Track it on Delhivery <ArrowUpRight size={14} aria-hidden="true" />
          </a>
        </p>
      </div>
    </div>
  );
}

/**
 * "Track Your Order" window. Finds an order by Order ID and phone number, or
 * shows `order` straight away when the page already has it (profile page).
 * `defaultOrderId` fills in the Order ID (tracking link in the confirmation message).
 */
const TrackOrderModal = ({ isOpen, onClose, order, defaultOrderId }) => {
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  }, [onClose]);

  // Escape closes the window, and the page behind it does not scroll
  useEffect(() => {
    if (!isOpen) return;
    const handleEscape = (event) => {
      if (event.key === "Escape") closeRef.current();
    };
    document.addEventListener("keydown", handleEscape);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", handleEscape);
      document.body.style.overflow = "";
    };
  }, [isOpen]);

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          className="track-overlay"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.3 }}
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) onClose();
          }}
        >
          <TrackOrderPanel onClose={onClose} initialOrder={order} defaultOrderId={defaultOrderId} />
        </motion.div>
      )}
    </AnimatePresence>
  );
};

export default TrackOrderModal;
