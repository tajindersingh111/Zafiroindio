"use client";

import type { CartItemInput } from "@/lib/checkout/schema";

/**
 * "Buy it now" hands a single line to the checkout page without touching the cart — which is the
 * whole point of the button, and how the Shiprocket flow behaved too.
 *
 * sessionStorage (not the URL) so quantities and options cannot be edited in the address bar; the
 * server prices whatever arrives from the database anyway, so this is about intent, not trust.
 */

const KEY = "zafiro-buy-now";

export type BuyNowItem = Pick<CartItemInput, "productId" | "qty" | "size" | "color">;

let memory: {items: BuyNowItem[]; at:number} | undefined;
export function stashBuyNow(items: BuyNowItem[]): void {
  memory = {items, at:Date.now()};
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ items, at: Date.now() }));
  } catch {
    // The in-memory copy survives the client-side navigation.
  }
}

/** The stashed line, if it was put there in the last 30 minutes. */
export function readBuyNow(): BuyNowItem[] | null {
  try {
    if (memory && Date.now()-memory.at < 1800000) return memory.items;
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { items?: unknown; at?: unknown };
    if (typeof parsed.at === "number" && Date.now() - parsed.at > 30 * 60 * 1000) {
      clearBuyNow();
      return null;
    }
    if (!Array.isArray(parsed.items) || !parsed.items.length) return null;
    return parsed.items as BuyNowItem[];
  } catch {
    return null;
  }
}

export function clearBuyNow(): void {
  memory = undefined;
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // Nothing to do.
  }
}
