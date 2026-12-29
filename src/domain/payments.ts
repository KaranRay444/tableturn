import QRCode from 'qrcode';
import type { Restaurant } from './types';

/**
 * Payment settings + UPI QR (Karan, 29 Dec 2026): after the bill is ready
 * the customer sees payment methods; UPI shows a QR encoding the exact
 * bill amount to the restaurant's own UPI ID. The restaurant admin edits
 * the UPI ID and method toggles from their own login. No UPI ID (or UPI
 * toggled off) means NO QR is ever generated — counter methods only.
 */

/** VPA shape: handle@bank. Deliberately strict-ish, no spaces. */
export const UPI_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{1,63}@[A-Za-z][A-Za-z0-9.-]{1,63}$/;

export function isValidUpiId(value: string): boolean {
  return UPI_ID_PATTERN.test(value.trim());
}

/**
 * UPI reference number (UTR / RRN): exactly 12 digits, shown in the
 * customer's UPI app after paying. Optional for the guest to enter, but
 * when entered it must be this shape; staff match it in their own app.
 */
export const UTR_PATTERN = /^\d{12}$/;

export function normalizeUtr(value: string): string {
  return value.replace(/[\s-]/g, '');
}

export function isValidUtr(value: string): boolean {
  return UTR_PATTERN.test(normalizeUtr(value));
}

export interface PaymentSettings {
  upiId: string | null;
  acceptUpi: boolean;
  acceptCash: boolean;
  acceptCard: boolean;
}

export function paymentSettingsOf(restaurant: Restaurant): PaymentSettings {
  return {
    upiId: restaurant.upiId,
    acceptUpi: restaurant.acceptUpi,
    acceptCash: restaurant.acceptCash,
    acceptCard: restaurant.acceptCard,
  };
}

/** UPI is actually offerable only when toggled on AND an ID is configured. */
export function upiAvailable(settings: PaymentSettings): boolean {
  return settings.acceptUpi && Boolean(settings.upiId && isValidUpiId(settings.upiId));
}

/**
 * Standard UPI deep-link URI (NPCI spec): pa=payee VPA, pn=payee name,
 * am=amount in rupees with 2 decimals, cu=INR, tn=note.
 */
export function buildUpiUri(opts: {
  upiId: string;
  payeeName: string;
  amountPaise: number;
  note?: string;
}): string {
  const amount = (opts.amountPaise / 100).toFixed(2);
  const params = new URLSearchParams({
    pa: opts.upiId.trim(),
    pn: opts.payeeName,
    am: amount,
    cu: 'INR',
  });
  if (opts.note) params.set('tn', opts.note.slice(0, 80));
  return `upi://pay?${params.toString()}`;
}

export interface GuestPaymentView {
  /** Methods the customer may use right now, in display order. */
  methods: Array<'upi' | 'cash' | 'card'>;
  /** Present only when UPI is offerable and a bill amount is known. */
  upi: { uri: string; qrSvg: string; amountPaise: number } | null;
}

/**
 * What the guest bill screen may show. QR is generated server-side from
 * the configured UPI ID + exact bill total; without a configured ID the
 * upi block is null and 'upi' is absent from methods (no fake QR).
 */
export async function guestPaymentView(
  restaurant: Restaurant,
  billTotalPaise: number | null,
  tableLabel: string,
): Promise<GuestPaymentView> {
  const settings = paymentSettingsOf(restaurant);
  const methods: GuestPaymentView['methods'] = [];
  if (upiAvailable(settings)) methods.push('upi');
  if (settings.acceptCash) methods.push('cash');
  if (settings.acceptCard) methods.push('card');

  let upi: GuestPaymentView['upi'] = null;
  if (upiAvailable(settings) && billTotalPaise !== null && billTotalPaise > 0) {
    const uri = buildUpiUri({
      upiId: settings.upiId!,
      payeeName: restaurant.name,
      amountPaise: billTotalPaise,
      note: `Table ${tableLabel} bill`,
    });
    const qrSvg = await QRCode.toString(uri, { type: 'svg', margin: 1, width: 280 });
    upi = { uri, qrSvg, amountPaise: billTotalPaise };
  }
  return { methods, upi };
}
