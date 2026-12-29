import { Router, type Request } from 'express';
import QRCode from 'qrcode';
import { z } from 'zod';
import { requireAuth, requireRole, signStaffToken, verifyPassword } from '../auth/auth';
import type { Config } from '../config';
import { STAFF_SETTABLE, TRANSITION_ROLES, canTransition } from '../domain/orderState';
import { publicOrder, publicSessionForStaff } from '../domain/sessionAccess';
import type { OrderStatus } from '../domain/types';
import { ApiError, asyncHandler, conflict, forbidden, notFound, unauthorized } from '../errors';
import { createRazorpayOrder } from '../payments/razorpay';
import type { Realtime } from '../realtime/socket';
import { istDateString } from '../domain/daySummary';
import { isValidUpiId, paymentSettingsOf } from '../domain/payments';
import { subscriptionView } from '../domain/subscription';
import { badRequest } from '../errors';
import { ipAndEmail, rateLimit } from '../middleware/rateLimit';
import type { Store } from '../store/store';

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const statusSchema = z.object({
  status: z.enum(['accepted', 'preparing', 'ready', 'served', 'cancelled']),
});

// Menu photo: an https URL, a local /img path, or a small uploaded
// data:image (staff UI compresses before sending; cap ~520KB decoded).
const imageUrlSchema = z
  .string()
  .max(700_000)
  .refine(
    (v) =>
      /^https:\/\/[^\s]+$/.test(v) ||
      /^\/img\/[\w.-]+$/.test(v) ||
      /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(v),
    { message: 'Photo must be an https URL or an uploaded image' },
  )
  .nullable()
  .optional();

const menuItemSchema = z.object({
  name: z.string().min(1).max(120),
  description: z.string().max(300).nullable().optional(),
  pricePaise: z.number().int().min(0),
  category: z.string().min(1).max(60).default('Main'),
  isVeg: z.boolean().optional(),
  spiceLevel: z.number().int().min(0).max(3).nullable().optional(),
  prepMinutes: z.number().int().min(0).max(240).nullable().optional(),
  imageUrl: imageUrlSchema,
});

const menuItemPatchSchema = menuItemSchema.partial().refine(
  (body) => Object.keys(body).length > 0,
  { message: 'Nothing to update' },
);

const tableSchema = z.object({ label: z.string().min(1).max(40) });

const availabilitySchema = z.object({ isAvailable: z.boolean() });

const pinModeSchema = z.object({ enabled: z.boolean() });

// Restaurant-admin payment settings (Karan, 29 Dec 2026): the restaurant
// changes its own UPI ID / accepted methods from the admin login.
const paymentSettingsSchema = z
  .object({
    upiId: z.string().max(120).nullable().optional(),
    acceptUpi: z.boolean().optional(),
    acceptCash: z.boolean().optional(),
    acceptCard: z.boolean().optional(),
  })
  .refine((body) => Object.keys(body).length > 0, { message: 'Nothing to update' });

const payMethodSchema = z.object({ method: z.enum(['upi', 'cash', 'card']) });

export function staffRouter(store: Store, config: Config, realtime: Realtime): Router {
  const router = Router();

  router.post(
    '/auth/login',
    rateLimit({
      windowMs: 15 * 60_000,
      max: 10,
      keyFn: ipAndEmail,
      message: 'Too many login attempts. Please wait 15 minutes and try again.',
    }),
    asyncHandler(async (req, res) => {
      const body = loginSchema.parse(req.body);
      const user = await store.getStaffByEmail(body.email);
      // Same error for unknown email and wrong password: no account probing.
      if (!user || !(await verifyPassword(body.password, user.passwordHash))) {
        throw unauthorized('Invalid email or password');
      }
      const restaurant = await store.getRestaurant(user.restaurantId);
      if (restaurant && !restaurant.isActive) {
        throw new ApiError(
          403,
          'RESTAURANT_DISABLED',
          'Ye restaurant abhi active nahi hai. Owner se baat karo.',
        );
      }
      res.json({
        token: signStaffToken(config, user),
        staff: { id: user.id, email: user.email, role: user.role, restaurantId: user.restaurantId },
      });
    }),
  );

  router.use(requireAuth(config));

  // --- Setup (admin) -------------------------------------------------------
  // Table list enriched with live floor state (open session, its orders and
  // bill) so the waiter/cashier grid needs one call. The plain table fields
  // are unchanged; session/orders/bill are additive.
  router.get(
    '/tables',
    asyncHandler(async (req, res) => {
      const restaurantId = req.staff!.restaurantId;
      const [tables, sessions, activeOrders] = await Promise.all([
        store.listTables(restaurantId),
        store.listOpenSessions(restaurantId),
        store.listActiveOrders(restaurantId),
      ]);
      const sessionByTable = new Map(sessions.map((s) => [s.tableId, s]));
      const enriched = await Promise.all(
        tables.map(async (table) => {
          const session = sessionByTable.get(table.id) ?? null;
          const orders = session
            ? activeOrders.filter((o) => o.sessionId === session.id)
            : [];
          const bill = session ? await store.getBillBySession(session.id) : null;
          const runningTotalPaise = orders
            .filter((o) => o.status !== 'cancelled')
            .reduce(
              (sum, o) =>
                sum + o.items.reduce((s, i) => s + i.pricePaise * i.quantity, 0),
              0,
            );
          return {
            ...table,
            session: publicSessionForStaff(session),
            orders: orders.map(publicOrder),
            bill,
            runningTotalPaise,
          };
        }),
      );
      const restaurant = await store.getRestaurant(restaurantId);
      res.json({
        tables: enriched,
        restaurantName: restaurant?.name ?? 'Restaurant',
        pinModeEnabled: restaurant?.pinModeEnabled ?? false,
        // Which methods cashier may confirm (UPI ID itself stays admin-only).
        paymentMethods: restaurant
          ? {
              upi: restaurant.acceptUpi && Boolean(restaurant.upiId),
              cash: restaurant.acceptCash,
              card: restaurant.acceptCard,
            }
          : { upi: false, cash: true, card: true },
      });
    }),
  );

  // Printable QR code for a table, as SVG. Encodes the guest page URL on
  // this origin so a printed code works wherever the app is deployed.
  router.get(
    '/tables/:id/qr.svg',
    asyncHandler(async (req, res) => {
      const tables = await store.listTables(req.staff!.restaurantId);
      const table = tables.find((t) => t.id === req.params.id);
      if (!table) throw notFound('Table');
      const origin = `${req.protocol}://${req.get('host')}`;
      const svg = await QRCode.toString(`${origin}/t/${table.qrToken}`, {
        type: 'svg',
        margin: 1,
        width: 320,
      });
      res.type('image/svg+xml').send(svg);
    }),
  );

  router.post(
    '/tables',
    requireRole('admin'),
    asyncHandler(async (req, res) => {
      const body = tableSchema.parse(req.body);
      const table = await store.createTable(req.staff!.restaurantId, body.label);
      res.status(201).json({ table });
    }),
  );

  // Manual-only QR rotation (code leaked/misused). Printed QRs are
  // permanent and never rotate on payment. Old link dies at once.
  router.post(
    '/tables/:id/rotate-qr',
    requireRole('admin'),
    asyncHandler(async (req, res) => {
      const tables = await store.listTables(req.staff!.restaurantId);
      const table = tables.find((t) => t.id === req.params.id);
      if (!table) throw notFound('Table');
      const rotated = await store.rotateQrToken(table.id);
      res.json({ table: rotated });
    }),
  );

  // --- Anti-mischief: Table PIN mode + device approval + session kick ---
  router.patch(
    '/settings/pin-mode',
    requireRole('admin'),
    asyncHandler(async (req, res) => {
      const body = pinModeSchema.parse(req.body);
      const restaurant = await store.setPinModeEnabled(req.staff!.restaurantId, body.enabled);
      if (!restaurant) throw notFound('Restaurant');
      res.json({ pinModeEnabled: restaurant.pinModeEnabled });
    }),
  );

  // --- Payment settings (restaurant admin only) ---------------------------
  // Regular staff (waiter/kitchen/cashier) can neither view nor edit these:
  // the UPI ID decides where customer money goes.
  router.get(
    '/settings/payment',
    requireRole('admin'),
    asyncHandler(async (req, res) => {
      const restaurant = await store.getRestaurant(req.staff!.restaurantId);
      if (!restaurant) throw notFound('Restaurant');
      res.json({ payment: paymentSettingsOf(restaurant) });
    }),
  );

  router.patch(
    '/settings/payment',
    requireRole('admin'),
    asyncHandler(async (req, res) => {
      const body = paymentSettingsSchema.parse(req.body);
      const restaurant = await store.getRestaurant(req.staff!.restaurantId);
      if (!restaurant) throw notFound('Restaurant');
      const next = { ...paymentSettingsOf(restaurant), ...body };
      if (next.upiId !== null && next.upiId !== undefined) {
        next.upiId = next.upiId.trim() || null;
      }
      if (next.upiId && !isValidUpiId(next.upiId)) {
        throw badRequest('UPI ID sahi nahi lag rahi — format kuchh aisa hota hai: naam@okhdfcbank');
      }
      if (next.acceptUpi && !next.upiId) {
        throw badRequest('UPI on karne ke liye pehle apni UPI ID daalo');
      }
      if (!next.acceptUpi && !next.acceptCash && !next.acceptCard) {
        throw badRequest('Kam se kam ek payment method on rakho');
      }
      const updated = await store.updateRestaurant(restaurant.id, next);
      if (!updated) throw notFound('Restaurant');
      // Live-update every guest phone sitting at a table of this restaurant
      // so the bill screen shows the new QR/methods at once.
      const tables = await store.listTables(restaurant.id);
      for (const table of tables) {
        realtime.emitToTable(table.id, 'payment:updated', { restaurantId: restaurant.id });
      }
      realtime.emitToRestaurant(restaurant.id, 'payment:updated', { restaurantId: restaurant.id });
      res.json({ payment: paymentSettingsOf(updated) });
    }),
  );

  // Subscription status, read-only for the restaurant admin (owner sets
  // plan/amount; expiry warns only, never blocks ordering or login).
  router.get(
    '/settings/subscription',
    requireRole('admin'),
    asyncHandler(async (req, res) => {
      const restaurant = await store.getRestaurant(req.staff!.restaurantId);
      if (!restaurant) throw notFound('Restaurant');
      res.json({ subscription: subscriptionView(restaurant) });
    }),
  );

  // Staff open a table: creates the session + PIN shown in the staff app.
  // In PIN mode the guest needs this PIN once to bind their phone.
  router.post(
    '/tables/:id/open-session',
    requireRole('waiter', 'cashier', 'admin'),
    asyncHandler(async (req, res) => {
      const tables = await store.listTables(req.staff!.restaurantId);
      const table = tables.find((t) => t.id === req.params.id);
      if (!table) throw notFound('Table');
      const { session, created } = await store.openTableSession(table);
      realtime.emitToRestaurant(table.restaurantId, 'session:opened', {
        tableId: table.id,
        sessionId: session.id,
      });
      res.status(created ? 201 : 200).json({ session: publicSessionForStaff(session), created });
    }),
  );

  async function resolveSession(req: Request) {
    const session = await store.getSession(req.params.id);
    if (!session || session.restaurantId !== req.staff!.restaurantId) {
      throw notFound('Session');
    }
    return session;
  }

  // Approve a waiting phone (or open a 5-minute join window).
  router.post(
    '/sessions/:id/allow-device',
    requireRole('waiter', 'cashier', 'admin'),
    asyncHandler(async (req, res) => {
      const session = await resolveSession(req);
      const updated = await store.approveDeviceJoin(session.id);
      if (!updated) throw conflict('Session is already closed');
      realtime.emitToTable(session.tableId, 'device:approved', { sessionId: session.id });
      realtime.emitToRestaurant(session.restaurantId, 'device:approved', {
        tableId: session.tableId,
        sessionId: session.id,
      });
      res.json({ session: publicSessionForStaff(updated) });
    }),
  );

  router.post(
    '/sessions/:id/regenerate-pin',
    requireRole('waiter', 'cashier', 'admin'),
    asyncHandler(async (req, res) => {
      const session = await resolveSession(req);
      const updated = await store.regenerateSessionPin(session.id);
      if (!updated) throw conflict('Session is already closed');
      res.json({ session: publicSessionForStaff(updated) });
    }),
  );

  // Instantly close/kick a (fake) session and free the table.
  router.post(
    '/sessions/:id/close',
    requireRole('waiter', 'cashier', 'admin'),
    asyncHandler(async (req, res) => {
      const session = await resolveSession(req);
      const result = await store.closeSession(session.id);
      if (!result) throw conflict('Session is already closed');
      for (const orderId of result.cancelledOrderIds) {
        const order = await store.getOrder(orderId);
        if (order) {
          realtime.emitToRestaurant(session.restaurantId, 'order:updated', publicOrder(order));
          realtime.emitToTable(session.tableId, 'order:updated', publicOrder(order));
        }
      }
      realtime.emitToRestaurant(session.restaurantId, 'session:closed', {
        tableId: session.tableId,
        sessionId: session.id,
      });
      realtime.emitToTable(session.tableId, 'session:closed', { sessionId: session.id });
      res.json({
        session: publicSessionForStaff(result.session),
        cancelledOrderIds: result.cancelledOrderIds,
      });
    }),
  );

  router.get(
    '/menu',
    asyncHandler(async (req, res) => {
      res.json({ menu: await store.listMenu(req.staff!.restaurantId) });
    }),
  );

  router.post(
    '/menu',
    requireRole('admin'),
    asyncHandler(async (req, res) => {
      const body = menuItemSchema.parse(req.body);
      const item = await store.createMenuItem(req.staff!.restaurantId, {
        name: body.name,
        description: body.description ?? null,
        pricePaise: body.pricePaise,
        category: body.category,
        isVeg: body.isVeg,
        spiceLevel: body.spiceLevel ?? null,
        prepMinutes: body.prepMinutes ?? null,
        imageUrl: body.imageUrl ?? null,
      });
      res.status(201).json({ item });
    }),
  );

  // Edit price/description/badges. Order history keeps its snapshot, so
  // editing a price never rewrites a placed order or an issued bill.
  router.patch(
    '/menu/:id',
    requireRole('admin'),
    asyncHandler(async (req, res) => {
      const body = menuItemPatchSchema.parse(req.body);
      const existing = await store.getMenuItem(req.params.id);
      if (!existing || existing.restaurantId !== req.staff!.restaurantId) {
        throw notFound('Menu item');
      }
      const item = await store.updateMenuItem(existing.id, body);
      res.json({ item });
    }),
  );

  router.patch(
    '/menu/:id/availability',
    requireRole('admin'),
    asyncHandler(async (req, res) => {
      const body = availabilitySchema.parse(req.body);
      const existing = await store.getMenuItem(req.params.id);
      if (!existing || existing.restaurantId !== req.staff!.restaurantId) {
        throw notFound('Menu item');
      }
      const item = await store.setMenuItemAvailability(existing.id, body.isAvailable);
      res.json({ item });
    }),
  );

  // --- Order flow ----------------------------------------------------------
  router.get(
    '/kitchen/queue',
    requireRole('kitchen', 'waiter', 'cashier', 'admin'),
    asyncHandler(async (req, res) => {
      res.json({ orders: (await store.listKitchenQueue(req.staff!.restaurantId)).map(publicOrder) });
    }),
  );

  router.get(
    '/orders/active',
    asyncHandler(async (req, res) => {
      res.json({ orders: (await store.listActiveOrders(req.staff!.restaurantId)).map(publicOrder) });
    }),
  );

  router.patch(
    '/orders/:id/status',
    asyncHandler(async (req, res) => {
      const body = statusSchema.parse(req.body);
      const target = body.status as OrderStatus;
      if (!STAFF_SETTABLE.includes(target)) throw conflict(`Staff cannot set status ${target}`);

      const order = await store.getOrder(req.params.id);
      if (!order || order.restaurantId !== req.staff!.restaurantId) throw notFound('Order');

      const allowedRoles = TRANSITION_ROLES[target] ?? [];
      if (!allowedRoles.includes(req.staff!.role)) {
        throw forbidden(`Role ${req.staff!.role} cannot move an order to ${target}`);
      }
      if (!canTransition(order.status, target)) {
        throw conflict(`Order cannot move from ${order.status} to ${target}`);
      }

      const updated = publicOrder(await store.updateOrderStatus(order.id, target));
      realtime.emitToRestaurant(order.restaurantId, 'order:updated', updated);
      realtime.emitToTable(order.tableId, 'order:updated', updated);
      res.json({ order: updated });
    }),
  );

  // --- Billing & payments --------------------------------------------------
  router.post(
    '/sessions/:id/bill',
    requireRole('cashier', 'admin'),
    asyncHandler(async (req, res) => {
      const session = await store.getSession(req.params.id);
      if (!session || session.restaurantId !== req.staff!.restaurantId) {
        throw notFound('Session');
      }
      const existing = await store.getBillBySession(session.id);
      if (existing) return res.json({ bill: existing });

      const orders = await store.listOrdersBySession(session.id);
      const inFlight = orders.filter(
        (o) => o.status !== 'served' && o.status !== 'cancelled',
      );
      if (inFlight.length) {
        throw conflict(
          `Cannot bill yet: ${inFlight.length} order(s) not served (${inFlight
            .map((o) => o.status)
            .join(', ')})`,
        );
      }
      if (!orders.some((o) => o.status === 'served')) {
        throw conflict('Nothing to bill for this session');
      }

      const restaurant = await store.getRestaurant(session.restaurantId);
      const bill = await store.createBill(session, restaurant?.gstRateBps ?? 500);
      realtime.emitToRestaurant(session.restaurantId, 'bill:created', bill);
      realtime.emitToTable(session.tableId, 'bill:created', bill);
      return res.status(201).json({ bill });
    }),
  );

  router.post(
    '/bills/:id/payment-order',
    requireRole('cashier', 'admin'),
    asyncHandler(async (req, res) => {
      const bill = await store.getBill(req.params.id);
      if (!bill || bill.restaurantId !== req.staff!.restaurantId) throw notFound('Bill');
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

  // Staff confirm payment received (UPI QR scanned by guest, cash, or card
  // at counter). Method is recorded on the bill and shown on the receipt +
  // day summary. Disabled methods are refused so records stay honest.
  router.post(
    '/bills/:id/pay',
    requireRole('cashier', 'admin'),
    asyncHandler(async (req, res) => {
      const { method } = payMethodSchema.parse(req.body ?? {});
      return confirmPayment(req, res, method);
    }),
  );

  router.post(
    '/bills/:id/pay-cash',
    requireRole('cashier', 'admin'),
    asyncHandler(async (req, res) => confirmPayment(req, res, 'cash')),
  );

  async function confirmPayment(
    req: Request,
    res: import('express').Response,
    method: 'upi' | 'cash' | 'card',
  ) {
      const bill = await store.getBill(req.params.id);
      if (!bill || bill.restaurantId !== req.staff!.restaurantId) throw notFound('Bill');
      if (bill.status !== 'paid') {
        const restaurant = await store.getRestaurant(bill.restaurantId);
        const settings = restaurant ? paymentSettingsOf(restaurant) : null;
        const enabled =
          method === 'upi' ? settings?.acceptUpi : method === 'cash' ? settings?.acceptCash : settings?.acceptCard;
        if (settings && !enabled) {
          throw conflict(
            `${method.toUpperCase()} payment is restaurant me off hai — Admin > Payment settings se on karo, ya dusra method chuno`,
          );
        }
      }
      const result = await store.markBillPaid(bill.id, method, null);
      const session = await store.getSession(bill.sessionId);
      if (!result.alreadyPaid) {
        realtime.emitToRestaurant(bill.restaurantId, 'bill:paid', result.bill);
        if (session) realtime.emitToTable(session.tableId, 'bill:paid', result.bill);
      }
      // Receipt context so the billing screen can print immediately.
      const [orders, restaurant, tables] = await Promise.all([
        store.listOrdersBySession(bill.sessionId),
        store.getRestaurant(bill.restaurantId),
        store.listTables(bill.restaurantId),
      ]);
      res.json({
        ...result,
        receipt: {
          restaurantName: restaurant?.name ?? 'Restaurant',
          gstRateBps: restaurant?.gstRateBps ?? 0,
          tableLabel: tables.find((t) => t.id === session?.tableId)?.label ?? '',
          orders: orders.filter((o) => o.status !== 'cancelled').map(publicOrder),
        },
      });
  }

  // Full receipt data for a bill (billing screen re-print any time).
  router.get(
    '/bills/:id/receipt',
    requireRole('cashier', 'admin', 'waiter'),
    asyncHandler(async (req, res) => {
      const bill = await store.getBill(req.params.id);
      if (!bill || bill.restaurantId !== req.staff!.restaurantId) throw notFound('Bill');
      const [session, orders, restaurant, tables] = await Promise.all([
        store.getSession(bill.sessionId),
        store.listOrdersBySession(bill.sessionId),
        store.getRestaurant(bill.restaurantId),
        store.listTables(bill.restaurantId),
      ]);
      res.json({
        bill,
        receipt: {
          restaurantName: restaurant?.name ?? 'Restaurant',
          gstRateBps: restaurant?.gstRateBps ?? 0,
          tableLabel: tables.find((t) => t.id === session?.tableId)?.label ?? '',
          orders: orders.filter((o) => o.status !== 'cancelled').map(publicOrder),
        },
      });
    }),
  );

  // --- Reports -------------------------------------------------------------
  router.get(
    '/reports/day-summary',
    requireRole('cashier', 'admin'),
    asyncHandler(async (req, res) => {
      const date =
        typeof req.query.date === 'string'
          ? req.query.date
          : istDateString(new Date());
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw conflict('date must be YYYY-MM-DD');
      res.json({ summary: await store.daySummary(req.staff!.restaurantId, date) });
    }),
  );

  return router;
}
