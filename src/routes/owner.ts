import { Router } from 'express';
import { z } from 'zod';
import { hashPassword, requireOwner, safeEqual, signOwnerToken } from '../auth/auth';
import type { Config } from '../config';
import { istDateString } from '../domain/daySummary';
import { ApiError, asyncHandler, conflict, notFound, unauthorized } from '../errors';
import { ipAndEmail, rateLimit } from '../middleware/rateLimit';
import type { Store } from '../store/store';

/**
 * Owner (super-admin) dashboard API — Karan only.
 *
 * Login credentials come from the environment (OWNER_EMAIL +
 * OWNER_PASSWORD), never from code or the database, so no demo/default
 * password can ever open this. When the env vars are unset, login is
 * disabled with a clear 503 instead of falling back to anything.
 * Staff tokens are rejected here (kind check in auth), and owner tokens
 * are rejected by staff routes.
 */

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1).max(200),
});

const createRestaurantSchema = z.object({
  name: z.string().min(1).max(120),
  /** GST in basis points: 500 = 5%, 0 = no GST line. */
  gstRateBps: z.number().int().min(0).max(2800).default(500),
  tableCount: z.number().int().min(1).max(200).default(6),
  adminEmail: z.string().email(),
  adminPassword: z.string().min(8).max(200),
  planStatus: z.string().min(1).max(40).default('trial'),
});

const patchRestaurantSchema = z
  .object({
    name: z.string().min(1).max(120).optional(),
    gstRateBps: z.number().int().min(0).max(2800).optional(),
    isActive: z.boolean().optional(),
    planStatus: z.string().min(1).max(40).optional(),
  })
  .refine((body) => Object.keys(body).length > 0, { message: 'Nothing to update' });

const resetPasswordSchema = z.object({
  /** Defaults to the restaurant's first admin when omitted. */
  email: z.string().email().optional(),
  newPassword: z.string().min(8).max(200),
});

const createStaffSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8).max(200),
  role: z.enum(['admin', 'waiter', 'kitchen', 'cashier']),
});

export function ownerRouter(store: Store, config: Config): Router {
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
      if (!config.ownerEmail || !config.ownerPassword) {
        throw new ApiError(
          503,
          'OWNER_NOT_CONFIGURED',
          'Owner login is not configured. Set OWNER_EMAIL and OWNER_PASSWORD in the server environment.',
        );
      }
      const body = loginSchema.parse(req.body);
      const emailOk = safeEqual(body.email.toLowerCase(), config.ownerEmail);
      const passwordOk = safeEqual(body.password, config.ownerPassword);
      if (!emailOk || !passwordOk) throw unauthorized('Invalid email or password');
      res.json({ token: signOwnerToken(config, config.ownerEmail), email: config.ownerEmail });
    }),
  );

  router.use(requireOwner(config));

  router.get('/me', (req, res) => {
    res.json({ email: req.owner!.email });
  });

  // All restaurants with live counts + today's sales (IST).
  router.get(
    '/restaurants',
    asyncHandler(async (req, res) => {
      const date =
        typeof req.query.date === 'string' ? req.query.date : istDateString(new Date());
      const restaurants = await store.listRestaurants();
      const enriched = await Promise.all(
        restaurants.map(async (restaurant) => {
          const [tables, staff, menu, summary] = await Promise.all([
            store.listTables(restaurant.id),
            store.listStaff(restaurant.id),
            store.listMenu(restaurant.id),
            store.daySummary(restaurant.id, date),
          ]);
          return {
            ...restaurant,
            tableCount: tables.length,
            staffCount: staff.length,
            menuCount: menu.length,
            today: {
              date,
              ordersPlaced: summary.ordersPlaced,
              billsPaid: summary.billsPaid,
              revenuePaise: summary.revenuePaise,
            },
          };
        }),
      );
      res.json({ restaurants: enriched, date });
    }),
  );

  // Onboard a restaurant: restaurant + tables (T1..Tn with QR tokens) +
  // its first admin login, in one step. The admin password is hashed and
  // never echoed back.
  router.post(
    '/restaurants',
    asyncHandler(async (req, res) => {
      const body = createRestaurantSchema.parse(req.body);
      const existing = await store.getStaffByEmail(body.adminEmail);
      if (existing) throw conflict('That admin email is already in use');
      const restaurant = await store.createRestaurant(body.name, body.gstRateBps, body.planStatus);
      const tables = [];
      for (let i = 1; i <= body.tableCount; i += 1) {
        const table = await store.createTable(restaurant.id, `T${i}`);
        tables.push({ id: table.id, label: table.label, qrToken: table.qrToken });
      }
      const admin = await store.createStaff(
        restaurant.id,
        body.adminEmail,
        await hashPassword(body.adminPassword),
        'admin',
      );
      res.status(201).json({
        restaurant,
        tables,
        admin: { id: admin.id, email: admin.email, role: admin.role },
      });
    }),
  );

  router.patch(
    '/restaurants/:id',
    asyncHandler(async (req, res) => {
      const body = patchRestaurantSchema.parse(req.body);
      const restaurant = await store.updateRestaurant(req.params.id, body);
      if (!restaurant) throw notFound('Restaurant');
      res.json({ restaurant });
    }),
  );

  router.get(
    '/restaurants/:id',
    asyncHandler(async (req, res) => {
      const restaurant = await store.getRestaurant(req.params.id);
      if (!restaurant) throw notFound('Restaurant');
      const [tables, staff, menu] = await Promise.all([
        store.listTables(restaurant.id),
        store.listStaff(restaurant.id),
        store.listMenu(restaurant.id),
      ]);
      res.json({
        restaurant,
        tables,
        staff: staff.map((s) => ({ id: s.id, email: s.email, role: s.role })),
        menuCount: menu.length,
      });
    }),
  );

  router.get(
    '/restaurants/:id/summary',
    asyncHandler(async (req, res) => {
      const restaurant = await store.getRestaurant(req.params.id);
      if (!restaurant) throw notFound('Restaurant');
      const date =
        typeof req.query.date === 'string' ? req.query.date : istDateString(new Date());
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw conflict('date must be YYYY-MM-DD');
      res.json({ summary: await store.daySummary(restaurant.id, date) });
    }),
  );

  // Add a staff login (waiter/kitchen/cashier/admin) to a restaurant.
  router.post(
    '/restaurants/:id/staff',
    asyncHandler(async (req, res) => {
      const restaurant = await store.getRestaurant(req.params.id);
      if (!restaurant) throw notFound('Restaurant');
      const body = createStaffSchema.parse(req.body);
      const existing = await store.getStaffByEmail(body.email);
      if (existing) throw conflict('That email is already in use');
      const staff = await store.createStaff(
        restaurant.id,
        body.email,
        await hashPassword(body.password),
        body.role,
      );
      res.status(201).json({ staff: { id: staff.id, email: staff.email, role: staff.role } });
    }),
  );

  // Reset a staff password (restaurant forgot it / staff left).
  router.post(
    '/restaurants/:id/reset-password',
    asyncHandler(async (req, res) => {
      const restaurant = await store.getRestaurant(req.params.id);
      if (!restaurant) throw notFound('Restaurant');
      const body = resetPasswordSchema.parse(req.body);
      const staffList = await store.listStaff(restaurant.id);
      const target = body.email
        ? staffList.find((s) => s.email === body.email!.toLowerCase())
        : staffList.find((s) => s.role === 'admin');
      if (!target) throw notFound('Staff user');
      await store.updateStaffPassword(target.id, await hashPassword(body.newPassword));
      res.json({ email: target.email, role: target.role, reset: true });
    }),
  );

  return router;
}
