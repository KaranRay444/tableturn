/**
 * All money is integer paise end to end. Floats never touch a bill.
 *
 * GST is split into CGST + SGST halves. Each half is rounded half-up to the
 * nearest paisa independently, which is how Indian GST invoices present it;
 * the total is subtotal + cgst + sgst, so the printed numbers always add up.
 */

export interface BillLine {
  pricePaise: number;
  quantity: number;
}

export interface BillTotals {
  subtotalPaise: number;
  cgstPaise: number;
  sgstPaise: number;
  totalPaise: number;
}

/** Round half up for non-negative integers: floor((n + d/2) / d). */
function divRoundHalfUp(numerator: number, denominator: number): number {
  return Math.floor((numerator + denominator / 2) / denominator);
}

export function computeBill(lines: BillLine[], gstRateBps: number): BillTotals {
  const subtotalPaise = lines.reduce((sum, l) => sum + l.pricePaise * l.quantity, 0);
  // Each half of the GST rate: gstRateBps / 2 basis points of the subtotal.
  const halfTaxPaise = divRoundHalfUp(subtotalPaise * gstRateBps, 2 * 10_000);
  const cgstPaise = halfTaxPaise;
  const sgstPaise = halfTaxPaise;
  return {
    subtotalPaise,
    cgstPaise,
    sgstPaise,
    totalPaise: subtotalPaise + cgstPaise + sgstPaise,
  };
}

export function formatRupees(paise: number): string {
  return `₹${(paise / 100).toFixed(2)}`;
}

export interface BillAdjustments {
  discountPaise?: number;
  serviceChargePaise?: number;
  packagingPaise?: number;
  roundOffEnabled?: boolean;
  /** NC bill: payable 0, lines phir bhi dikhti hain. */
  isNc?: boolean;
}

export interface AdjustedBillTotals extends BillTotals {
  discountPaise: number;
  serviceChargePaise: number;
  packagingPaise: number;
  roundOffPaise: number;
}

/**
 * P0 bill math (29 Dec 2026): discount GST se PEHLE kat-ta hai (taxable
 * amount kam hota hai), service charge par GST nahi (CCPA — voluntary),
 * packaging alag line, round-off sabse aakhir me nearest rupee.
 * total = (subtotal - discount) + CGST + SGST + service + packaging + roundOff.
 * NC bill ka total 0 hota hai lekin subtotal/GST lines record me rehti hain.
 */
export function computeAdjustedBill(
  subtotalPaise: number,
  gstRateBps: number,
  adj: BillAdjustments = {},
): AdjustedBillTotals {
  const discountPaise = Math.max(0, Math.min(adj.discountPaise ?? 0, subtotalPaise));
  const taxable = subtotalPaise - discountPaise;
  const halfTaxPaise = divRoundHalfUp(taxable * gstRateBps, 2 * 10_000);
  const serviceChargePaise = Math.max(0, adj.serviceChargePaise ?? 0);
  const packagingPaise = Math.max(0, adj.packagingPaise ?? 0);
  let totalPaise = taxable + halfTaxPaise * 2 + serviceChargePaise + packagingPaise;
  let roundOffPaise = 0;
  if (adj.roundOffEnabled && totalPaise > 0) {
    const rounded = Math.round(totalPaise / 100) * 100;
    roundOffPaise = rounded - totalPaise;
    totalPaise = rounded;
  }
  if (adj.isNc) totalPaise = 0;
  return {
    subtotalPaise,
    cgstPaise: halfTaxPaise,
    sgstPaise: halfTaxPaise,
    totalPaise,
    discountPaise,
    serviceChargePaise,
    packagingPaise,
    roundOffPaise,
  };
}

/** Discount amount: percent ya flat, jo diya ho. Subtotal se zyada kabhi nahi. */
export function discountAmountPaise(
  subtotalPaise: number,
  input: { percent?: number | null; flatPaise?: number | null },
): number {
  let amount = 0;
  if (input.flatPaise != null) amount = input.flatPaise;
  else if (input.percent != null) amount = Math.round((subtotalPaise * input.percent) / 100);
  return Math.max(0, Math.min(amount, subtotalPaise));
}

/** Equal split: har hissa barabar, bache hue paise pehle hisso me ek-ek. */
export function equalSplitAmounts(totalPaise: number, parts: number): number[] {
  const base = Math.floor(totalPaise / parts);
  const rest = totalPaise - base * parts;
  return Array.from({ length: parts }, (_, i) => base + (i < rest ? 1 : 0));
}
