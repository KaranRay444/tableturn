import { Router, raw } from 'express';
import type { Config } from '../config';
import { asyncHandler, unauthorized } from '../errors';
import { parseWebhookEvent, verifyWebhookSignature } from '../payments/razorpay';
import type { Realtime } from '../realtime/socket';
import type { Store } from '../store/store';

/**
 * Razorpay webhook. Mounted with a raw body parser because the signature is
 * computed over the exact bytes Razorpay sent — re-serialised JSON would not
 * verify.
 */
export function webhookRouter(store: Store, config: Config, realtime: Realtime): Router {
  const router = Router();

  router.post(
    '/razorpay',
    raw({ type: '*/*' }),
    asyncHandler(async (req, res) => {
      const rawBody = req.body as Buffer;
      const secret = config.razorpay.webhookSecret;
      if (!secret) {
        return res
          .status(503)
          .json({ error: { code: 'PAYMENTS_NOT_CONFIGURED', message: 'Webhook secret not set' } });
      }
      const signature = req.header('x-razorpay-signature');
      if (!verifyWebhookSignature(rawBody, signature, secret)) {
        throw unauthorized('Invalid webhook signature');
      }

      let payload: unknown;
      try {
        payload = JSON.parse(rawBody.toString('utf8'));
      } catch {
        return res.status(400).json({
          error: { code: 'BAD_REQUEST', message: 'Webhook body is not valid JSON' },
        });
      }

      const event = parseWebhookEvent(payload, req.header('x-razorpay-event-id'));
      if (!event) return res.json({ received: true, ignored: true });

      // At-least-once delivery: first writer wins, duplicates stop here.
      const firstDelivery = await store.recordWebhookEvent(event.eventId, event.eventType);
      if (!firstDelivery) return res.json({ received: true, duplicate: true });

      const bill = await store.getBillByRazorpayOrderId(event.razorpayOrderId!);
      if (!bill) return res.json({ received: true, ignored: true, reason: 'unknown order' });

      const result = await store.markBillPaid(bill.id, 'online', event.razorpayPaymentId);
      if (!result.alreadyPaid) {
        realtime.emitToRestaurant(bill.restaurantId, 'bill:paid', result.bill);
        const session = await store.getSession(bill.sessionId);
        if (session) realtime.emitToTable(session.tableId, 'bill:paid', result.bill);
      }
      return res.json({ received: true, alreadyPaid: result.alreadyPaid });
    }),
  );

  return router;
}
