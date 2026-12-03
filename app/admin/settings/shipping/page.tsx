"use client";

import { useEffect, useMemo, useState } from "react";
import { PageShell, PageHeader, SectionCard, Btn, useToast, LoadingSpinner } from "@/components/admin/Shared";
import { INDIAN_STATES } from "@/lib/checkout/states";
import {
  DEFAULT_SHIPPING_RULES,
  codBlockReason,
  codFeeFor,
  describeCodFee,
  shippingFeeFor,
  shippingRulesFrom,
  shippingRulesToSettings,
  type ShippingRules,
} from "@/lib/shipping/rules";

const inputCls = "w-full px-3 py-2 border border-stone/30 rounded-sm bg-paper text-sm text-ink focus:outline-none focus:ring-2 focus:ring-madder/40";
const rs = (n: number) => "₹" + Math.round(n).toLocaleString("en-IN");

/** A number field that accepts an empty box (read as 0) without fighting the cursor. */
function Num({ label, hint, value, onChange, suffix = "₹", max }: { label: string; hint?: string; value: number; onChange: (n: number) => void; suffix?: string; max?: number }) {
  return (
    <label className="block">
      <span className="block text-xs font-semibold text-ink mb-1">{label}</span>
      <div className="flex items-center gap-2">
        <span className="text-xs text-stone w-4">{suffix}</span>
        <input
          type="number"
          min={0}
          max={max}
          step="any"
          className={inputCls}
          value={Number.isFinite(value) ? value : 0}
          onChange={(e) => onChange(Math.max(0, Math.min(max ?? Infinity, Number(e.target.value) || 0)))}
        />
      </div>
      {hint && <span className="block text-[11px] text-stone mt-1">{hint}</span>}
    </label>
  );
}

export default function ShippingCodSettingsPage() {
  const { addToast } = useToast();
  const [rules, setRules] = useState<ShippingRules | null>(null);
  const [saving, setSaving] = useState(false);
  const [pinText, setPinText] = useState("");
  const [sample, setSample] = useState(1199);

  useEffect(() => {
    fetch("/api/admin/settings")
      .then((r) => r.json())
      .then((d) => {
        const r = shippingRulesFrom(d.settings ?? {});
        setRules(r);
        setPinText(r.codBlockedPincodes.join(", "));
      })
      .catch(() => {
        setRules(DEFAULT_SHIPPING_RULES);
        addToast("Could not load the saved rules; showing the defaults.", "error");
      });
  }, [addToast]);

  const set = <K extends keyof ShippingRules>(key: K, value: ShippingRules[K]) => setRules((r) => (r ? { ...r, [key]: value } : r));

  async function save() {
    if (!rules) return;
    const pins = pinText.split(/[\s,;]+/).map((p) => p.trim()).filter(Boolean);
    const bad = pins.filter((p) => !/^\d{1,6}$/.test(p));
    if (bad.length) {
      addToast(`Not a PIN code or PIN prefix: ${bad.slice(0, 3).join(", ")}`, "error");
      return;
    }
    if (rules.codFeeType === "percent" && rules.codFee > 100) {
      addToast("A percentage COD fee cannot be above 100%.", "error");
      return;
    }
    const toSave = { ...rules, codBlockedPincodes: pins };
    setSaving(true);
    try {
      const res = await fetch("/api/admin/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(shippingRulesToSettings(toSave)),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || "Save failed");
      setRules(toSave);
      addToast("Shipping & COD rules saved. Checkout uses them from the next order.");
    } catch (e) {
      addToast(e instanceof Error ? e.message : "Save failed", "error");
    } finally {
      setSaving(false);
    }
  }

  // What a shopper would pay for a sample order, prepaid and COD, with the rules as they stand on screen.
  const preview = useMemo(() => {
    if (!rules) return null;
    const ship = shippingFeeFor(rules, sample);
    const codBlocked = codBlockReason(rules, { subtotal: sample });
    const cod = codFeeFor(rules, sample);
    return { ship, prepaid: sample + ship, codBlocked, cod, codTotal: sample + ship + cod };
  }, [rules, sample]);

  if (!rules || !preview) return <PageShell><LoadingSpinner /></PageShell>;

  return (
    <PageShell>
      <PageHeader
        title="Shipping & COD"
        subtitle="What delivery costs, when Cash on Delivery is offered, and what it costs. Checkout, the shipping policy and the FAQ all follow these rules."
        action={<Btn onClick={save} disabled={saving}>{saving ? "Saving…" : "Save rules"}</Btn>}
      />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <SectionCard title="Shipping charge">
          <div className="space-y-4">
            <Num label="Shipping charge" hint="Charged on orders below the free-shipping value." value={rules.shippingFee} onChange={(n) => set("shippingFee", n)} />
            <Num
              label="Free shipping from"
              hint="Orders of this value and above ship free. Put 0 to make every order ship free."
              value={rules.freeShippingMinOrder}
              onChange={(n) => set("freeShippingMinOrder", n)}
            />
            <p className="text-[11px] text-stone">A product marked “Free shipping” in its own settings always ships free.</p>
          </div>
        </SectionCard>

        <SectionCard title="Cash on Delivery charge">
          <div className="space-y-4">
            <label className="flex items-center gap-2 text-sm text-ink">
              <input type="checkbox" checked={rules.codEnabled} onChange={(e) => set("codEnabled", e.target.checked)} className="accent-indigo" />
              Offer Cash on Delivery
            </label>
            <div className="flex gap-4 text-sm">
              {(["flat", "percent"] as const).map((t) => (
                <label key={t} className="flex items-center gap-1.5">
                  <input type="radio" name="codFeeType" checked={rules.codFeeType === t} onChange={() => set("codFeeType", t)} className="accent-indigo" />
                  {t === "flat" ? "Fixed amount" : "Percentage of order"}
                </label>
              ))}
            </div>
            <Num
              label={rules.codFeeType === "flat" ? "COD fee per order" : "COD fee (% of order)"}
              hint="Put 0 for no COD fee."
              suffix={rules.codFeeType === "flat" ? "₹" : "%"}
              max={rules.codFeeType === "percent" ? 100 : undefined}
              value={rules.codFee}
              onChange={(n) => set("codFee", n)}
            />
            {rules.codFeeType === "percent" && (
              <Num label="Minimum COD fee" hint="A percentage fee is never less than this. 0 = no minimum." value={rules.codFeeMin} onChange={(n) => set("codFeeMin", n)} />
            )}
            <Num label="No COD fee from" hint="COD orders of this value and above pay no COD fee. 0 = never waived." value={rules.codFeeFreeAbove} onChange={(n) => set("codFeeFreeAbove", n)} />
            <p className="text-[11px] text-stone">A product with its own “COD charge” uses that instead of this fee.</p>
          </div>
        </SectionCard>

        <SectionCard title="When COD is allowed">
          <div className="space-y-4">
            <Num label="COD from order value" hint="Smaller orders must pay online. 0 = no minimum." value={rules.codMinOrder} onChange={(n) => set("codMinOrder", n)} />
            <Num label="COD up to order value" hint="Bigger orders must pay online. 0 = no limit." value={rules.codMaxOrder} onChange={(n) => set("codMaxOrder", n)} />
            <label className="block">
              <span className="block text-xs font-semibold text-ink mb-1">No COD for these PIN codes</span>
              <textarea
                rows={3}
                className={inputCls}
                placeholder="e.g. 834001, 8340, 79"
                value={pinText}
                onChange={(e) => setPinText(e.target.value)}
              />
              <span className="block text-[11px] text-stone mt-1">Full PIN codes, or the first digits to cover an area (79 = every PIN starting 79). Separate with commas.</span>
            </label>
          </div>
        </SectionCard>

        <SectionCard title="No COD in these states">
          <p className="text-[11px] text-stone mb-3">Tick a state to make its customers pay online (useful where many COD parcels come back).</p>
          <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 max-h-72 overflow-y-auto pr-1">
            {INDIAN_STATES.map((s) => {
              const on = rules.codBlockedStates.includes(s);
              return (
                <label key={s} className="flex items-center gap-2 text-xs text-ink">
                  <input
                    type="checkbox"
                    checked={on}
                    className="accent-madder"
                    onChange={() => set("codBlockedStates", on ? rules.codBlockedStates.filter((x) => x !== s) : [...rules.codBlockedStates, s])}
                  />
                  {s}
                </label>
              );
            })}
          </div>
        </SectionCard>

        <SectionCard title="Check: what the customer pays" className="lg:col-span-2">
          <div className="flex flex-wrap items-end gap-4 mb-4">
            <div className="w-48">
              <Num label="Order value (products)" value={sample} onChange={setSample} />
            </div>
            {[999, 1199, 1499, 2000, 3000].map((v) => (
              <button key={v} type="button" onClick={() => setSample(v)} className={`px-3 py-1.5 rounded-full text-xs border ${sample === v ? "bg-indigo text-white border-indigo" : "border-stone/30 text-ink-soft hover:bg-paper"}`}>
                {rs(v)}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
            <div className="border border-stone/20 rounded-sm p-4">
              <p className="text-[10px] uppercase tracking-wider text-stone font-semibold mb-2">Pay online</p>
              <p className="flex justify-between"><span>Products</span><span>{rs(sample)}</span></p>
              <p className="flex justify-between"><span>Shipping</span><span>{preview.ship ? rs(preview.ship) : "Free"}</span></p>
              <p className="flex justify-between font-bold border-t border-stone/20 mt-2 pt-2"><span>Customer pays</span><span>{rs(preview.prepaid)}</span></p>
            </div>
            <div className="border border-stone/20 rounded-sm p-4">
              <p className="text-[10px] uppercase tracking-wider text-stone font-semibold mb-2">Cash on Delivery</p>
              {preview.codBlocked ? (
                <p className="text-rose-700 text-xs">{preview.codBlocked}</p>
              ) : (
                <>
                  <p className="flex justify-between"><span>Products</span><span>{rs(sample)}</span></p>
                  <p className="flex justify-between"><span>Shipping</span><span>{preview.ship ? rs(preview.ship) : "Free"}</span></p>
                  <p className="flex justify-between"><span>COD fee</span><span>{preview.cod ? rs(preview.cod) : "None"}</span></p>
                  <p className="flex justify-between font-bold border-t border-stone/20 mt-2 pt-2"><span>Customer pays</span><span>{rs(preview.codTotal)}</span></p>
                </>
              )}
            </div>
          </div>
          <p className="text-[11px] text-stone mt-3">
            COD fee in words, as the shipping policy shows it: <strong>{describeCodFee(rules)}</strong>. State and PIN blocks apply once the customer enters their address.
          </p>
        </SectionCard>
      </div>
    </PageShell>
  );
}
