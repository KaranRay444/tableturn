import { createHmac, timingSafeEqual } from 'crypto';
import type { Config } from '../config';
import { paymentsConfigured } from '../config';
import { ApiError } from '../errors';

/**
 * Razorpay integration, test mode.
 *
 * The one rule that matters: a bill is marked paid only from a signature-
 * verified webhook (or cash recorded by the cashier) — never from anything
 * the browser claims after checkout. Webhook delivery is at-least-once, so
 * handling is idempotent at two levels: the event id is recorded once, and
 * markBillPaid itself is a no-op on an already-paid bill.
 */

export interface RazorpayOrder {
  id: string;
  amount: number;
  currency: string;
  status: string;
}

export async function createRazorpayOrder(
  config: Config,
  amountPaise: number,
  receipt: string,
): Promise<RazorpayOrder> {
  if (!paymentsConfigured(config)) {
    throw new ApiError(
      503,
      'PAYMENTS_NOT_CONFIGURED',
      'Online payments are not configured on this server',
    );
  }
  const auth = Buffer.from(`${config.razorpay.keyId}:${config.razorpay.keySecret}`).toString(
    'base64',
  );
  const response = await fetch('https://api.razorpay.com/v1/orders', {
    method: 'POST',
    headers: {
      Authorization: `Basic ${auth}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ amount: amountPaise, currency: 'INR', receipt }),
  });
  if (!response.ok) {
    throw new ApiError(502, 'PAYMENT_PROVIDER_ERROR', 'Could not create payment order');
  }
  return (await response.json()) as RazorpayOrder;
}

/** Verify the X-Razorpay-Signature header against the raw request body. */
export function verifyWebhookSignature(
  rawBody: Buffer,
  signature: string | undefined,
  webhookSecret: string,
): boolean {
  if (!signature) return false;
  const expected = createHmac('sha256', webhookSecret).update(rawBody).digest('hex');
  const a = Buffer.from(expected);
  const b = Buffer.from(signature);
  return a.length === b.length && timingSafeEqual(a, b);
}

export interface WebhookPayment {
  eventId: string;
  eventType: string;
  razorpayOrderId: string | null;
  razorpayPaymentId: string | null;
}

/**
 * Extract what we need from a Razorpay webhook payload. Returns null for
 * events we do not act on. Razorpay sends the event id in the
 * `x-razorpay-event-id` header; the payload itself carries the event name.
 */
export function parseWebhookEvent(
  payload: unknown,
  eventIdHeader: string | undefined,
): WebhookPayment | null {
  if (typeof payload !== 'object' || payload === null) return null;
  const body = payload as Record<string, any>;
  const eventType = body.event as string | undefined;
  if (eventType !== 'payment.captured' && eventType !== 'order.paid') return null;

  const payment = body.payload?.payment?.entity ?? {};
  const order = body.payload?.order?.entity ?? {};
  const razorpayOrderId: string | null = payment.order_id ?? order.id ?? null;
  const razorpayPaymentId: string | null = payment.id ?? null;
  if (!razorpayOrderId) return null;

  return {
    // Fall back to payment id so duplicates still dedupe without the header.
    eventId: eventIdHeader ?? `${eventType}:${razorpayPaymentId ?? razorpayOrderId}`,
    eventType,
    razorpayOrderId,
    razorpayPaymentId,
  };
}
