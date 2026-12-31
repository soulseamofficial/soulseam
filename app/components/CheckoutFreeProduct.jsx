"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useCart } from "../CartContext";
import FreeProductPicker from "./FreeProductPicker";
import SoulBadgeIcon from "./SoulBadgeIcon";

/** Matches the free product in the cart with the customer's rewards. The server checks it again. */
export function useFreeProduct() {
  const { freeItem, setFreeItem } = useCart();
  const [data, setData] = useState(null); // null while loading
  const hasFreeItem = Boolean(freeItem);

  // Loads again when the free product was used or removed
  useEffect(() => {
    let stopped = false;
    fetch("/api/soulbadges", { credentials: "include" })
      .then(async (res) => (res.status === 401 ? { loggedOut: true } : res.json()))
      .catch(() => ({}))
      .then((json) => !stopped && setData(json));
    return () => {
      stopped = true;
    };
  }, [hasFreeItem]);

  const reward = (data?.rewards || []).find((r) => r.status === "AVAILABLE") || null;
  const product = freeItem && (data?.products || []).find((p) => p._id === freeItem.productId);
  const usable = reward && product && product.sizes.includes(freeItem.size);
  return {
    loading: data === null,
    loggedOut: Boolean(data?.loggedOut),
    products: data?.products || [],
    reward,
    freeItem,
    item: usable ? { ...freeItem, name: product.name, image: product.image, price: product.price } : null,
    selection: usable ? { rewardId: reward._id, productId: product._id, size: freeItem.size } : null,
    remove: () => setFreeItem(null),
  };
}

const boxClass = "mt-6 flex items-center gap-3 rounded-xl border border-amber-300/30 bg-amber-300/5 px-4 py-3";

export default function CheckoutFreeProduct({ free }) {
  const [picking, setPicking] = useState(false);
  const { loading, loggedOut, products, reward, freeItem, item, remove } = free;
  if (loading || (!freeItem && !reward)) return null;

  return (
    <>
      {item ? (
        <div className={boxClass}>
          <div className="relative h-14 w-12 shrink-0 overflow-hidden rounded-lg bg-white/5">
            {item.image && <Image src={item.image} alt={item.name} fill sizes="48px" className="object-cover" />}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-bold leading-snug text-white/90">{item.name}</p>
            <p className="text-xs text-white/60">
              Size {item.size} · <span className="line-through">₹{item.price.toLocaleString("en-IN")}</span>{" "}
              <span className="font-bold text-amber-300">FREE</span>
            </p>
          </div>
          <button type="button" onClick={remove} className="shrink-0 rounded-full border border-white/25 px-4 py-2 text-sm font-bold text-white/80 hover:bg-white/10">
            Remove
          </button>
        </div>
      ) : freeItem && !reward ? (
        <div className={boxClass}>
          <p className="flex-1 text-sm text-amber-200/90">
            {loggedOut ? (
              <><Link href="/login" className="underline">Log in</Link> to use your free product.</>
            ) : (
              "You have no free product reward available right now."
            )}
          </p>
          <button type="button" onClick={remove} className="shrink-0 text-sm font-bold text-white/70 underline">Remove</button>
        </div>
      ) : (
        <div className={`${boxClass} flex-wrap`}>
          <SoulBadgeIcon size={44} className="shrink-0" />
          <div className="min-w-0 flex-1">
            <p className="font-bold text-white/90">Free product available</p>
            <p className="text-xs text-white/60">
              {freeItem ? "The one you picked is not available any more. Please pick another." : `For collecting ${reward.milestone} SoulBadges`}
            </p>
          </div>
          <button type="button" onClick={() => setPicking(true)} className="w-full rounded-full bg-white px-4 py-2.5 text-sm font-bold text-black hover:bg-white/90">
            Grab Now for FREE
          </button>
        </div>
      )}
      {picking && <FreeProductPicker products={products} onClose={() => setPicking(false)} onPicked={() => setPicking(false)} />}
    </>
  );
}
