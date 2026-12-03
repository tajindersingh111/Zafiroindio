import { listPrice, sellingPrice } from "@/lib/price-rules";

/**
 * The price of one size/colour of a product, worked out the same way checkout does (lib/pricing.ts).
 *
 * A variable product's own `price` is a leftover from the old shop and is not what anyone pays: each
 * size carries its own price. Showing the product-level figure made a 3 × 5 ft rug read ₹999 on the
 * shop and in the cart while checkout charged the size's real ₹1,499. Anything that shows or adds a
 * price for a chosen size goes through here, so the shop, the cart and checkout agree.
 */
type Attr = { name: string; value: string };
type Variation = { price?: number | null; salePrice?: number | null; attributes?: Attr[] | Record<string, unknown> };
type Priceable = { price: number; oldPrice: number; variations?: Variation[] };

const attrsOf = (v: Variation): Attr[] =>
  Array.isArray(v.attributes)
    ? v.attributes
    : v.attributes && typeof v.attributes === "object"
      ? Object.entries(v.attributes).map(([name, value]) => ({ name, value: String(value ?? "") }))
      : [];

/** The variation for a size/colour, matched like checkout: every chosen value must be on it. */
export function variationFor<V extends Variation>(p: { variations?: V[] }, size?: string, color?: string): V | undefined {
  const list = p.variations;
  if (!list?.length) return undefined;
  const wanted = [size, color].filter(Boolean).map((v) => String(v).toLowerCase());
  if (!wanted.length) return list[0];
  return list.find((v) => wanted.every((w) => attrsOf(v).some((a) => String(a.value).toLowerCase() === w)));
}

/** What this size/colour sells for, and the struck-through price beside it. */
export function priceFor(p: Priceable, size?: string, color?: string): { price: number; oldPrice: number; discount: number } {
  const v = variationFor(p, size, color);
  const price = v ? sellingPrice(v) || p.price : p.price;
  const oldPrice = v ? Math.max(listPrice(v), price) : Math.max(p.oldPrice || 0, price);
  return { price, oldPrice, discount: oldPrice > price ? Math.round(((oldPrice - price) / oldPrice) * 100) : 0 };
}
