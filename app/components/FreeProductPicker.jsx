"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useCart } from "../CartContext";
import { showToast } from "./Toast";

/**
 * Lets the customer pick the one product a SoulBadge reward gives them.
 * @param {Array} products - in-stock products from /api/soulbadges
 * @param {Function} onPicked - called after the product is in the cart
 */
export default function FreeProductPicker({ products, onPicked, onClose }) {
  const { setFreeItem } = useCart();
  const [picked, setPicked] = useState(null); // { productId, size }

  useEffect(() => {
    // Capture, so Escape does not also close a popup behind this one
    const onKey = (e) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      onClose();
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  function confirm() {
    const product = products.find((p) => p._id === picked?.productId);
    if (!product) return;
    setFreeItem({
      productId: product._id, name: product.name, image: product.image, price: product.price, size: picked.size,
    });
    showToast("Your free product is in your cart", "success");
    onPicked();
  }

  return createPortal(
    <div
      className="fixed inset-0 z-[10010] flex items-center justify-center bg-black/85 p-4 backdrop-blur-md"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="free-product-title"
        className="flex max-h-[90vh] w-full max-w-2xl flex-col rounded-3xl border border-amber-200/25 bg-gradient-to-b from-zinc-900 to-black text-white"
      >
        <div className="flex items-start justify-between gap-4 px-6 pt-6">
          <div>
            <h2 id="free-product-title" className="text-2xl font-bold">Choose your free product</h2>
            <p className="mt-1 text-sm text-white/60">Pick one product and a size. You pay ₹0 for it.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="p-1 text-2xl leading-none text-white/50 hover:text-white">
            ×
          </button>
        </div>

        <div className="grid grid-cols-2 gap-4 overflow-y-auto px-6 py-5 sm:grid-cols-3">
          {products.length === 0 && (
            <p className="col-span-full py-8 text-center text-white/60">
              No free products are available right now. Your reward stays in your account, so please check again soon.
            </p>
          )}
          {products.map((p) => {
            const active = picked?.productId === p._id;
            return (
              <div
                key={p._id}
                className={`rounded-2xl border p-3 transition-colors ${active ? "border-amber-300/70 bg-amber-300/5" : "border-white/10 bg-black/40"}`}
              >
                <div className="relative aspect-[4/5] overflow-hidden rounded-xl bg-white/5">
                  {p.image && <Image src={p.image} alt={p.name} fill sizes="200px" className="object-cover" />}
                </div>
                <p className="mt-2 text-sm font-semibold leading-snug">{p.name}</p>
                <p className="text-sm">
                  <span className="text-white/45 line-through">₹{p.price.toLocaleString("en-IN")}</span>{" "}
                  <span className="font-bold text-amber-300">₹0</span>
                </p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {p.sizes.map((size) => {
                    const on = active && picked.size === size;
                    return (
                      <button
                        key={size}
                        type="button"
                        aria-pressed={on}
                        aria-label={`${p.name}, size ${size}`}
                        onClick={() => setPicked({ productId: p._id, size })}
                        className={`min-w-9 rounded-full border px-2.5 py-1.5 text-xs font-bold transition-colors ${
                          on ? "border-amber-300 bg-amber-300 text-black" : "border-white/25 text-white/80 hover:border-white/60"
                        }`}
                      >
                        {size}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>

        <div className="border-t border-white/10 px-6 py-4">
          <button
            type="button"
            onClick={confirm}
            disabled={!picked}
            className="w-full rounded-full bg-white py-3.5 font-bold text-black transition-colors hover:bg-white/90 disabled:opacity-40"
          >
            {picked ? "Grab Now for FREE" : "Select a size to continue"}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
