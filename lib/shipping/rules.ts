/**
 * Shipping and Cash-on-Delivery rules, set in Admin → Settings → Shipping & COD.
 *
 * One place decides what a shopper pays for delivery and whether they may pay on delivery: the
 * checkout quote, order creation, the admin's manual orders and the policy / FAQ pages all read
 * these, so what the site promises and what it charges cannot drift apart.
 *
 * Stored on the `settings` document. The first three keys predate this file and keep their names
 * (defaultShippingFee, freeShippingMinOrder, defaultCodFee) so nothing already saved is lost.
 */

export type CodFeeType = "flat" | "percent";

export interface ShippingRules {
  /** Flat delivery charge on orders below `freeShippingMinOrder`. */
  shippingFee: number;
  /** Orders at or above this subtotal ship free. 0 = every order ships free. */
  freeShippingMinOrder: number;

  /** Master switch for Cash on Delivery. */
  codEnabled: boolean;
  /** "flat": `codFee` rupees per order. "percent": `codFee` % of the order subtotal. */
  codFeeType: CodFeeType;
  /** The COD handling fee: rupees, or a percentage when `codFeeType` is "percent". 0 = no fee. */
  codFee: number;
  /** With a percentage fee, never charge less than this (rupees). 0 = no minimum. */
  codFeeMin: number;
  /** COD orders at or above this subtotal pay no COD fee. 0 = never waived. */
  codFeeFreeAbove: number;
  /** COD only from this subtotal up. 0 = no minimum. */
  codMinOrder: number;
  /** No COD above this subtotal (online payment only). 0 = no limit. */
  codMaxOrder: number;
  /** States where COD is not offered (e.g. where too many COD parcels come back). */
  codBlockedStates: string[];
  /** PIN codes, or PIN prefixes like "84" or "8340", where COD is not offered. */
  codBlockedPincodes: string[];
}

/**
 * Used for any rule not saved yet. COD carries no fee by default: the old shop never charged one, and
 * the ₹60 that the new site added at the last step of checkout was costing orders.
 */
export const DEFAULT_SHIPPING_RULES: ShippingRules = {
  shippingFee: 99,
  freeShippingMinOrder: 2000,
  codEnabled: true,
  codFeeType: "flat",
  codFee: 0,
  codFeeMin: 0,
  codFeeFreeAbove: 0,
  codMinOrder: 0,
  codMaxOrder: 0,
  codBlockedStates: [],
  codBlockedPincodes: [],
};

const money = (v: unknown, fallback: number) => {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : fallback;
};
const list = (v: unknown): string[] =>
  (Array.isArray(v) ? v : typeof v === "string" ? v.split(/[\s,;\n]+/) : [])
    .map((s) => String(s).trim())
    .filter(Boolean);

/** The rules from a settings document, with defaults for anything missing or malformed. */
export function shippingRulesFrom(settings: Record<string, unknown> | null | undefined): ShippingRules {
  const s = settings ?? {};
  const d = DEFAULT_SHIPPING_RULES;
  return {
    shippingFee: money(s.defaultShippingFee, d.shippingFee),
    freeShippingMinOrder: money(s.freeShippingMinOrder, d.freeShippingMinOrder),
    codEnabled: typeof s.codEnabled === "boolean" ? s.codEnabled : d.codEnabled,
    codFeeType: s.codFeeType === "percent" ? "percent" : "flat",
    codFee: money(s.defaultCodFee, d.codFee),
    codFeeMin: money(s.codFeeMin, d.codFeeMin),
    codFeeFreeAbove: money(s.codFeeFreeAbove, d.codFeeFreeAbove),
    codMinOrder: money(s.codMinOrder, d.codMinOrder),
    codMaxOrder: money(s.codMaxOrder, d.codMaxOrder),
    codBlockedStates: list(s.codBlockedStates),
    codBlockedPincodes: list(s.codBlockedPincodes).filter((p) => /^\d{1,6}$/.test(p)),
  };
}

/** The rules as settings keys, for saving from the admin form. */
export function shippingRulesToSettings(r: ShippingRules): Record<string, unknown> {
  return {
    defaultShippingFee: r.shippingFee,
    freeShippingMinOrder: r.freeShippingMinOrder,
    codEnabled: r.codEnabled,
    codFeeType: r.codFeeType,
    defaultCodFee: r.codFee,
    codFeeMin: r.codFeeMin,
    codFeeFreeAbove: r.codFeeFreeAbove,
    codMinOrder: r.codMinOrder,
    codMaxOrder: r.codMaxOrder,
    codBlockedStates: r.codBlockedStates,
    codBlockedPincodes: r.codBlockedPincodes,
  };
}

/** Delivery charge for a subtotal (product-level free shipping is handled by the calculator). */
export function shippingFeeFor(r: ShippingRules, subtotal: number): number {
  if (r.freeShippingMinOrder === 0 || subtotal >= r.freeShippingMinOrder) return 0;
  return r.shippingFee;
}

/** COD handling fee for a subtotal, before any per-product COD charge. */
export function codFeeFor(r: ShippingRules, subtotal: number): number {
  if (!r.codFee) return 0;
  if (r.codFeeFreeAbove > 0 && subtotal >= r.codFeeFreeAbove) return 0;
  if (r.codFeeType === "percent") {
    const fee = Math.round(((subtotal * r.codFee) / 100) * 100) / 100;
    return Math.max(fee, r.codFeeMin);
  }
  return r.codFee;
}

const norm = (s: string) => s.toLowerCase().replace(/&/g, "and").replace(/[^a-z]/g, "");

/** Why COD cannot be offered for this order, or null when it can. */
export function codBlockReason(
  r: ShippingRules,
  order: { subtotal: number; state?: string; postalCode?: string }
): string | null {
  const rs = (n: number) => `₹${n.toLocaleString("en-IN")}`;
  if (!r.codEnabled) return "Cash on Delivery is not available right now. Please pay online.";
  if (r.codMinOrder > 0 && order.subtotal < r.codMinOrder) return `Cash on Delivery is available on orders of ${rs(r.codMinOrder)} and above.`;
  if (r.codMaxOrder > 0 && order.subtotal > r.codMaxOrder) return `Cash on Delivery is available on orders up to ${rs(r.codMaxOrder)}. Please pay online.`;
  const blockedState = order.state ? r.codBlockedStates.find((s) => norm(s) === norm(order.state!)) : undefined;
  if (blockedState) return `Cash on Delivery is not available in ${blockedState}. Please pay online.`;
  const pin = String(order.postalCode || "").trim();
  if (pin && r.codBlockedPincodes.some((p) => pin.startsWith(p))) return `Cash on Delivery is not available for PIN code ${pin}. Please pay online.`;
  return null;
}

/** "no extra charge", "₹60", "2% (min ₹40)", for the policy pages and the admin preview. */
export function describeCodFee(r: ShippingRules): string {
  if (!r.codFee) return "no extra charge";
  const base = r.codFeeType === "percent" ? `${r.codFee}% of the order${r.codFeeMin ? ` (at least ₹${r.codFeeMin.toLocaleString("en-IN")})` : ""}` : `₹${r.codFee.toLocaleString("en-IN")}`;
  return r.codFeeFreeAbove ? `${base}, waived on orders of ₹${r.codFeeFreeAbove.toLocaleString("en-IN")} and above` : base;
}
