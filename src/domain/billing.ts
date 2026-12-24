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
