import { sellingPrice } from "@/lib/price-rules";
import type { Product, StoreSettings } from "@/lib/db/types";
import { codBlockReason, codFeeFor, shippingRulesFrom } from "@/lib/shipping/rules";

export interface ShippingCalculationResult {
  isAllowed: boolean;
  error?: string;
  baseShippingCost: number;
  codFee: number;
  totalShippingCost: number;
  isFreeShipping: boolean;
  freeShippingReason?: string;
}

export function calculateShippingAndCodFee(params: {
  items: { productId: string; quantity: number; price: number }[];
  productsMap: Map<string, Product>;
  paymentMethod: string;
  storeSettings?: StoreSettings;
  /** Where it is going, for the COD state / PIN rules. Optional: without it those rules are skipped. */
  destination?: { state?: string; postalCode?: string };
}): ShippingCalculationResult {
  const { items, productsMap, paymentMethod, storeSettings, destination } = params;

  // Admin → Settings → Shipping & COD (lib/shipping/rules.ts).
  const rules = shippingRulesFrom(storeSettings as unknown as Record<string, unknown>);
  const defaultShippingFee = rules.shippingFee;
  const freeMinOrder = rules.freeShippingMinOrder;

  let subtotal = 0;
  let hasCodBlockedProduct = false;
  let blockedProductName = "";
  let allItemsHaveFreeShipping = items.length > 0;
  let customCodShippingTotal = 0;
  let hasCustomCodCharge = false;

  for (const item of items) {
    const product = productsMap.get(item.productId);
    // One definition of "what does this cost" (lib/price-rules.ts). Reading salePrice directly here
    // used to disagree with it for the imported products whose sale price is above the regular one.
    const itemPrice = product ? sellingPrice(product) || item.price : item.price;
    subtotal += itemPrice * item.quantity;

    if (product) {
      // Check COD restriction
      if (product.codAllowed === false) {
        hasCodBlockedProduct = true;
        blockedProductName = product.name;
      }

      // Check Free Shipping restriction
      if (!product.freeShipping) {
        allItemsHaveFreeShipping = false;
      }

      // Custom Product COD Shipping Charge
      if (product.codShippingCharge !== undefined && product.codShippingCharge !== null && product.codShippingCharge > 0) {
        hasCustomCodCharge = true;
        customCodShippingTotal += Number(product.codShippingCharge) * item.quantity;
      }
    } else {
      allItemsHaveFreeShipping = false;
    }
  }

  // 1. Validate COD Eligibility
  const isCod = paymentMethod.toLowerCase() === "cod";
  if (isCod && hasCodBlockedProduct) {
    return {
      isAllowed: false,
      error: `Cash on Delivery (COD) is disabled for product: ${blockedProductName}. Please select an online payment method.`,
      baseShippingCost: 0,
      codFee: 0,
      totalShippingCost: 0,
      isFreeShipping: false
    };
  }

  // The store-wide COD rules: switched off, order value limits, blocked states and PIN codes.
  if (isCod) {
    const blocked = codBlockReason(rules, { subtotal, state: destination?.state, postalCode: destination?.postalCode });
    if (blocked) {
      return { isAllowed: false, error: blocked, baseShippingCost: 0, codFee: 0, totalShippingCost: 0, isFreeShipping: false };
    }
  }

  // 2. Compute Base Shipping Fee
  let baseShippingCost = defaultShippingFee;
  let isFreeShipping = false;
  let freeShippingReason = "";

  if (allItemsHaveFreeShipping) {
    baseShippingCost = 0;
    isFreeShipping = true;
    freeShippingReason = "All items in cart qualify for Free Shipping";
  } else if (freeMinOrder === 0) {
    baseShippingCost = 0;
    isFreeShipping = true;
    freeShippingReason = "Free shipping on every order";
  } else if (subtotal >= freeMinOrder) {
    baseShippingCost = 0;
    isFreeShipping = true;
    freeShippingReason = `Order subtotal (₹${subtotal.toLocaleString("en-IN")}) exceeds free shipping threshold (₹${freeMinOrder.toLocaleString("en-IN")})`;
  }

  // 3. Compute COD Fee / Custom Product COD Charge
  let codFee = 0;
  if (isCod) {
    if (hasCustomCodCharge) {
      codFee = customCodShippingTotal;
    } else {
      codFee = codFeeFor(rules, subtotal);
    }
  }

  const totalShippingCost = baseShippingCost + codFee;

  return {
    isAllowed: true,
    baseShippingCost,
    codFee,
    totalShippingCost,
    isFreeShipping,
    freeShippingReason
  };
}
