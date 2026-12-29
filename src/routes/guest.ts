import { Router, type Request } from 'express';
import { z } from 'zod';
import { paymentsConfigured, type Config } from '../config';
import {
  decideGuestAccess,
  deviceCanView,
  hashDeviceToken,
  publicOrder,
  publicPendingRequest,
  publicSessionForGuest,
} from '../domain/sessionAccess';
import { ApiError, asyncHandler, badRequest, conflict, notFound } from '../errors';
import { createRazorpayOrder } from '../payments/razorpay';
import { guestPaymentView, isValidUtr, normalizeUtr, paymentSettingsOf, upiAvailable } from '../domain/payments';
import type { Realtime } from '../realtime/socket';
import { ipAndParam, rateLimit } from '../middleware/rateLimit';
import { printingSettingsOf } from '../domain/printing';
import { resolveOrderItems } from '../domain/orderItems';
import type { Store } from '../store/store';

const placeOrderSchema = z.object({
  items: z
    .array(
      z.object({
        menuItemId: z.string().min(1),
        quantity: z.number().int().min(1).max(50),
        note: z.string().max(200).optional(),
        variantId: z.string().max(80).nullable().optional(),
        addonIds: z.array(z.string().max(80)).max(20).optional(),
      }),
    )
    .min(1)
    .max(50),
  /** Stable per-phone token (localStorage) that binds to the table session. */
  deviceToken: z.string().min(8).max(128).optional(),
  /** Table PIN, only needed once in PIN mode to bind this device. */
  pin: z.string().regex(/^\d{4}$/).optional(),
  /** Idempotency key so a double-tap/retry never double-orders. */
  clientOrderId: z.string().min(8).max(128).optional(),
});

/** Device token from header (GET/payment) or body (order). */
function deviceTokenOf(req: Request): string | undefined {
  const header = req.get('x-device-token');
  if (header && header.length >= 8 && header.length <= 128) return header;
  const body = (req.body ?? {}) as { deviceToken?: unknown };
  return typeof body.deviceToken === 'string' ? body.deviceToken : undefined;
}

const REFUSALS: Record<string, { status: number; message: string }> = {
  SESSION_BILLED: {
    status: 409,
    message: 'This table has a bill pending payment. Please ask the cashier.',
  },
  TABLE_OCCUPIED: {
    status: 403,
    message:
      'Table occupied hai — dusre phone se order chal raha hai. Agar ye aapki hi table hai to staff se confirm karo, wo "Allow new device" kar denge.',
  },
  PIN_REQUIRED: {
    status: 403,
    message: 'Table PIN daalo — staff ne jo 4-digit PIN diya hai wahi.',
  },
  PIN_INVALID: { status: 403, message: 'Galat PIN hai. Staff se sahi PIN confirm karo.' },
  TABLE_NOT_OPEN: {
    status: 409,
    message: 'Table abhi staff ne open nahi ki hai. Staff ko bolo table open karke PIN de dein.',
  },
  PENDING_EXISTS: {
    status: 409,
    message:
      'Is table ke liye ek order pehle se staff confirmation ka wait kar raha hai — thodi der me phir try karo ya staff ko bulao.',
  },
  REJECT_COOLDOWN: {
    status: 429,
    message:
      'Staff ne abhi is table ke liye order confirm nahi kiya — kuchh der ruk kar ya staff se baat karke phir try karo.',
  },
};

/**
 * Guest routes are authorised by the table QR token plus the session
 * algorithm: pehla device primary, wahi device repeat order bina rukawat.
 * Dusra device (confirm mode, default) block nahi hota — order pending
 * request ban kar staff ke paas jaata hai, customer waiting screen par
 * rehta hai. Strict mode me purana block, open me seedha join, sahi
 * Table PIN hamesha seedha join.
 */
export function guestRouter(store: Store, config: Config, realtime: Realtime): Router {
  const router = Router();

  async function resolveTable(qrToken: string) {
    const table = await store.getTableByQrToken(qrToken);
    if (!table) throw notFound('Table');
    return table;
  }

  // Menu + current session for the scanned table.
  router.get(
    '/:qrToken',
    rateLimit({ windowMs: 60_000, max: 120, keyFn: ipAndParam('qrToken') }),
    asyncHandler(async (req, res) => {
      const table = await resolveTable(req.params.qrToken);
      const [restaurant, menu, session] = await Promise.all([
        store.getRestaurant(table.restaurantId),
        store.listMenu(table.restaurantId),
        store.getOpenSession(table.id),
      ]);
      const deviceToken = deviceTokenOf(req);
      const deviceTokenHash = deviceToken ? hashDeviceToken(deviceToken) : null;
      if (restaurant && !restaurant.isActive) {
        throw new ApiError(
          403,
          'RESTAURANT_DISABLED',
          'Ye restaurant abhi TableTurn par active nahi hai. Staff se baat karo.',
        );
      }
      if (table.isActive === false) {
        throw new ApiError(403, 'TABLE_INACTIVE',
          'Ye table abhi band hai — staff se bolo dusri table par bitha dein.');
      }
      const pinModeEnabled = restaurant?.pinModeEnabled ?? false;
      const sessionConfirmMode = restaurant?.sessionConfirmMode ?? 'confirm';
      const decision = decideGuestAccess({
        session, pinModeEnabled, sessionConfirmMode, deviceTokenHash,
      });
      const activeRequests = await store.listPendingOrderRequests(table.restaurantId);
      const ownRequest = deviceTokenHash
        ? activeRequests.find(
            (r) => r.tableId === table.id && r.deviceTokenHash === deviceTokenHash,
          ) ?? null
        : null;
      const canView = deviceCanView(session, deviceTokenHash);
      const orders = session && canView ? await store.listOrdersBySession(session.id) : [];
      const bill = session && canView ? await store.getBillBySession(session.id) : null;
      const splits = bill ? await store.listBillSplits(bill.id) : [];
      const billPayments = bill ? await store.listBillPayments(bill.id) : [];
      const paidPaise = billPayments.reduce((sum, x) => sum + x.amountPaise, 0);
      const pendingSplit = splits.find((s) => s.status === 'pending') ?? null;
      // Receipt after payment: session closes on pay, so the paid bill is
      // exposed only to a device that was bound to that session — the next
      // customer scanning the same QR never sees the previous bill.
      let lastPaidBill = null;
      let lastPaidOrders: ReturnType<typeof publicOrder>[] = [];
      if (!session && deviceTokenHash) {
        const last = await store.getLastPaidBillForTable(table.id);
        if (last && last.session.deviceTokenHashes.includes(deviceTokenHash)) {
          lastPaidBill = last.bill;
          lastPaidOrders = last.orders
            .filter((o) => o.status !== 'cancelled')
            .map(publicOrder);
        }
      }
      // Payment methods + UPI QR for the bill screen (only for the bound
      // device that can see the bill; QR carries the exact bill total).
      const payment =
        restaurant && canView
          ? await guestPaymentView(
              restaurant,
              bill && bill.status === 'unpaid'
                ? (pendingSplit ? pendingSplit.amountPaise : bill.totalPaise)
                : null,
              table.label,
            )
          : null;
      const restaurantOpen = restaurant?.isOpen ?? true;
      res.json({
        payment,
        restaurant: restaurant
          ? {
              id: restaurant.id,
              name: restaurant.name,
              gstRateBps: restaurant.gstRateBps,
              isOpen: restaurantOpen,
              openingHoursNote: restaurant.openingHoursNote,
              // Branding (Settings, 29 Dec 2026): public info for the
              // guest header avatar + receipt footer/GSTIN line.
              logoUrl: restaurant.logoUrl,
              receiptFooter: restaurant.receiptFooter,
              gstin: restaurant.gstin,
              fssai: restaurant.fssai ?? null,
              // Service charge default OFF; malik enable kare to guest
              // khud choose kar sakta hai — auto kabhi nahi (CCPA).
              serviceChargeEnabled: restaurant.serviceChargeEnabled ?? false,
              // Order limits (malik setting) — stepper yahi se rukta hai.
              limits: (() => {
                const p = printingSettingsOf(restaurant);
                return {
                  maxQtyPerItem: p.maxQtyPerItem,
                  maxItemsPerOrder: p.maxItemsPerOrder,
                  maxQtyPerOrder: p.maxQtyPerOrder,
                  maxActiveOrdersPerTable: p.maxActiveOrdersPerTable,
                  minOrderAmountPaise: p.minOrderAmountPaise,
                };
              })(),
            }
          : null,
        // Open/closed (Batch A): closed shows a friendly message and
        // blocks new orders; bill/payment/receipt below still work.
        restaurantOpen,
        openingHoursNote: restaurant?.openingHoursNote ?? null,
        table: { id: table.id, label: table.label, capacity: table.capacity ?? null, section: table.section ?? null },
        // Sold-out item menu me grey dikhta hai (saaf pata chale), order nahi hota.
        menu,
        session: publicSessionForGuest(session),
        orders: orders.map(publicOrder),
        bill,
        splits,
        billPayments,
        remainingPaise: bill ? Math.max(0, bill.totalPaise - paidPaise) : null,
        lastPaidBill,
        lastPaidOrders,
        paymentsEnabled: paymentsConfigured(config),
        // Anti-mischief state for the guest UI.
        pinModeEnabled,
        sessionConfirmMode,
        // Table states: free / occupied / bill_pending.
        tableState: !session ? 'free' : session.status === 'billed' ? 'bill_pending' : 'occupied',
        // Device states: primary / pending / approved / none.
        deviceState: ownRequest
          ? ownRequest.status === 'approved' ? 'approved' : 'pending'
          : canView && session ? 'primary' : 'none',
        pendingRequest: publicPendingRequest(ownRequest),
        tableOccupied: Boolean(session && session.status !== 'closed'),
        deviceApproved: canView && Boolean(session),
        needsPin: decision === 'pin-required',
        tableNotOpen: decision === 'not-open',
        canOrder:
          restaurantOpen &&
          ['create', 'allow', 'claim', 'join-with-pin', 'pin-required', 'confirm'].includes(decision),
      });
    }),
  );

  router.post(
    '/:qrToken/orders',
    // Per-device spam cap: 10 orders/minute from one phone on one table.
    rateLimit({
      windowMs: 60_000,
      max: 10,
      keyFn: (req) => `${deviceTokenOf(req) || req.ip || 'unknown'}:${req.params.qrToken}`,
      message: 'Bahut jaldi-jaldi order ho raha hai. Ek minute ruko ya staff ko bulao.',
    }),
    // Per-table/IP cap as a second layer.
    rateLimit({
      windowMs: 5 * 60_000,
      max: 30,
      keyFn: ipAndParam('qrToken'),
      message: 'Too many orders from this table. Please wait a moment or ask the staff.',
    }),
    asyncHandler(async (req, res) => {
      const table = await resolveTable(req.params.qrToken);
      if (table.isActive === false) {
        throw new ApiError(403, 'TABLE_INACTIVE',
          'Ye table abhi band hai — staff se bolo dusri table par bitha dein.');
      }
      const restaurant = await store.getRestaurant(table.restaurantId);
      if (restaurant && !restaurant.isActive) {
        throw new ApiError(403, 'RESTAURANT_DISABLED', 'Ye restaurant abhi active nahi hai.');
      }
      // Closed (Batch A): no new orders at all. Bill request, payment
      // claim and receipt routes below deliberately stay open so an
      // existing session can settle up.
      if (restaurant && !restaurant.isOpen) {
        throw new ApiError(
          403,
          'RESTAURANT_CLOSED',
          restaurant.openingHoursNote
            ? `Restaurant abhi band hai. Timing: ${restaurant.openingHoursNote}`
            : 'Restaurant abhi band hai — thodi der me dobara try karo ya staff se puchho.',
        );
      }
      const body = placeOrderSchema.parse(req.body);

      // Prices/names/variants/add-ons menu se aate hain, client se kabhi nahi.
      const items = await resolveOrderItems(store, table.restaurantId, body.items);

      // Order limits (malik setting, 29 Dec 2026) — server hi final hai,
      // client stepper sirf madad hai. Price hamesha menu se (upar), client
      // price bhej hi nahi sakta.
      if (restaurant) {
        const limits = printingSettingsOf(restaurant);
        const merged = new Map<string, number>();
        for (const line of items) {
          merged.set(line.menuItemId, (merged.get(line.menuItemId) ?? 0) + line.quantity);
        }
        for (const line of items) {
          if ((merged.get(line.menuItemId) ?? 0) > limits.maxQtyPerItem) {
            throw new ApiError(400, 'MAX_QTY_PER_ITEM',
              `${line.name} ek order me zyada se zyada ${limits.maxQtyPerItem} hi ho sakta hai`);
          }
        }
        if (merged.size > limits.maxItemsPerOrder) {
          throw new ApiError(400, 'MAX_ITEMS_PER_ORDER',
            `Ek order me zyada se zyada ${limits.maxItemsPerOrder} alag item ho sakte hain — baaki dusre order me bhej do`);
        }
        const totalQty = items.reduce((s, i) => s + i.quantity, 0);
        if (totalQty > limits.maxQtyPerOrder) {
          throw new ApiError(400, 'MAX_QTY_PER_ORDER',
            `Ek order me kul zyada se zyada ${limits.maxQtyPerOrder} quantity ho sakti hai — baaki dusre order me bhej do`);
        }
        const subtotal = items.reduce((s, i) => s + i.pricePaise * i.quantity, 0);
        if (limits.minOrderAmountPaise && subtotal < limits.minOrderAmountPaise) {
          throw new ApiError(400, 'MIN_ORDER_AMOUNT',
            `Minimum order Rs. ${Math.ceil(limits.minOrderAmountPaise / 100)} ka hai — kuchh aur add karo`);
        }
        const session = await store.getOpenSession(table.id);
        if (session) {
          const active = (await store.listOrdersBySession(session.id)).filter(
            (o) => ['placed', 'accepted', 'preparing', 'ready'].includes(o.status),
          ).length;
          if (active >= limits.maxActiveOrdersPerTable) {
            throw new ApiError(409, 'MAX_ACTIVE_ORDERS',
              `Is table ke ${active} order kitchen me hain — ek serve ho jaye phir naya order do, ya waiter ko bula lo`);
          }
        }
      }

      let result;
      try {
        result = await store.placeGuestOrder(table, items, {
          deviceToken: body.deviceToken ?? deviceTokenOf(req),
          pin: body.pin,
          clientOrderId: body.clientOrderId,
        });
      } catch (err) {
        const code = (err as { code?: string }).code;
        const refusal = code ? REFUSALS[code] : undefined;
        if (code && refusal) {
          if (code === 'TABLE_OCCUPIED') {
            // Staff board lights up with the pending join request.
            const session = await store.getOpenSession(table.id);
            realtime.emitToRestaurant(table.restaurantId, 'device:join-request', {
              tableId: table.id,
              sessionId: session?.id ?? null,
            });
          }
          throw new ApiError(refusal.status, code, refusal.message);
        }
        throw err;
      }

      if (result.kind === 'pending') {
        // Dubara order: table block nahi — staff confirmation pending.
        if (!result.duplicate) {
          await store.addAuditLog({
            restaurantId: table.restaurantId,
            actorStaffId: null, actorEmail: null, actorRole: 'guest',
            action: 'order_request_created', entityType: 'pending_order_request',
            entityId: result.request.id,
            details: `Table ${table.label} se naya order confirmation maanga (${result.request.reason})`,
            reason: null,
          }).catch(() => undefined);
          realtime.emitToRestaurant(table.restaurantId, 'order-request:created', {
            tableId: table.id,
            tableLabel: table.label,
            request: publicPendingRequest(result.request),
          });
        }
        return res.status(202).json({
          status: 'pending_confirmation',
          session: publicSessionForGuest(result.session),
          request: publicPendingRequest(result.request),
          duplicate: result.duplicate,
          message: result.request.reason === 'bill_pending'
            ? 'Table ka bill pending hai — staff confirm karega aur purana bill clear hote hi tumhara order chalega.'
            : 'Table par pehle se order chal raha hai, staff se confirm karwaya ja raha hai…',
        });
      }
      const order = publicOrder(result.order);
      if (!result.duplicate) {
        realtime.emitToRestaurant(table.restaurantId, 'order:created', order);
        realtime.emitToTable(table.id, 'order:created', order);
      }
      return res.status(result.duplicate ? 200 : 201).json({
        session: publicSessionForGuest(result.session),
        order,
        duplicate: result.duplicate,
      });
    }),
  );

  /**
   * Waiting screen poll: staff ne Allow/Reject kiya? Approved-hold (bill
   * pending) ka bill clear ho gaya ho to yahi poll order bana deta hai.
   * Sirf wahi device dekh sakta hai jisne request bheji thi.
   */
  router.get(
    '/:qrToken/order-requests/:id',
    rateLimit({
      windowMs: 60_000, max: 60,
      keyFn: (req) => `${deviceTokenOf(req) || req.ip || 'unknown'}:${req.params.qrToken}`,
    }),
    asyncHandler(async (req, res) => {
      const table = await resolveTable(req.params.qrToken);
      const deviceToken = deviceTokenOf(req);
      if (!deviceToken) throw new ApiError(403, 'DEVICE_REQUIRED', 'Device token chahiye');
      const hash = hashDeviceToken(deviceToken);
      const out = await store.finalizePendingOrderRequest(req.params.id, hash);
      if (!out || out.request.tableId !== table.id) throw notFound('Order request');
      if (out.order) {
        realtime.emitToRestaurant(table.restaurantId, 'order:created', publicOrder(out.order));
        realtime.emitToTable(table.id, 'order:created', publicOrder(out.order));
        realtime.emitToRestaurant(table.restaurantId, 'order-request:decided', {
          tableId: table.id, requestId: out.request.id, status: 'approved',
        });
      }
      res.json({
        request: publicPendingRequest(out.request),
        order: out.order ? publicOrder(out.order) : null,
        session: publicSessionForGuest(out.session),
      });
    }),
  );

  /** 2 minute se jawab nahi aaya to customer staff ko reminder bhejta hai. */
  router.post(
    '/:qrToken/order-requests/:id/remind',
    rateLimit({
      windowMs: 60_000, max: 6,
      keyFn: (req) => `${deviceTokenOf(req) || req.ip || 'unknown'}:${req.params.qrToken}`,
    }),
    asyncHandler(async (req, res) => {
      const table = await resolveTable(req.params.qrToken);
      const deviceToken = deviceTokenOf(req);
      if (!deviceToken) throw new ApiError(403, 'DEVICE_REQUIRED', 'Device token chahiye');
      const out = await store.remindPendingOrderRequest(
        req.params.id, hashDeviceToken(deviceToken),
      );
      if (!out || out.request.tableId !== table.id) throw notFound('Order request');
      if (out.reminded) {
        await store.addAuditLog({
          restaurantId: table.restaurantId,
          actorStaffId: null, actorEmail: null, actorRole: 'guest',
          action: 'order_request_reminded', entityType: 'pending_order_request',
          entityId: out.request.id,
          details: `Table ${table.label} ke guest ne staff ko reminder bheja`,
          reason: null,
        }).catch(() => undefined);
        realtime.emitToRestaurant(table.restaurantId, 'order-request:reminded', {
          tableId: table.id, tableLabel: table.label,
          request: publicPendingRequest(out.request),
        });
      }
      res.json({ request: publicPendingRequest(out.request), reminded: out.reminded });
    }),
  );

  /**
   * Guest asks for the bill after everything is served (Karan, 29 Dec
   * 2026: "order complete hone ke baad qr or payment method aajaye").
   * Creates the bill server-side (idempotent) so the payment methods +
   * UPI QR screen appears on the guest phone immediately; staff get a
   * live toast. Only the session-bound phone may request it.
   */
  router.post(
    '/:qrToken/bill/request',
    rateLimit({
      windowMs: 5 * 60_000,
      max: 10,
      keyFn: (req) => `${deviceTokenOf(req) || req.ip || 'unknown'}:${req.params.qrToken}`,
      message: 'Bill ki request ja chuki hai — ek minute ruko ya staff ko bulao.',
    }),
    asyncHandler(async (req, res) => {
      const table = await resolveTable(req.params.qrToken);
      const restaurant = await store.getRestaurant(table.restaurantId);
      if (restaurant && !restaurant.isActive) {
        throw new ApiError(403, 'RESTAURANT_DISABLED', 'Ye restaurant abhi active nahi hai.');
      }
      const session = await store.getOpenSession(table.id);
      const deviceToken = deviceTokenOf(req);
      const deviceTokenHash = deviceToken ? hashDeviceToken(deviceToken) : null;
      if (!session || !deviceCanView(session, deviceTokenHash)) {
        throw new ApiError(
          403,
          'TABLE_OCCUPIED',
          'Ye table is phone se judi nahi hai. Staff se confirm karo.',
        );
      }
      const existing = await store.getBillBySession(session.id);
      if (existing) return res.json({ bill: existing, duplicate: true });
      const orders = await store.listOrdersBySession(session.id);
      const inFlight = orders.filter(
        (o) => o.status !== 'served' && o.status !== 'cancelled',
      );
      if (inFlight.length) {
        throw conflict(
          'Abhi kuchh order baki hai — sab serve ho jaye phir bill mangna, ya waiter ko bula lo.',
        );
      }
      if (!orders.some((o) => o.status === 'served')) {
        throw conflict('Abhi bill banane ke liye koi served order nahi hai.');
      }
      const bill = await store.createBill(session, restaurant?.gstRateBps ?? 500);
      realtime.emitToRestaurant(session.restaurantId, 'bill:created', bill);
      realtime.emitToTable(session.tableId, 'bill:created', bill);
      realtime.emitToRestaurant(session.restaurantId, 'bill:requested', {
        billId: bill.id,
        tableId: table.id,
        tableLabel: table.label,
        amountPaise: bill.totalPaise,
      });
      return res.status(201).json({ bill, duplicate: false });
    }),
  );

  /**
   * Start online payment for this table's bill. Creates a Razorpay order
   * for the guest checkout; the bill is still marked paid only by the
   * verified webhook, never by anything the browser reports. Only a
   * device bound to the session may pay its bill.
   */
  router.post(
    '/:qrToken/bill/payment-order',
    rateLimit({ windowMs: 5 * 60_000, max: 10, keyFn: ipAndParam('qrToken') }),
    asyncHandler(async (req, res) => {
      const table = await resolveTable(req.params.qrToken);
      const session = await store.getOpenSession(table.id);
      const deviceToken = deviceTokenOf(req);
      const deviceTokenHash = deviceToken ? hashDeviceToken(deviceToken) : null;
      if (session && session.deviceTokenHashes.length && !deviceCanView(session, deviceTokenHash)) {
        throw new ApiError(
          403,
          'TABLE_OCCUPIED',
          'Ye bill is phone ka nahi hai. Staff se confirm karo.',
        );
      }
      const bill = session ? await store.getBillBySession(session.id) : null;
      if (!bill) throw notFound('Bill');
      if (bill.status === 'paid') throw conflict('Bill is already paid');

      const razorpayOrder = await createRazorpayOrder(config, bill.totalPaise, bill.id);
      const updated = await store.attachRazorpayOrder(bill.id, razorpayOrder.id);
      res.json({
        bill: updated,
        razorpay: {
          orderId: razorpayOrder.id,
          amount: razorpayOrder.amount,
          currency: razorpayOrder.currency,
          keyId: config.razorpay.keyId,
        },
      });
    }),
  );

  /**
   * Guest claims a direct-UPI payment ("Payment ho gaya"). Direct UPI has
   * no automatic confirmation, so this only NOTIFIES staff — the bill is
   * paid when staff verify the money in their own UPI app/bank (amount +
   * optional 12-digit UTR) and confirm. Amount is always the server bill
   * total; anything the client sends about money is ignored.
   */
  router.post(
    '/:qrToken/bill/payment-claim',
    rateLimit({
      windowMs: 5 * 60_000,
      max: 5,
      keyFn: (req) => `${deviceTokenOf(req) || req.ip || 'unknown'}:${req.params.qrToken}`,
      message: 'Bahut baar claim ho gaya — staff ko counter par dikha do, wo confirm kar dega.',
    }),
    asyncHandler(async (req, res) => {
      const body = z
        .object({
          method: z.literal('upi').default('upi'),
          utr: z.string().max(20).nullable().optional(),
          deviceToken: z.string().min(8).max(128).optional(),
        })
        .parse(req.body ?? {});
      const table = await resolveTable(req.params.qrToken);
      const restaurant = await store.getRestaurant(table.restaurantId);
      if (restaurant && !restaurant.isActive) {
        throw new ApiError(403, 'RESTAURANT_DISABLED', 'Ye restaurant abhi active nahi hai.');
      }
      if (!restaurant || !upiAvailable(paymentSettingsOf(restaurant))) {
        throw conflict('UPI payment is restaurant me on nahi hai — counter par pay karo.');
      }
      const session = await store.getOpenSession(table.id);
      const deviceToken = deviceTokenOf(req);
      const deviceTokenHash = deviceToken ? hashDeviceToken(deviceToken) : null;
      // Only the phone bound to this table session may claim its bill.
      if (!session || !deviceCanView(session, deviceTokenHash)) {
        throw new ApiError(
          403,
          'TABLE_OCCUPIED',
          'Ye bill is phone ka nahi hai. Staff se confirm karo.',
        );
      }
      const bill = await store.getBillBySession(session.id);
      if (!bill) throw notFound('Bill');
      if (bill.status === 'paid') throw conflict('Bill is already paid');

      let utr: string | null = null;
      if (body.utr && body.utr.trim()) {
        if (!isValidUtr(body.utr)) {
          throw badRequest(
            'UTR 12 digit ka hota hai — apne UPI app me payment kholo, wahan "UTR / Reference number" milega. Nahi mil raha to khali chhod do.',
          );
        }
        utr = normalizeUtr(body.utr);
      }

      let claimed;
      try {
        claimed = await store.claimBillPayment(bill.id, utr);
      } catch (err) {
        const code = (err as { code?: string }).code;
        if (code === 'DUPLICATE_UTR') {
          throw new ApiError(409, code, (err as Error).message);
        }
        throw err;
      }
      realtime.emitToRestaurant(table.restaurantId, 'payment:claimed', {
        billId: claimed.id,
        sessionId: session.id,
        tableId: table.id,
        tableLabel: table.label,
        amountPaise: claimed.totalPaise,
        method: 'upi',
        utr: claimed.paymentUtr,
        claimedAt: claimed.claimedAt,
      });
      res.json({
        bill: claimed,
        claim: {
          status: 'pending',
          amountPaise: claimed.totalPaise,
          utr: claimed.paymentUtr,
          claimedAt: claimed.claimedAt,
          tableLabel: table.label,
        },
      });
    }),
  );

  // Quick call buttons: waiter / paani / bill (P0). Staff board par open
  // call list banti hai, done mark hota hai. Rate-limited spam ke liye.
  async function guestCall(req: Request, type: 'waiter' | 'water' | 'bill') {
    const table = await resolveTable(req.params.qrToken);
    const restaurant = await store.getRestaurant(table.restaurantId);
    if (restaurant && !restaurant.isActive) {
      throw new ApiError(403, 'RESTAURANT_DISABLED', 'Ye restaurant abhi active nahi hai.');
    }
    const session = await store.getOpenSession(table.id);
    const call = await store.createGuestCall({
      restaurantId: table.restaurantId,
      tableId: table.id,
      tableLabel: table.label,
      sessionId: session?.id ?? null,
      type,
    });
    realtime.emitToRestaurant(table.restaurantId, 'guest:called', call);
    if (type === 'waiter') {
      realtime.emitToRestaurant(table.restaurantId, 'waiter:called', {
        tableId: table.id,
        tableLabel: table.label,
      });
    }
    return { called: true, type, tableLabel: table.label, callId: call.id };
  }

  router.post(
    '/:qrToken/call',
    rateLimit({
      windowMs: 60_000,
      max: 6,
      keyFn: ipAndParam('qrToken'),
      message: 'Staff ko bula liya hai — thoda ruko, wo aa raha hai.',
    }),
    asyncHandler(async (req, res) => {
      const body = z.object({ type: z.enum(['waiter', 'water', 'bill']) }).parse(req.body ?? {});
      res.json(await guestCall(req, body.type));
    }),
  );

  router.post(
    '/:qrToken/call-waiter',
    rateLimit({
      windowMs: 60_000,
      max: 3,
      keyFn: ipAndParam('qrToken'),
      message: 'Waiter ko bula liya hai — thoda ruko, wo aa raha hai.',
    }),
    asyncHandler(async (req, res) => {
      res.json(await guestCall(req, 'waiter'));
    }),
  );

  // Service charge: SIRF guest khud choose kare to lagta hai (CCPA rule).
  // Malik ne setting OFF rakhi hai to ye endpoint band hai. Default 0.
  router.post(
    '/:qrToken/bill/service-charge',
    rateLimit({
      windowMs: 5 * 60_000,
      max: 10,
      keyFn: (req) => `${deviceTokenOf(req) || req.ip || 'unknown'}:${req.params.qrToken}`,
      message: 'Thoda ruko, phir try karo.',
    }),
    asyncHandler(async (req, res) => {
      const body = z
        .object({
          percent: z.number().min(0).max(25).nullable().optional(),
          amountPaise: z.number().int().min(0).max(1_000_000).nullable().optional(),
        })
        .refine((b) => b.percent != null || b.amountPaise != null, {
          message: 'Service charge percent ya amount do (0 = nahi chahiye)',
        })
        .parse(req.body ?? {});
      const table = await resolveTable(req.params.qrToken);
      const restaurant = await store.getRestaurant(table.restaurantId);
      if (!restaurant?.serviceChargeEnabled) {
        throw conflict('Is restaurant me service charge band hai — bill par koi extra charge nahi lagega.');
      }
      const session = await store.getOpenSession(table.id);
      const deviceToken = deviceTokenOf(req);
      const deviceTokenHash = deviceToken ? hashDeviceToken(deviceToken) : null;
      if (!session || !deviceCanView(session, deviceTokenHash)) {
        throw new ApiError(403, 'TABLE_OCCUPIED', 'Ye bill is phone ka nahi hai. Staff se confirm karo.');
      }
      const bill = await store.getBillBySession(session.id);
      if (!bill) throw notFound('Bill');
      if (bill.status !== 'unpaid') throw conflict('Bill band ho chuka hai');
      const payments = await store.listBillPayments(bill.id);
      const splits = await store.listBillSplits(bill.id);
      if (payments.length || splits.length) {
        throw conflict('Payment/split shuru ho chuka hai — service charge ab nahi badlega');
      }
      const amountPaise = body.amountPaise != null
        ? body.amountPaise
        : Math.round(((bill.subtotalPaise - bill.discountPaise) * (body.percent ?? 0)) / 100);
      const updated = await store.updateBillAdjustments(bill.id, {
        serviceChargePaise: amountPaise,
      });
      await store.addAuditLog({
        restaurantId: table.restaurantId, actorStaffId: null, actorEmail: null,
        actorRole: 'guest', action: 'service_charge_guest', entityType: 'bill',
        entityId: bill.id,
        details: `Guest ne khud service charge chuna: ₹${(amountPaise / 100).toFixed(2)}`,
        reason: null,
      });
      realtime.emitToRestaurant(table.restaurantId, 'bill:updated', updated);
      realtime.emitToTable(table.id, 'bill:updated', updated);
      res.json({ bill: updated });
    }),
  );

  return router;
}
