import { randomBytes } from 'crypto';
import { Router, type Request } from 'express';
import QRCode from 'qrcode';
import { z } from 'zod';
import { hashPassword, requireAuth, requireRole, signStaffToken, verifyPassword } from '../auth/auth';
import type { Config } from '../config';
import { STAFF_SETTABLE, TRANSITION_ROLES, canTransition } from '../domain/orderState';
import { publicOrder, publicPendingRequest, publicSessionForStaff } from '../domain/sessionAccess';
import type { OrderStatus } from '../domain/types';
import { ApiError, asyncHandler, conflict, forbidden, notFound, unauthorized } from '../errors';
import { createRazorpayOrder } from '../payments/razorpay';
import type { Realtime } from '../realtime/socket';
import { istDateString } from '../domain/daySummary';
import { isValidUpiId, isValidUtr, normalizeUtr, paymentSettingsOf } from '../domain/payments';
import { sendGuidePdf } from '../guide';
import { printingSettingsOf } from '../domain/printing';
import { subscriptionView } from '../domain/subscription';
import { parseCreditSms } from '../domain/smsParser';
import { badRequest } from '../errors';
import { ipAndEmail, rateLimit } from '../middleware/rateLimit';
import type { Store } from '../store/store';
import { staffP0Router } from './p0';

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const statusSchema = z.object({
  status: z.enum(['accepted', 'preparing', 'ready', 'served', 'cancelled']),
  /** Required when cancelling (Karan, 29 Dec 2026). */
  cancelReason: z.string().trim().min(3).max(200).optional(),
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

const variantSchema = z.object({
  id: z.string().min(1).max(80),
  name: z.string().trim().min(1).max(40),
  pricePaise: z.number().int().min(0).max(10_000_000),
});
const addonSchema = z.object({
  id: z.string().min(1).max(80),
  name: z.string().trim().min(1).max(40),
  pricePaise: z.number().int().min(0).max(10_000_000),
  required: z.boolean().optional(),
});

const menuItemSchema = z.object({
  name: z.string().min(1).max(120),
  description: z.string().max(300).nullable().optional(),
  pricePaise: z.number().int().min(0),
  category: z.string().min(1).max(60).default('Main'),
  isVeg: z.boolean().optional(),
  dietType: z.enum(['veg', 'nonveg', 'egg']).optional(),
  variants: z.array(variantSchema).max(10).optional(),
  addons: z.array(addonSchema).max(20).optional(),
  spiceLevel: z.number().int().min(0).max(3).nullable().optional(),
  prepMinutes: z.number().int().min(0).max(240).nullable().optional(),
  imageUrl: imageUrlSchema,
});

const menuItemPatchSchema = menuItemSchema.partial().refine(
  (body) => Object.keys(body).length > 0,
  { message: 'Nothing to update' },
);

const tableSchema = z.object({
  label: z.string().trim().min(1).max(40),
  capacity: z.number().int().min(1).max(100).nullable().optional(),
  section: z.string().trim().max(40).nullable().optional(),
});
const tablePatchSchema = z.object({
  label: z.string().trim().min(1).max(40).optional(),
  capacity: z.number().int().min(1).max(100).nullable().optional(),
  section: z.string().trim().max(40).nullable().optional(),
  isActive: z.boolean().optional(),
}).refine((b) => Object.keys(b).length > 0, { message: 'Nothing to update' });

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

const payMethodSchema = z.object({
  method: z.enum(['upi', 'cash', 'card']),
  /** Staff may type/correct the UTR while verifying a UPI claim. */
  utr: z.string().max(20).nullable().optional(),
});

const rejectClaimSchema = z.object({
  reason: z.enum(['not_received', 'wrong_amount']),
});

// Open/closed toggle + timing note (Batch A, 29 Dec 2026), admin only.
const openStatusSchema = z
  .object({
    isOpen: z.boolean().optional(),
    openingHoursNote: z.string().trim().max(80).nullable().optional(),
  })
  .refine((body) => Object.keys(body).length > 0, { message: 'Nothing to update' });

// Branding (Settings, 29 Dec 2026): restaurant logo, receipt footer line
// and GSTIN — admin only, like payment settings. Logo is a small
// data:image URL (browser compresses to <=256px first; cap ~300KB decoded)
// or an https URL. Empty string clears a field back to the default.
const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const brandingSchema = z
  .object({
    logoUrl: z
      .string()
      .max(400_000)
      .refine(
        (v) =>
          v === '' ||
          /^https:\/\/[^\s]+$/.test(v) ||
          /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(v),
        { message: 'Logo photo sahi nahi hai — dobara choose karo' },
      )
      .nullable()
      .optional(),
    receiptFooter: z.string().trim().max(120).nullable().optional(),
    gstin: z.string().trim().max(20).nullable().optional(),
    fssai: z.string().trim().max(20).nullable().optional(),
  })
  .refine((body) => Object.keys(body).length > 0, { message: 'Nothing to update' });

// Admin staff management (Batch A): admin manages waiter/kitchen/cashier
// logins of their OWN restaurant. Creating another admin (or owner) from
// here is impossible by schema; owner route stays the only admin source.
const createMemberSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8).max(200),
  role: z.enum(['waiter', 'kitchen', 'cashier']),
});

const resetMemberPasswordSchema = z.object({
  newPassword: z.string().min(8).max(200),
});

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
        staff: { id: user.id, email: user.email, role: user.role, restaurantId: user.restaurantId, displayName: user.displayName },
      });
    }),
  );

  // P0 routes (PIN login public, baaki andar auth) — 29 Dec 2026.
  router.use(staffP0Router(store, config, realtime));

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
          const orders = session ? await store.listOrdersBySession(session.id) : [];
          const bill = session ? await store.getBillBySession(session.id) : null;
          const splits = bill ? await store.listBillSplits(bill.id) : [];
          const printCount = bill ? (await store.listPrintLogs('bill', bill.id)).length : 0;
          const runningTotalPaise = orders
            .filter((o) => o.status !== 'cancelled')
            .reduce(
              (sum, o) =>
                sum + o.items.reduce((s, i) => s + i.pricePaise * i.quantity, 0),
              0,
            );
          const floorStatus = !session
            ? 'free'
            : bill
              ? 'billed'
              : orders.some((o) => o.status === 'ready')
                ? 'ready'
                : orders.some((o) => ['placed', 'accepted', 'preparing'].includes(o.status))
                  ? 'running'
                  : 'occupied';
          return {
            ...table,
            floorStatus,
            session: publicSessionForStaff(session),
            orders: orders.map(publicOrder),
            bill,
            splits,
            printCount,
            runningTotalPaise,
          };
        }),
      );
      const restaurant = await store.getRestaurant(restaurantId);
      const guestCalls = await store.listOpenGuestCalls(restaurantId);
      const pendingOrderRequests = (await store.listPendingOrderRequests(restaurantId))
        .map(publicPendingRequest);
      const takeawaySessions = await store.listOpenTakeawaySessions(restaurantId);
      const takeaway = await Promise.all(
        takeawaySessions.map(async (session) => {
          const orders = await store.listOrdersBySession(session.id);
          const bill = await store.getBillBySession(session.id);
          return {
            session: publicSessionForStaff(session),
            orders: orders.map(publicOrder),
            bill,
            runningTotalPaise: orders
              .filter((o) => o.status !== 'cancelled')
              .reduce((sum, o) => sum + o.items.reduce((x, i) => x + i.pricePaise * i.quantity, 0), 0),
          };
        }),
      );
      res.json({
        guestCalls,
        pendingOrderRequests,
        takeaway,
        tables: enriched,
        restaurantName: restaurant?.name ?? 'Restaurant',
        pinModeEnabled: restaurant?.pinModeEnabled ?? false,
        sessionConfirmMode: restaurant?.sessionConfirmMode ?? 'confirm',
        isOpen: restaurant?.isOpen ?? true,
        openingHoursNote: restaurant?.openingHoursNote ?? null,
        // Which methods cashier may confirm (UPI ID itself stays admin-only).
        paymentMethods: restaurant
          ? {
              upi: restaurant.acceptUpi && Boolean(restaurant.upiId),
              cash: restaurant.acceptCash,
              card: restaurant.acceptCard,
            }
          : { upi: false, cash: true, card: true },
        printing: restaurant ? printingSettingsOf(restaurant) : null,
      });
    }),
  );

  // Printable QR code for a table, as SVG. Encodes the guest page URL on
  // this origin so a printed code works wherever the app is deployed.
  // QR dekhna/print/change — sirf malik (admin). Waiter/kitchen/cashier ko
  // QR link nahi milta, warna koi bhi table ka code share kar sakta hai.
  router.get(
    '/tables/:id/qr.svg',
    requireRole('admin'),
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
      const table = await store.createTable(req.staff!.restaurantId, body.label, {
        capacity: body.capacity ?? null,
        section: body.section?.trim() || null,
      });
      res.status(201).json({ table });
    }),
  );

  // Bulk tables (malik): ek saath 1-20 table, number apne aap aage badhta hai.
  router.post(
    '/tables/bulk',
    requireRole('admin'),
    asyncHandler(async (req, res) => {
      const body = z.object({
        count: z.number().int().min(1).max(20),
        prefix: z.string().trim().max(10).optional().default('T'),
        capacity: z.number().int().min(1).max(100).nullable().optional(),
        section: z.string().trim().max(40).nullable().optional(),
      }).parse(req.body ?? {});
      const existing = await store.listTables(req.staff!.restaurantId);
      const labels = new Set(existing.map((t) => t.label.toLowerCase()));
      const created = [];
      let n = 1;
      while (created.length < body.count) {
        const label = `${body.prefix || 'T'}${n}`;
        n += 1;
        if (labels.has(label.toLowerCase())) continue;
        labels.add(label.toLowerCase());
        created.push(await store.createTable(req.staff!.restaurantId, label, {
          capacity: body.capacity ?? null,
          section: body.section?.trim() || null,
        }));
      }
      res.status(201).json({ tables: created });
    }),
  );

  // Table edit (malik): naam/number, capacity, section, active/band.
  router.patch(
    '/tables/:id',
    requireRole('admin'),
    asyncHandler(async (req, res) => {
      const tables = await store.listTables(req.staff!.restaurantId);
      const table = tables.find((t) => t.id === req.params.id);
      if (!table) throw notFound('Table');
      const body = tablePatchSchema.parse(req.body ?? {});
      const patch = { ...body };
      if (typeof patch.section === 'string') patch.section = patch.section.trim() || null;
      const updated = await store.updateTable(table.id, patch);
      res.json({ table: updated });
    }),
  );

  // Table hatao (malik): occupied table delete blocked — pehle bill/session band.
  router.delete(
    '/tables/:id',
    requireRole('admin'),
    asyncHandler(async (req, res) => {
      const tables = await store.listTables(req.staff!.restaurantId);
      const table = tables.find((t) => t.id === req.params.id);
      if (!table) throw notFound('Table');
      const session = await store.getOpenSession(table.id);
      if (session) {
        throw conflict('Ye table occupied hai — pehle bill/payment karke session band karo, phir table hatao');
      }
      await store.deleteTable(table.id);
      res.json({ deleted: true, id: table.id });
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

  // Dubara-order mode (malik setting): confirm default / strict / open.
  router.patch(
    '/settings/session-confirm',
    requireRole('admin'),
    asyncHandler(async (req, res) => {
      const body = z.object({ mode: z.enum(['confirm', 'strict', 'open']) }).parse(req.body);
      const restaurant = await store.updateRestaurant(req.staff!.restaurantId, {
        sessionConfirmMode: body.mode,
      });
      if (!restaurant) throw notFound('Restaurant');
      await store.addAuditLog({
        restaurantId: req.staff!.restaurantId,
        actorStaffId: req.staff!.sub, actorEmail: req.staff!.email,
        actorRole: req.staff!.role,
        action: 'session_confirm_mode', entityType: 'restaurant',
        entityId: restaurant.id,
        details: `Dubara-order mode: ${body.mode}`,
        reason: null,
      }).catch(() => undefined);
      res.json({ sessionConfirmMode: restaurant.sessionConfirmMode });
    }),
  );

  // Restaurant profile (name + GST) — admin only (audit fix, 29 Dec 2026).
  router.get(
    '/settings/restaurant',
    requireRole('admin'),
    asyncHandler(async (req, res) => {
      const restaurant = await store.getRestaurant(req.staff!.restaurantId);
      if (!restaurant) throw notFound('Restaurant');
      res.json({
        restaurant: {
          name: restaurant.name,
          gstRateBps: restaurant.gstRateBps,
          isOpen: restaurant.isOpen,
          openingHoursNote: restaurant.openingHoursNote,
        },
      });
    }),
  );
  router.patch(
    '/settings/restaurant',
    requireRole('admin'),
    asyncHandler(async (req, res) => {
      const body = z.object({
        name: z.string().trim().min(2).max(80).optional(),
        gstRateBps: z.number().int().min(0).max(2800).optional(),
      }).refine((b) => Object.keys(b).length > 0, { message: 'Nothing to update' }).parse(req.body);
      const updated = await store.updateRestaurant(req.staff!.restaurantId, body);
      if (!updated) throw notFound('Restaurant');
      realtime.emitToRestaurant(updated.id, 'payment:updated', { restaurantId: updated.id });
      res.json({
        restaurant: {
          name: updated.name,
          gstRateBps: updated.gstRateBps,
          isOpen: updated.isOpen,
          openingHoursNote: updated.openingHoursNote,
        },
      });
    }),
  );

  // --- Open/closed toggle (restaurant admin only, Batch A) ----------------
  // Closed: guest QR shows a friendly closed message, no new order or
  // session starts. Existing sessions still bill/pay/receipt, staff keep
  // working existing tables, staff login is unaffected. Reopen anytime.
  router.get(
    '/settings/open-status',
    requireRole('admin'),
    asyncHandler(async (req, res) => {
      const restaurant = await store.getRestaurant(req.staff!.restaurantId);
      if (!restaurant) throw notFound('Restaurant');
      res.json({ isOpen: restaurant.isOpen, openingHoursNote: restaurant.openingHoursNote });
    }),
  );

  router.patch(
    '/settings/open-status',
    requireRole('admin'),
    asyncHandler(async (req, res) => {
      const body = openStatusSchema.parse(req.body);
      const patch: { isOpen?: boolean; openingHoursNote?: string | null } = {};
      if (body.isOpen !== undefined) patch.isOpen = body.isOpen;
      if (body.openingHoursNote !== undefined) {
        patch.openingHoursNote = body.openingHoursNote?.trim() || null;
      }
      const updated = await store.updateRestaurant(req.staff!.restaurantId, patch);
      if (!updated) throw notFound('Restaurant');
      // Open guest pages flip to the closed message (or back) live.
      const payload = {
        restaurantId: updated.id,
        isOpen: updated.isOpen,
        openingHoursNote: updated.openingHoursNote,
      };
      const tables = await store.listTables(updated.id);
      for (const table of tables) realtime.emitToTable(table.id, 'restaurant:status', payload);
      realtime.emitToRestaurant(updated.id, 'restaurant:status', payload);
      res.json({ isOpen: updated.isOpen, openingHoursNote: updated.openingHoursNote });
    }),
  );

  // --- Staff management (restaurant admin only, Batch A) ------------------
  // Admin lists/adds/removes waiter/kitchen/cashier logins of their own
  // restaurant and resets their passwords. Admins (incl. self) can never
  // be created, removed or password-reset from here — owner only.
  const publicMember = (m: {
    id: string; email: string; role: string; createdAt: Date;
    displayName?: string | null; pinHash?: string | null;
  }) => ({
    id: m.id,
    email: m.email,
    role: m.role,
    displayName: m.displayName ?? null,
    hasPin: Boolean(m.pinHash),
    createdAt: m.createdAt,
  });

  async function resolveMember(req: Request) {
    const members = await store.listStaff(req.staff!.restaurantId);
    const target = members.find((m) => m.id === req.params.id);
    if (!target) throw notFound('Staff user');
    if (target.role === 'admin') {
      throw forbidden('Admin login yahan se nahi badla ja sakta — owner se baat karo.');
    }
    if (target.id === req.staff!.sub) {
      throw forbidden('Apna khud ka login yahan se nahi badla ja sakta.');
    }
    return target;
  }

  router.get(
    '/members',
    requireRole('admin'),
    asyncHandler(async (req, res) => {
      const members = await store.listStaff(req.staff!.restaurantId);
      res.json({ members: members.map(publicMember), selfId: req.staff!.sub });
    }),
  );

  router.post(
    '/members',
    requireRole('admin'),
    asyncHandler(async (req, res) => {
      const body = createMemberSchema.parse(req.body);
      const existing = await store.getStaffByEmail(body.email);
      if (existing) throw conflict('Ye email pehle se use ho raha hai — dusra email daalo.');
      const member = await store.createStaff(
        req.staff!.restaurantId,
        body.email,
        await hashPassword(body.password),
        body.role,
      );
      res.status(201).json({ member: publicMember(member) });
    }),
  );

  router.delete(
    '/members/:id',
    requireRole('admin'),
    asyncHandler(async (req, res) => {
      const target = await resolveMember(req);
      await store.deleteStaff(target.id);
      res.json({ removed: true, email: target.email, role: target.role });
    }),
  );

  router.post(
    '/members/:id/reset-password',
    requireRole('admin'),
    asyncHandler(async (req, res) => {
      const body = resetMemberPasswordSchema.parse(req.body);
      const target = await resolveMember(req);
      await store.updateStaffPassword(target.id, await hashPassword(body.newPassword));
      res.json({ email: target.email, role: target.role, reset: true });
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

  // --- Branding settings (restaurant admin only) --------------------------
  // Logo + receipt footer + GSTIN. Shown to guests/receipt (public info),
  // but only the admin (malik) may change them.
  const brandingView = (r: {
    logoUrl: string | null;
    receiptFooter: string | null;
    gstin: string | null;
    fssai?: string | null;
  }) => ({ logoUrl: r.logoUrl, receiptFooter: r.receiptFooter, gstin: r.gstin, fssai: r.fssai ?? null });

  router.get(
    '/settings/branding',
    requireRole('admin'),
    asyncHandler(async (req, res) => {
      const restaurant = await store.getRestaurant(req.staff!.restaurantId);
      if (!restaurant) throw notFound('Restaurant');
      res.json({ branding: brandingView(restaurant) });
    }),
  );

  router.patch(
    '/settings/branding',
    requireRole('admin'),
    asyncHandler(async (req, res) => {
      const body = brandingSchema.parse(req.body);
      const restaurant = await store.getRestaurant(req.staff!.restaurantId);
      if (!restaurant) throw notFound('Restaurant');
      const patch: {
        logoUrl?: string | null;
        receiptFooter?: string | null;
        gstin?: string | null;
        fssai?: string | null;
      } = {};
      if (body.logoUrl !== undefined) patch.logoUrl = body.logoUrl?.trim() || null;
      if (body.receiptFooter !== undefined) {
        patch.receiptFooter = body.receiptFooter?.trim() || null;
      }
      if (body.gstin !== undefined) {
        const gstin = body.gstin?.trim().toUpperCase() || null;
        if (gstin && !GSTIN_RE.test(gstin)) {
          throw badRequest(
            'GSTIN format sahi nahi hai — 15 character ka hota hai, jaise 24ABCDE1234F1Z5',
          );
        }
        patch.gstin = gstin;
      }
      if (body.fssai !== undefined) {
        const fssai = body.fssai?.replace(/\s/g, '') || null;
        if (fssai && !/^\d{14}$/.test(fssai)) {
          throw badRequest('FSSAI number 14 digit ka hota hai — licence par dekho.');
        }
        patch.fssai = fssai;
      }
      const updated = await store.updateRestaurant(restaurant.id, patch);
      if (!updated) throw notFound('Restaurant');
      // Guest phones at tables pick the new logo/footer on next state sync.
      const tables = await store.listTables(restaurant.id);
      for (const table of tables) {
        realtime.emitToTable(table.id, 'branding:updated', { restaurantId: restaurant.id });
      }
      realtime.emitToRestaurant(restaurant.id, 'branding:updated', {
        restaurantId: restaurant.id,
      });
      res.json({ branding: brandingView(updated) });
    }),
  );

  // Printing + order-limit settings (malik/admin edit; staff padh sakta hai
  // taaki receipt/KOT sahi size me print ho aur limits dikhein).
  const printingSchema = z.object({
    printPaperSize: z.enum(['58', '80', 'a4']).optional(),
    printAutoBill: z.boolean().optional(),
    printAutoKot: z.boolean().optional(),
    printCopies: z.number().int().min(1).max(5).optional(),
    receiptHeader: z.string().max(120).nullable().optional(),
    receiptFooter: z.string().max(120).nullable().optional(),
    printShowLogo: z.boolean().optional(),
    printShowGstin: z.boolean().optional(),
    printShowTableOrder: z.boolean().optional(),
    printDuplicateWatermark: z.boolean().optional(),
    maxBillPrints: z.number().int().min(1).max(10).optional(),
    maxQtyPerItem: z.number().int().min(1).max(100).optional(),
    maxItemsPerOrder: z.number().int().min(1).max(50).optional(),
    maxQtyPerOrder: z.number().int().min(1).max(500).optional(),
    maxActiveOrdersPerTable: z.number().int().min(1).max(50).optional(),
    minOrderAmountPaise: z.number().int().min(0).nullable().optional(),
  }).refine((b) => Object.keys(b).length > 0, { message: 'Nothing to update' });

  router.get(
    '/settings/printing',
    asyncHandler(async (req, res) => {
      const restaurant = await store.getRestaurant(req.staff!.restaurantId);
      if (!restaurant) throw notFound('Restaurant');
      res.json({
        printing: {
          ...printingSettingsOf(restaurant),
          receiptFooter: restaurant.receiptFooter,
          logoUrl: restaurant.logoUrl,
          gstin: restaurant.gstin,
          restaurantName: restaurant.name,
        },
      });
    }),
  );

  router.patch(
    '/settings/printing',
    requireRole('admin'),
    asyncHandler(async (req, res) => {
      const body = printingSchema.parse(req.body ?? {});
      const patch = { ...body };
      if (typeof patch.receiptHeader === 'string') patch.receiptHeader = patch.receiptHeader.trim() || null;
      if (typeof patch.receiptFooter === 'string') patch.receiptFooter = patch.receiptFooter.trim() || null;
      if (patch.minOrderAmountPaise === 0) patch.minOrderAmountPaise = null;
      const updated = await store.updateRestaurant(req.staff!.restaurantId, patch);
      if (!updated) throw notFound('Restaurant');
      res.json({
        printing: {
          ...printingSettingsOf(updated),
          receiptFooter: updated.receiptFooter,
          logoUrl: updated.logoUrl,
          gstin: updated.gstin,
          restaurantName: updated.name,
        },
      });
    }),
  );

  // Print register: har bill/KOT print server par log hota hai.
  // 1st print free, 2nd se reason mandatory, malik ki max limit ke baad
  // blocked — sirf admin override (reason ke saath) kar sakta hai.
  const printSchema = z.object({
    reason: z.string().min(3).max(200).optional(),
    override: z.boolean().optional(),
  });

  async function registerPrint(
    req: Request, kind: 'bill' | 'kot', refId: string, restaurantId: string,
  ) {
    const body = printSchema.parse(req.body ?? {});
    const restaurant = await store.getRestaurant(restaurantId);
    if (!restaurant) throw notFound('Restaurant');
    const max = printingSettingsOf(restaurant).maxBillPrints;
    const logs = await store.listPrintLogs(kind, refId);
    const nextNumber = logs.length + 1;
    if (nextNumber > 1 && !body.reason?.trim()) {
      throw new ApiError(400, 'REPRINT_REASON_REQUIRED',
        'Reprint ka reason zaroor do — customer ne manga, printer jam, bill kho gaya, ya other likho');
    }
    const isOverride = nextNumber > max;
    if (isOverride && !(body.override && req.staff!.role === 'admin')) {
      throw new ApiError(403, 'PRINT_LIMIT',
        `Print limit khatam — is ${kind === 'bill' ? 'bill' : 'KOT'} ke ${max} print ho chuke hain. Aur print sirf malik (admin) override se hoga.`);
    }
    const log = await store.recordPrint({
      restaurantId, kind, refId,
      reason: body.reason?.trim() || null,
      printedByStaffId: req.staff!.sub,
      printedByEmail: req.staff!.email,
      override: isOverride,
    });
    if (log.printNumber > 1) {
      await store.addAuditLog({
        restaurantId, actorStaffId: req.staff!.sub, actorEmail: req.staff!.email,
        actorRole: req.staff!.role, action: 'reprint', entityType: kind,
        entityId: refId, details: `${kind} print #${log.printNumber}`,
        reason: body.reason?.trim() || null,
      });
    }
    return { log, printCount: log.printNumber, maxPrints: max, isReprint: log.printNumber > 1 };
  }

  router.post(
    '/bills/:id/print',
    requireRole('waiter', 'cashier', 'admin'),
    asyncHandler(async (req, res) => {
      const bill = await store.getBill(req.params.id);
      if (!bill || bill.restaurantId !== req.staff!.restaurantId) throw notFound('Bill');
      res.json(await registerPrint(req, 'bill', bill.id, bill.restaurantId));
    }),
  );

  router.get(
    '/bills/:id/prints',
    requireRole('waiter', 'cashier', 'admin'),
    asyncHandler(async (req, res) => {
      const bill = await store.getBill(req.params.id);
      if (!bill || bill.restaurantId !== req.staff!.restaurantId) throw notFound('Bill');
      const logs = await store.listPrintLogs('bill', bill.id);
      const restaurant = await store.getRestaurant(bill.restaurantId);
      res.json({
        printCount: logs.length,
        maxPrints: restaurant ? printingSettingsOf(restaurant).maxBillPrints : 3,
        logs,
      });
    }),
  );

  router.post(
    '/orders/:id/print',
    requireRole('waiter', 'kitchen', 'cashier', 'admin'),
    asyncHandler(async (req, res) => {
      const order = await store.getOrder(req.params.id);
      if (!order || order.restaurantId !== req.staff!.restaurantId) throw notFound('Order');
      res.json(await registerPrint(req, 'kot', order.id, order.restaurantId));
    }),
  );

  // Onboarding guide PDF (restaurant admin only — waiter/kitchen ko nahi).
  router.get('/guide.pdf', requireRole('admin'), (_req, res) => sendGuidePdf(res));

  // --- SMS auto-verification settings (restaurant admin only) -------------
  // The webhook secret is shown ONLY here (admin login) — never to staff
  // roles, never in owner lists. Generated on first view.
  async function smsSettingsView(restaurantId: string) {
    let restaurant = await store.getRestaurant(restaurantId);
    if (!restaurant) throw notFound('Restaurant');
    if (!restaurant.smsWebhookToken) {
      restaurant =
        (await store.updateRestaurant(restaurant.id, {
          smsWebhookToken: randomBytes(24).toString('hex'),
        })) ?? restaurant;
    }
    const [lastEvidence] = await store.listPaymentSmsEvidence(restaurant.id, 1);
    return {
      webhookPath: `/webhooks/payment-sms/${restaurant.id}`,
      token: restaurant.smsWebhookToken,
      lastSmsAt: restaurant.lastSmsAt,
      lastSmsStatus: restaurant.lastSmsStatus,
      // Last-match status (existing evidence data se): kab aaya, match hua
      // ya nahi, kis bill se. Admin SMS card me dikhta hai.
      lastMatch: lastEvidence
        ? {
            receivedAt: lastEvidence.receivedAt,
            status: lastEvidence.status,
            amountPaise: lastEvidence.amountPaise,
            matchedBillId: lastEvidence.matchedBillId,
            bank: lastEvidence.bank,
            sender: lastEvidence.sender,
          }
        : null,
    };
  }

  router.get(
    '/settings/payment-sms',
    requireRole('admin'),
    asyncHandler(async (req, res) => {
      res.json({ sms: await smsSettingsView(req.staff!.restaurantId) });
    }),
  );

  router.post(
    '/settings/payment-sms/regenerate',
    requireRole('admin'),
    asyncHandler(async (req, res) => {
      const restaurant = await store.getRestaurant(req.staff!.restaurantId);
      if (!restaurant) throw notFound('Restaurant');
      await store.updateRestaurant(restaurant.id, {
        smsWebhookToken: randomBytes(24).toString('hex'),
      });
      res.json({ sms: await smsSettingsView(restaurant.id) });
    }),
  );

  // Parser test box: paste a sample SMS, see what would be extracted.
  // Confirms nothing, stores nothing.
  router.post(
    '/settings/payment-sms/parse-test',
    requireRole('admin'),
    asyncHandler(async (req, res) => {
      const body = z
        .object({ sender: z.string().max(64).optional().default(''), body: z.string().min(1).max(1000) })
        .parse(req.body ?? {});
      const parsed = parseCreditSms(body.sender, body.body);
      res.json({ parsed, isCredit: Boolean(parsed) });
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
      // Closed restaurant: existing tables keep working, but no NEW
      // session starts until admin reopens (Batch A).
      const existingSession = await store.getOpenSession(table.id);
      if (!existingSession) {
        const restaurant = await store.getRestaurant(table.restaurantId);
        if (restaurant && !restaurant.isOpen) {
          throw new ApiError(
            409,
            'RESTAURANT_CLOSED',
            'Restaurant abhi band hai — naya table open nahi hoga. Admin tab se restaurant open karo.',
          );
        }
      }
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

  // Reject waiting phone(s): pending list cleared, join window closed.
  router.post(
    '/sessions/:id/reject-device',
    requireRole('waiter', 'cashier', 'admin'),
    asyncHandler(async (req, res) => {
      const session = await resolveSession(req);
      const updated = await store.rejectDeviceJoin(session.id);
      if (!updated) throw conflict('Session is already closed');
      realtime.emitToRestaurant(session.restaurantId, 'device:rejected', {
        tableId: session.tableId,
        sessionId: session.id,
      });
      res.json({ session: publicSessionForStaff(updated) });
    }),
  );

  // Dubara-order request par staff ka faisla: Allow = order session me
  // judta hai (bill pending ho to bill clear tak hold), Reject = order
  // banta hi nahi. Kitchen decide nahi karta.
  router.post(
    '/order-requests/:id/:action(allow|reject)',
    requireRole('waiter', 'cashier', 'admin'),
    asyncHandler(async (req, res) => {
      const action = req.params.action as 'allow' | 'reject';
      const existing = await store.getPendingOrderRequest(req.params.id);
      if (!existing || existing.restaurantId !== req.staff!.restaurantId) {
        throw notFound('Order request');
      }
      let out;
      try {
        out = await store.decidePendingOrderRequest(existing.id, action, req.staff!.sub);
      } catch (err) {
        const code = (err as { code?: string }).code;
        if (code === 'REQUEST_DECIDED' || code === 'REQUEST_STALE' || code === 'ITEM_SOLD_OUT') {
          throw conflict((err as Error).message);
        }
        throw err;
      }
      await store.addAuditLog({
        restaurantId: req.staff!.restaurantId,
        actorStaffId: req.staff!.sub, actorEmail: req.staff!.email,
        actorRole: req.staff!.role,
        action: action === 'allow' ? 'order_request_allowed' : 'order_request_rejected',
        entityType: 'pending_order_request', entityId: out.request.id,
        details: `Table ${out.request.tableLabel} ka dubara order ${action === 'allow' ? 'allow' : 'reject'} kiya (${out.request.reason})`,
        reason: null,
      }).catch(() => undefined);
      realtime.emitToRestaurant(req.staff!.restaurantId, 'order-request:decided', {
        tableId: out.request.tableId,
        requestId: out.request.id,
        status: out.request.status,
        hold: out.request.status === 'approved' && !out.request.orderId,
      });
      if (out.order) {
        realtime.emitToRestaurant(req.staff!.restaurantId, 'order:created', publicOrder(out.order));
        realtime.emitToTable(out.request.tableId, 'order:created', publicOrder(out.order));
      }
      res.json({
        request: publicPendingRequest(out.request),
        order: out.order ? publicOrder(out.order) : null,
        session: publicSessionForStaff(out.session),
      });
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
        isVeg: body.dietType ? body.dietType === 'veg' : body.isVeg,
        dietType: body.dietType,
        variants: body.variants ?? [],
        addons: body.addons ?? [],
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

  // Sold-out one-tap: waiter/kitchen/malik — jo pehle dekhe wahi band kare,
  // guest ko turant sold-out dikhta hai (P0, 29 Dec 2026).
  router.patch(
    '/menu/:id/availability',
    requireRole('waiter', 'kitchen', 'admin'),
    asyncHandler(async (req, res) => {
      const body = availabilitySchema.parse(req.body);
      const existing = await store.getMenuItem(req.params.id);
      if (!existing || existing.restaurantId !== req.staff!.restaurantId) {
        throw notFound('Menu item');
      }
      const item = await store.setMenuItemAvailability(existing.id, body.isAvailable);
      await store.addAuditLog({
        restaurantId: req.staff!.restaurantId, actorStaffId: req.staff!.sub,
        actorEmail: req.staff!.email, actorRole: req.staff!.role,
        action: body.isAvailable ? 'item_available' : 'item_sold_out',
        entityType: 'menu_item', entityId: existing.id,
        details: existing.name, reason: null,
      });
      realtime.emitToRestaurant(req.staff!.restaurantId, 'menu:updated', { itemId: existing.id });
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
      if (target === 'cancelled' && !body.cancelReason) {
        throw badRequest('Cancel ka reason zaroor batao — bina reason order cancel nahi hoga.');
      }

      const updated = publicOrder(
        await store.updateOrderStatus(
          order.id,
          target,
          target === 'cancelled'
            ? { reason: body.cancelReason!, by: req.staff!.email ?? req.staff!.sub }
            : undefined,
        ),
      );
      realtime.emitToRestaurant(order.restaurantId, 'order:updated', updated);
      realtime.emitToTable(order.tableId, 'order:updated', updated);
      if (target === 'cancelled') {
        // Kitchen ko turant laal alert — khana banana band karein.
        realtime.emitToRestaurant(order.restaurantId, 'order:cancelled', updated);
        await store.addAuditLog({
          restaurantId: order.restaurantId, actorStaffId: req.staff!.sub,
          actorEmail: req.staff!.email, actorRole: req.staff!.role,
          action: 'order_cancel', entityType: 'order', entityId: order.id,
          details: order.items.map((i) => `${i.quantity}× ${i.name}`).join(', '),
          reason: body.cancelReason ?? null,
        });
      }
      if (target === 'ready') {
        // Waiter ko alert (toast + sound staff app me).
        realtime.emitToRestaurant(order.restaurantId, 'order:ready', updated);
      }
      res.json({ order: updated });
    }),
  );

  // --- Billing & payments --------------------------------------------------
  router.post(
    '/sessions/:id/bill',
    requireRole('waiter', 'cashier', 'admin'),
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
    requireRole('waiter', 'cashier', 'admin'),
    asyncHandler(async (req, res) => {
      const { method, utr } = payMethodSchema.parse(req.body ?? {});
      return confirmPayment(req, res, method, utr ?? null);
    }),
  );

  // Split bill: 2 hisse (staff side). Pehla hissa amount staff deta hai,
  // dusra = total - pehla. Dono hisse collect hone par bill paid + session
  // band. Customer payment screen par hisse dikhte hain, QR pending hisse
  // ke amount ka banta hai.
  router.post(
    '/bills/:id/split',
    requireRole('waiter', 'cashier', 'admin'),
    asyncHandler(async (req, res) => {
      const bill = await store.getBill(req.params.id);
      if (!bill || bill.restaurantId !== req.staff!.restaurantId) throw notFound('Bill');
      if (bill.status === 'paid') throw conflict('Bill already paid hai — split nahi ho sakta');
      const body = z
        .object({ firstAmountPaise: z.number().int().positive() })
        .parse(req.body ?? {});
      if (body.firstAmountPaise >= bill.totalPaise) {
        throw conflict('Pehla hissa total se kam rakho — dusra hissa bhi banna hai');
      }
      const splits = await store.createBillSplits(bill.id, [
        body.firstAmountPaise,
        bill.totalPaise - body.firstAmountPaise,
      ]);
      realtime.emitToRestaurant(bill.restaurantId, 'bill:split', { billId: bill.id, splits });
      const session = await store.getSession(bill.sessionId);
      if (session) realtime.emitToTable(session.tableId, 'bill:split', { billId: bill.id, splits });
      res.status(201).json({ bill, splits });
    }),
  );

  router.post(
    '/bills/:id/splits/:splitId/collect',
    requireRole('waiter', 'cashier', 'admin'),
    asyncHandler(async (req, res) => {
      const bill = await store.getBill(req.params.id);
      if (!bill || bill.restaurantId !== req.staff!.restaurantId) throw notFound('Bill');
      const { method } = payMethodSchema.parse(req.body ?? {});
      if (bill.status !== 'paid') {
        const restaurant = await store.getRestaurant(bill.restaurantId);
        if (restaurant) {
          const methods = paymentSettingsOf(restaurant);
          const allowed =
            method === 'upi' ? methods.acceptUpi && Boolean(methods.upiId)
            : method === 'cash' ? methods.acceptCash
            : methods.acceptCard;
          if (!allowed) {
            throw conflict(`${method.toUpperCase()} payment is restaurant me band hai — Admin settings me on karo ya dusra method chuno`);
          }
        }
      }
      const splits = await store.listBillSplits(bill.id);
      if (!splits.some((s) => s.id === req.params.splitId)) throw notFound('Hissa');
      const result = await store.payBillSplit(req.params.splitId, method, req.staff!.sub);
      if (!result) throw notFound('Hissa');
      const nextSplits = await store.listBillSplits(bill.id);
      realtime.emitToRestaurant(bill.restaurantId, 'bill:split', { billId: bill.id, splits: nextSplits });
      const session = await store.getSession(bill.sessionId);
      if (session) {
        realtime.emitToTable(session.tableId, 'bill:split', { billId: bill.id, splits: nextSplits });
        if (result.billPaid) {
          realtime.emitToTable(session.tableId, 'bill:paid', result.bill);
          realtime.emitToRestaurant(bill.restaurantId, 'bill:paid', result.bill);
        }
      }
      res.json({ bill: result.bill, splits: nextSplits, billPaid: result.billPaid });
    }),
  );

  // Pending UPI payment claims for the staff board (badge + list).
  router.get(
    '/payment-claims',
    requireRole('waiter', 'cashier', 'admin'),
    asyncHandler(async (req, res) => {
      const claims = await store.listPendingPaymentClaims(req.staff!.restaurantId);
      const [evidence, unpaid] = await Promise.all([
        store.listPaymentSmsEvidence(req.staff!.restaurantId, 10),
        store.listUnpaidBills(req.staff!.restaurantId),
      ]);
      res.json({
        // Bank SMS that could not auto-match: one-tap confirm targets are
        // the unpaid bills with the same amount.
        smsEvidence: evidence
          .filter((e) => e.status === 'evidence')
          .map((e) => ({
            id: e.id,
            amountPaise: e.amountPaise,
            utr: e.utr,
            bank: e.bank,
            sender: e.sender,
            receivedAt: e.receivedAt,
            possibleBills: unpaid
              .filter((u) => u.bill.totalPaise === e.amountPaise)
              .map((u) => ({
                billId: u.bill.id,
                tableLabel: u.tableLabel,
                claimPending: u.bill.paymentClaimStatus === 'pending',
              })),
          })),
        claims: claims.map((c) => ({
          billId: c.bill.id,
          sessionId: c.sessionId,
          tableLabel: c.tableLabel,
          amountPaise: c.bill.totalPaise,
          method: c.bill.claimedMethod ?? 'upi',
          utr: c.bill.paymentUtr,
          claimedAt: c.bill.claimedAt,
          rejectedCount: c.bill.paymentRejectedCount,
        })),
      });
    }),
  );

  // Staff could not see the money: reject the claim, guest is told politely
  // to re-check / pay at counter. Bill stays unpaid.
  router.post(
    '/bills/:id/payment-claim/reject',
    requireRole('waiter', 'cashier', 'admin'),
    asyncHandler(async (req, res) => {
      const { reason } = rejectClaimSchema.parse(req.body ?? {});
      const bill = await store.getBill(req.params.id);
      if (!bill || bill.restaurantId !== req.staff!.restaurantId) throw notFound('Bill');
      if (bill.status === 'paid') throw conflict('Bill is already paid');
      if (bill.paymentClaimStatus !== 'pending') {
        throw conflict('Is bill par koi pending payment claim nahi hai.');
      }
      const updated = await store.rejectPaymentClaim(bill.id, reason);
      const session = await store.getSession(bill.sessionId);
      const payload = {
        billId: updated.id,
        reason,
        rejectedCount: updated.paymentRejectedCount,
        amountPaise: updated.totalPaise,
      };
      realtime.emitToRestaurant(bill.restaurantId, 'payment:claim-rejected', payload);
      if (session) realtime.emitToTable(session.tableId, 'payment:claim-rejected', payload);
      res.json({ bill: updated });
    }),
  );

  router.post(
    '/bills/:id/pay-cash',
    requireRole('waiter', 'cashier', 'admin'),
    asyncHandler(async (req, res) => confirmPayment(req, res, 'cash')),
  );

  async function confirmPayment(
    req: Request,
    res: import('express').Response,
    method: 'upi' | 'cash' | 'card',
    utrInput: string | null = null,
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
      let utr: string | null = null;
      if (method === 'upi') {
        const raw = utrInput && utrInput.trim() ? utrInput : bill.paymentUtr;
        if (raw) {
          if (!isValidUtr(raw)) {
            throw badRequest('UTR 12 digit ka hona chahiye — guest ke UPI app wala reference number daalo.');
          }
          utr = normalizeUtr(raw);
        }
      }
      let result;
      try {
        result = await store.markBillPaid(bill.id, method, null, {
          utr,
          verifiedByStaffId: req.staff!.sub,
        });
      } catch (err) {
        const code = (err as { code?: string }).code;
        if (code === 'DUPLICATE_UTR') throw new ApiError(409, code, (err as Error).message);
        throw err;
      }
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
          logoUrl: restaurant?.logoUrl ?? null,
          receiptFooter: restaurant?.receiptFooter ?? null,
          gstin: restaurant?.gstin ?? null,
          fssai: restaurant?.fssai ?? null,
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
          logoUrl: restaurant?.logoUrl ?? null,
          receiptFooter: restaurant?.receiptFooter ?? null,
          gstin: restaurant?.gstin ?? null,
          fssai: restaurant?.fssai ?? null,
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

  // Malik dashboard + reports: sales over a date range (max 62 days).
  router.get(
    '/reports/sales',
    requireRole('cashier', 'admin'),
    asyncHandler(async (req, res) => {
      const today = istDateString(new Date());
      const to = typeof req.query.to === 'string' ? req.query.to : today;
      const from = typeof req.query.from === 'string' ? req.query.from : to;
      const ok = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d));
      if (!ok(from) || !ok(to) || from > to) throw conflict('from/to must be YYYY-MM-DD, from <= to');
      const days: string[] = [];
      for (let t = Date.parse(from); t <= Date.parse(to); t += 86_400_000) {
        days.push(new Date(t).toISOString().slice(0, 10));
        if (days.length > 62) throw conflict('Range zyada bada hai — max 62 din');
      }
      const daily = await Promise.all(
        days.map((d) => store.daySummary(req.staff!.restaurantId, d)),
      );
      const sum = (fn: (d: (typeof daily)[number]) => number) =>
        daily.reduce((a, d) => a + fn(d), 0);
      const itemMap = new Map<string, { name: string; quantity: number; revenuePaise: number }>();
      for (const d of daily) for (const i of d.items) {
        const e = itemMap.get(i.name) ?? { name: i.name, quantity: 0, revenuePaise: 0 };
        e.quantity += i.quantity; e.revenuePaise += i.revenuePaise;
        itemMap.set(i.name, e);
      }
      res.json({
        from, to,
        totals: {
          revenuePaise: sum((d) => d.revenuePaise),
          billsPaid: sum((d) => d.billsPaid),
          ordersPlaced: sum((d) => d.ordersPlaced),
          cashPaise: sum((d) => d.cashPaise), upiPaise: sum((d) => d.upiPaise),
          cardPaise: sum((d) => d.cardPaise), onlinePaise: sum((d) => d.onlinePaise),
          gstPaise: sum((d) => d.cgstPaise + d.sgstPaise),
        },
        daily: daily.map((d) => ({
          date: d.date, revenuePaise: d.revenuePaise,
          billsPaid: d.billsPaid, ordersPlaced: d.ordersPlaced,
        })),
        topItems: [...itemMap.values()]
          .sort((a, b) => b.quantity - a.quantity || b.revenuePaise - a.revenuePaise)
          .slice(0, 5),
        cancelledOrders: daily.flatMap((d) =>
          d.cancelledOrders.map((o) => ({ ...o, date: d.date }))),
        reprints: {
          count: sum((d) => d.reprints?.count ?? 0),
          billCount: sum((d) => d.reprints?.billCount ?? 0),
          kotCount: sum((d) => d.reprints?.kotCount ?? 0),
          reasons: Object.entries(
            daily.flatMap((d) => d.reprints?.reasons ?? [])
              .reduce((acc: Record<string, number>, r) => ({ ...acc, [r.reason]: (acc[r.reason] ?? 0) + r.count }), {}),
          ).map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count),
        },
      });
    }),
  );

  return router;
}
