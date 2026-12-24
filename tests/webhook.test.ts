import { createHmac } from 'crypto';
import { describe, expect, it } from 'vitest';
import { parseWebhookEvent, verifyWebhookSignature } from '../src/payments/razorpay';

const SECRET = 'whsec_test';

function sign(body: string): string {
  return createHmac('sha256', SECRET).update(body).digest('hex');
}

describe('webhook signature verification', () => {
  it('accepts a correctly signed body', () => {
    const body = JSON.stringify({ event: 'payment.captured' });
    expect(verifyWebhookSignature(Buffer.from(body), sign(body), SECRET)).toBe(true);
  });

  it('rejects a tampered body', () => {
    const body = JSON.stringify({ event: 'payment.captured', amount: 100 });
    const tampered = JSON.stringify({ event: 'payment.captured', amount: 1 });
    expect(verifyWebhookSignature(Buffer.from(tampered), sign(body), SECRET)).toBe(false);
  });

  it('rejects missing or wrong-secret signatures', () => {
    const body = '{}';
    expect(verifyWebhookSignature(Buffer.from(body), undefined, SECRET)).toBe(false);
    expect(verifyWebhookSignature(Buffer.from(body), sign(body), 'other-secret')).toBe(false);
  });
});

describe('webhook event parsing', () => {
  it('extracts order and payment ids from payment.captured', () => {
    const event = parseWebhookEvent(
      {
        event: 'payment.captured',
        payload: { payment: { entity: { id: 'pay_123', order_id: 'order_456' } } },
      },
      'evt_789',
    );
    expect(event).toEqual({
      eventId: 'evt_789',
      eventType: 'payment.captured',
      razorpayOrderId: 'order_456',
      razorpayPaymentId: 'pay_123',
    });
  });

  it('falls back to a payment-derived event id without the header', () => {
    const event = parseWebhookEvent(
      {
        event: 'order.paid',
        payload: {
          order: { entity: { id: 'order_456' } },
          payment: { entity: { id: 'pay_123', order_id: 'order_456' } },
        },
      },
      undefined,
    );
    expect(event?.eventId).toBe('order.paid:pay_123');
  });

  it('ignores events we do not act on', () => {
    expect(parseWebhookEvent({ event: 'payment.failed', payload: {} }, 'evt_1')).toBeNull();
    expect(parseWebhookEvent(null, 'evt_1')).toBeNull();
    expect(parseWebhookEvent({ event: 'payment.captured', payload: {} }, 'evt_1')).toBeNull();
  });
});
