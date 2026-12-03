import { cached } from "@/lib/cache";
import { readSettings } from "@/lib/db/store";
import { describeCodFee, shippingRulesFrom } from "@/lib/shipping/rules";

export type ShippingTerms = {
  /** Orders at or above this value ship free. 0 = every order ships free. */
  freeShippingMinOrder: number;
  /** Flat shipping charge below the free-shipping value. */
  shippingFee: number;
  /** Flat COD handling fee in rupees (0 when there is none, or when it is a percentage). */
  codFee: number;
  /** Whether Cash on Delivery is offered at all. */
  codEnabled: boolean;
  /** The COD fee in words: "no extra charge", "₹60", "2% of the order"… */
  codFeeText: string;
};

/**
 * The shipping numbers the policy pages quote, read from the same rules the checkout charges from
 * (lib/shipping/rules.ts, set in Admin → Settings → Shipping & COD), so what the page promises and
 * what the shopper pays cannot disagree.
 */
export function getShippingTerms(): Promise<ShippingTerms> {
  return cached("shipping-terms", 5 * 60_000, async () => {
    const r = shippingRulesFrom(await readSettings<Record<string, unknown>>("settings").catch(() => null));
    return {
      freeShippingMinOrder: r.freeShippingMinOrder,
      shippingFee: r.shippingFee,
      codFee: r.codFeeType === "flat" ? r.codFee : 0,
      codEnabled: r.codEnabled,
      codFeeText: describeCodFee(r),
    };
  });
}

export const rupees = (n: number) => `₹${n.toLocaleString("en-IN")}`;
