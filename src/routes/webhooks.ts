import { createHash, timingSafeEqual } from 'crypto';
import { Router, json, raw } from 'express';
import { z } from 'zod';
import type { Config } from '../config';
import { parseCreditSms, redactSmsBody } from '../domain/smsParser';
import { asyncHandler, unauthorized } from '../errors';
import { ipAndParam, rateLimit } from '../middleware/rateLimit';
import { parseWebhookEvent, verifyWebhookSignature } from '../payments/razorpay';
import type { Realtime } from '../realtime/socket';
import type { Store } from '../store/store';

/** Constant-time secret comparison (hash first so lengths never leak). */
function secretMatches(provided: string | undefined, expected: string | null): boolean {
  if (!provided || !expected) return false;
  const a = createHash('sha256').update(provided).digest();
  const b = createHash('sha256').update(expected).digest();
  return timingSafeEqual(a, b);
}

const smsSchema = z.object({
  sender: z.string().max(64).optional().default(''),
  body: z.string().min(1).max(1000),
  receivedAt: z.string().max(64).optional(),
  token: z.string().max(200).optional(),
});

/** A claim and its credit SMS should be minutes apart, not hours. */
const MATCH_WINDOW_MS = 2 * 60 * 60 * 1000;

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

  /**
   * FREE SMS auto-verification (Karan, 29 Dec 2026): the restaurant's
   * Android phone forwards bank credit SMS here (generic SMS-forwarder
   * app, per-restaurant secret token). A UNIQUE pending-claim match on
   * exact amount (+UTR when both present) auto-confirms the bill;
   * anything ambiguous is stored as evidence for one-tap staff confirm.
   * Manual UTR verification always remains as fallback.
   */
  router.post(
    '/payment-sms/:restaurantId',
    rateLimit({ windowMs: 5 * 60_000, max: 30, keyFn: ipAndParam('restaurantId') }),
    json({ limit: '16kb' }),
    asyncHandler(async (req, res) => {
      const restaurant = await store.getRestaurant(req.params.restaurantId);
      const body = smsSchema.parse(req.body ?? {});
      const provided =
        req.header('x-tableturn-token') ||
        req.header('x-webhook-token') ||
        (req.header('authorization')?.startsWith('Bearer ')
          ? req.header('authorization')!.slice(7)
          : undefined) ||
        body.token;
      // Same 401 for unknown restaurant and wrong token: no probing.
      if (!restaurant || !secretMatches(provided, restaurant.smsWebhookToken)) {
        throw unauthorized('Invalid webhook token');
      }

      const receivedAt = body.receivedAt ? new Date(body.receivedAt) : new Date();
      const smsTime = Number.isNaN(receivedAt.getTime()) ? new Date() : receivedAt;
      const parsed = parseCreditSms(body.sender, body.body);
      if (!parsed) {
        // Debit/OTP/promo/balance SMS: acknowledged, nothing stored.
        await store.updateRestaurant(restaurant.id, {
          lastSmsAt: smsTime,
          lastSmsStatus: 'ignored (credit SMS nahi tha)',
        });
        return res.json({ received: true, ignored: true });
      }

      const bodyHash = createHash('sha256')
        .update(`${body.sender}\n${body.body.trim()}`)
        .digest('hex');
      const { evidence, duplicate } = await store.recordPaymentSms({
        restaurantId: restaurant.id,
        sender: body.sender,
        amountPaise: parsed.amountPaise,
        utr: parsed.utr,
        bank: parsed.bank,
        bodyHash,
        redactedBody: redactSmsBody(body.body),
        receivedAt: smsTime,
      });
      if (duplicate) {
        return res.json({ received: true, duplicate: true, status: evidence.status });
      }

      const note = async (status: string) => {
        await store.updateRestaurant(restaurant.id, { lastSmsAt: smsTime, lastSmsStatus: status });
      };

      // This UTR already settled a bill: a re-forward, never a second confirm.
      const unpaid = await store.listUnpaidBills(restaurant.id);
      const claims = unpaid.filter((u) => u.bill.paymentClaimStatus === 'pending');
      const candidates = claims.filter((c) => {
        if (c.bill.totalPaise !== parsed.amountPaise) return false;
        if (c.bill.claimedAt && Math.abs(smsTime.getTime() - c.bill.claimedAt.getTime()) > MATCH_WINDOW_MS) {
          return false;
        }
        // UTR present on both sides must agree.
        if (parsed.utr && c.bill.paymentUtr && parsed.utr !== c.bill.paymentUtr) return false;
        return true;
      });
      const utrExact = parsed.utr
        ? candidates.filter((c) => c.bill.paymentUtr === parsed.utr)
        : [];
      const winner =
        utrExact.length === 1 ? utrExact[0] : candidates.length === 1 ? candidates[0] : null;

      if (!winner) {
        await note(
          candidates.length > 1
            ? 'evidence (ek se zyada bill same amount — staff confirm karega)'
            : 'evidence (koi pending claim match nahi hua — staff confirm karega)',
        );
        realtime.emitToRestaurant(restaurant.id, 'payment:sms-evidence', {
          evidenceId: evidence.id,
          amountPaise: parsed.amountPaise,
          utr: parsed.utr,
          bank: parsed.bank,
          candidateCount: candidates.length,
        });
        return res.json({
          received: true,
          status: 'evidence',
          candidateCount: candidates.length,
        });
      }

      try {
        const result = await store.markBillPaid(winner.bill.id, 'upi', null, {
          utr: parsed.utr ?? winner.bill.paymentUtr,
          verifiedByStaffId: 'sms-auto',
        });
        await store.updatePaymentSmsEvidence(evidence.id, {
          status: 'auto_matched',
          matchedBillId: winner.bill.id,
        });
        await note(`auto-confirm ho gaya — Table ${winner.tableLabel}`);
        if (!result.alreadyPaid) {
          realtime.emitToRestaurant(restaurant.id, 'bill:paid', result.bill);
          const session = await store.getSession(winner.bill.sessionId);
          if (session) realtime.emitToTable(session.tableId, 'bill:paid', result.bill);
          realtime.emitToRestaurant(restaurant.id, 'payment:auto-confirmed', {
            billId: winner.bill.id,
            tableLabel: winner.tableLabel,
            amountPaise: parsed.amountPaise,
            utr: parsed.utr,
          });
        }
        return res.json({
          received: true,
          status: 'auto_matched',
          tableLabel: winner.tableLabel,
          alreadyPaid: result.alreadyPaid,
        });
      } catch (err) {
        const code = (err as { code?: string }).code;
        if (code === 'DUPLICATE_UTR') {
          await store.updatePaymentSmsEvidence(evidence.id, {
            status: 'duplicate',
            matchedBillId: null,
          });
          await note('duplicate UTR — pehle hi confirm ho chuka hai');
          return res.json({ received: true, status: 'duplicate' });
        }
        throw err;
      }
    }),
  );

  return router;
}
