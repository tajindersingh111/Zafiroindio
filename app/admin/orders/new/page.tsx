"use client";

/**
 * Add order — for the ones that arrive on WhatsApp, over the phone or in person.
 *
 * Nothing here decides a price. Staff pick products and quantities; the server re-prices the whole
 * cart from the database, works out shipping and the COD fee, reserves stock and allots the order
 * number. So a slip of the keyboard cannot sell a ₹1,199 set for ₹11.
 */

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { PageShell, PageHeader, SectionCard, Btn, LoadingSpinner } from "@/components/admin/Shared";

interface Variation {
  id: string;
  sku?: string;
  price?: number;
  salePrice?: number;
  stock?: number;
  attributes?: { name: string; value: string }[];
}
interface Product {
  id: string;
  slug: string;
  name: string;
  price: number;
  salePrice?: number;
  sku?: string;
  stock?: number;
  variations?: Variation[];
}

/** Sizes come from the variations, where the attribute is named "size" (any casing). */
function sizesOf(p?: Product): string[] {
  if (!p?.variations?.length) return [];
  const seen: string[] = [];
  for (const v of p.variations) {
    for (const a of v.attributes ?? []) {
      if (/size/i.test(a.name) && a.value && !seen.includes(a.value)) seen.push(a.value);
    }
  }
  return seen;
}

/** The variation for a size, so the line shows what that size actually costs. */
function variationFor(p: Product | undefined, size: string): Variation | undefined {
  if (!p?.variations?.length || !size) return undefined;
  return p.variations.find((v) => (v.attributes ?? []).some((a) => /size/i.test(a.name) && a.value === size));
}
interface Line { key: string; productId: string; qty: number; size: string; color: string }

const PAYMENT_METHODS = [
  { value: "cod", label: "Cash on delivery" },
  { value: "upi", label: "UPI" },
  { value: "card", label: "Card" },
  { value: "netbanking", label: "Net banking" },
  { value: "wallet", label: "Wallet" },
  { value: "gateway", label: "Payment gateway" },
];

const STATES = [
  "Andaman and Nicobar Islands", "Andhra Pradesh", "Arunachal Pradesh", "Assam", "Bihar", "Chandigarh",
  "Chhattisgarh", "Dadra and Nagar Haveli and Daman and Diu", "Delhi", "Goa", "Gujarat", "Haryana",
  "Himachal Pradesh", "Jammu and Kashmir", "Jharkhand", "Karnataka", "Kerala", "Ladakh", "Lakshadweep",
  "Madhya Pradesh", "Maharashtra", "Manipur", "Meghalaya", "Mizoram", "Nagaland", "Odisha", "Puducherry",
  "Punjab", "Rajasthan", "Sikkim", "Tamil Nadu", "Telangana", "Tripura", "Uttar Pradesh", "Uttarakhand",
  "West Bengal",
];

const field = "w-full px-3 py-2 text-sm border border-stone/30 rounded-sm bg-cream-card text-ink focus:outline-none focus:border-indigo";
const label = "block text-[10px] font-bold text-stone uppercase tracking-widest mb-1.5";
const rupees = (n: number) => "₹" + Math.round(n).toLocaleString("en-IN");
const newKey = () => Math.random().toString(36).slice(2, 9);

export default function NewOrderPage() {
  const router = useRouter();
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [customerEmail, setCustomerEmail] = useState("");
  const [address1, setAddress1] = useState("");
  const [address2, setAddress2] = useState("");
  const [city, setCity] = useState("");
  const [state, setState] = useState("");
  const [postalCode, setPostalCode] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("cod");
  const [markPaid, setMarkPaid] = useState(false);
  const [type, setType] = useState("retail");
  const [discount, setDiscount] = useState("");
  const [note, setNote] = useState("Order received on WhatsApp");
  const [lines, setLines] = useState<Line[]>([{ key: newKey(), productId: "", qty: 1, size: "", color: "" }]);

  useEffect(() => {
    fetch("/api/admin/products?pageSize=500")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d || d.error) { router.push("/admin/login"); return; }
        setProducts(d.products ?? []);
        setLoading(false);
      })
      .catch(() => setLoading(false));
  }, [router]);

  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);

  /** What one line costs — sale price first, the same order the catalogue uses. A guide only. */
  function linePrice(l: Line): number {
    const p = byId.get(l.productId);
    if (!p) return 0;
    const v = variationFor(p, l.size);
    const unit = v ? (v.salePrice || v.price || p.price) : (p.salePrice || p.price);
    return (unit || 0) * l.qty;
  }
  const subtotal = lines.reduce((t, l) => t + linePrice(l), 0);

  const setLine = (key: string, patch: Partial<Line>) =>
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");

    const items = lines
      .filter((l) => l.productId && l.qty > 0)
      .map((l) => ({ productId: l.productId, quantity: l.qty, size: l.size || undefined, color: l.color || undefined }));
    if (!items.length) { setError("Add at least one product."); return; }

    setSaving(true);
    try {
      const shipping = { address1, address2, city, state, postalCode, country: "India", phone: customerPhone, email: customerEmail };
      const res = await fetch("/api/admin/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customerName,
          customerEmail,
          customerPhone,
          shipping,
          billing: shipping,
          items,
          paymentMethod,
          paymentStatus: markPaid ? "paid" : "pending",
          type,
          discount: Number(discount) || 0,
          note,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { setError(data.error || "Could not create the order."); setSaving(false); return; }
      router.push(`/admin/orders/${data.order.id}`);
    } catch {
      setError("Network problem. Please try again.");
      setSaving(false);
    }
  }

  if (loading) return <PageShell><LoadingSpinner /></PageShell>;

  return (
    <PageShell>
      <PageHeader
        title="Add order"
        subtitle="For orders taken on WhatsApp, on the phone or in person"
        action={<Link href="/admin/orders" className="text-xs text-stone hover:text-ink">← Back to orders</Link>}
      />

      <form onSubmit={submit} className="space-y-6">
        {error && (
          <p role="alert" className="text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-sm px-4 py-3">{error}</p>
        )}

        <SectionCard title="Customer">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className={label} htmlFor="cname">Name *</label>
              <input id="cname" className={field} value={customerName} onChange={(e) => setCustomerName(e.target.value)} required minLength={2} />
            </div>
            <div>
              <label className={label} htmlFor="cphone">Mobile number *</label>
              <input id="cphone" className={field} value={customerPhone} onChange={(e) => setCustomerPhone(e.target.value)} required placeholder="96640 40447" />
            </div>
            <div>
              <label className={label} htmlFor="cemail">E-mail (optional)</label>
              <input id="cemail" type="email" className={field} value={customerEmail} onChange={(e) => setCustomerEmail(e.target.value)} placeholder="Leave blank if not given" />
            </div>
          </div>
          <p className="text-[11px] text-stone mt-2">
            With an e-mail the customer gets the order confirmation and invoice. Without one the order is still created.
          </p>
        </SectionCard>

        <SectionCard title="Delivery address">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="md:col-span-2">
              <label className={label} htmlFor="addr1">House / flat, street *</label>
              <input id="addr1" className={field} value={address1} onChange={(e) => setAddress1(e.target.value)} required />
            </div>
            <div className="md:col-span-2">
              <label className={label} htmlFor="addr2">Area, landmark</label>
              <input id="addr2" className={field} value={address2} onChange={(e) => setAddress2(e.target.value)} />
            </div>
            <div>
              <label className={label} htmlFor="city">City *</label>
              <input id="city" className={field} value={city} onChange={(e) => setCity(e.target.value)} required />
            </div>
            <div>
              <label className={label} htmlFor="state">State *</label>
              <select id="state" className={field} value={state} onChange={(e) => setState(e.target.value)} required>
                <option value="">Select a state</option>
                {STATES.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </div>
            <div>
              <label className={label} htmlFor="pin">PIN code *</label>
              <input id="pin" className={field} value={postalCode} onChange={(e) => setPostalCode(e.target.value)} required inputMode="numeric" maxLength={6} />
            </div>
          </div>
        </SectionCard>

        <SectionCard
          title="Products"
          action={
            <Btn size="sm" variant="secondary" type="button" onClick={() => setLines((ls) => [...ls, { key: newKey(), productId: "", qty: 1, size: "", color: "" }])}>
              + Add product
            </Btn>
          }
        >
          <div className="space-y-3">
            {lines.map((l) => {
              const p = byId.get(l.productId);
              const sizes = sizesOf(p);
              return (
                <div key={l.key} className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end border-b border-stone/15 pb-3 last:border-0">
                  <div className="md:col-span-5">
                    <label className={label}>Product</label>
                    <select className={field} value={l.productId} onChange={(e) => setLine(l.key, { productId: e.target.value, size: "", color: "" })}>
                      <option value="">Select a product</option>
                      {products.map((pr) => <option key={pr.id} value={pr.id}>{pr.name}</option>)}
                    </select>
                  </div>
                  <div className="md:col-span-3">
                    <label className={label}>Size</label>
                    <select className={field} value={l.size} onChange={(e) => setLine(l.key, { size: e.target.value })} disabled={!sizes.length}>
                      <option value="">{sizes.length ? "Select a size" : "—"}</option>
                      {sizes.map((s) => <option key={s} value={s}>{s}</option>)}
                    </select>
                  </div>
                  <div className="md:col-span-2">
                    <label className={label}>Qty</label>
                    <input type="number" min={1} className={field} value={l.qty} onChange={(e) => setLine(l.key, { qty: Math.max(1, Number(e.target.value) || 1) })} />
                  </div>
                  <div className="md:col-span-1 text-sm font-serif font-bold text-ink pb-2">{rupees(linePrice(l))}</div>
                  <div className="md:col-span-1 pb-1">
                    {lines.length > 1 && (
                      <button type="button" onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))} className="text-xs text-rose-700 hover:underline">
                        Remove
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          <p className="text-[11px] text-stone mt-3">
            Indicative total: <strong className="text-ink">{rupees(subtotal)}</strong> before shipping and any COD fee. The
            server prices the order again from the catalogue when you save, and that price is the one that counts.
          </p>
        </SectionCard>

        <SectionCard title="Payment">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <div>
              <label className={label} htmlFor="pm">Payment method</label>
              <select id="pm" className={field} value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)}>
                {PAYMENT_METHODS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
              </select>
            </div>
            <div>
              <label className={label} htmlFor="otype">Order type</label>
              <select id="otype" className={field} value={type} onChange={(e) => setType(e.target.value)}>
                <option value="retail">Retail</option>
                <option value="b2b">B2B / wholesale</option>
              </select>
            </div>
            <div>
              <label className={label} htmlFor="disc">Discount (₹)</label>
              <input id="disc" type="number" min={0} className={field} value={discount} onChange={(e) => setDiscount(e.target.value)} placeholder="0" />
            </div>
            <div className="flex items-end pb-2">
              <label className="flex items-center gap-2 text-sm text-ink cursor-pointer">
                <input type="checkbox" checked={markPaid} onChange={(e) => setMarkPaid(e.target.checked)} />
                Money already received
              </label>
            </div>
          </div>
          <div className="mt-4">
            <label className={label} htmlFor="note">Note</label>
            <input id="note" className={field} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Order received on WhatsApp" />
          </div>
        </SectionCard>

        <div className="flex items-center gap-3">
          <Btn type="submit" disabled={saving}>{saving ? "Creating…" : "Create order"}</Btn>
          <Link href="/admin/orders" className="text-xs text-stone hover:text-ink">Cancel</Link>
        </div>
      </form>
    </PageShell>
  );
}
