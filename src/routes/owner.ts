import { Router } from 'express';
import { z } from 'zod';
import { hashPassword, requireOwner, safeEqual, signOwnerToken } from '../auth/auth';
import type { Config } from '../config';
import { istDateString } from '../domain/daySummary';
import { isValidUpiId, paymentSettingsOf } from '../domain/payments';
import { addOneMonth, subscriptionView } from '../domain/subscription';
import { ApiError, asyncHandler, badRequest, conflict, notFound, unauthorized } from '../errors';
import { ipAndEmail, rateLimit } from '../middleware/rateLimit';
import { sendGuidePdf } from '../guide';
import { printingSettingsOf } from '../domain/printing';
import { resetDemoData } from '../seed';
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
    // Owner can also fix payment settings if a restaurant asks for help.
    upiId: z.string().max(120).nullable().optional(),
    acceptUpi: z.boolean().optional(),
    acceptCash: z.boolean().optional(),
    acceptCard: z.boolean().optional(),
    // Profile fixes from the owner detail view (timing / open-closed).
    isOpen: z.boolean().optional(),
    openingHoursNote: z.string().max(120).nullable().optional(),
    // Monthly subscription (owner-managed; pricing TBD by Karan).
    subscriptionAmountPaise: z.number().int().min(0).nullable().optional(),
    subscriptionStatus: z.enum(['trial', 'active', 'expired', 'paused']).optional(),
    subscriptionStartDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
    subscriptionRenewalDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
    // Printing + order-limit settings — owner view/edit bhi kar sakta hai.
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
  })
  .refine((body) => Object.keys(body).length > 0, { message: 'Nothing to update' });

const resetPasswordSchema = z.object({
  /** Defaults to the restaurant's first admin when omitted. */
  email: z.string().email().optional(),
  newPassword: z.string().min(8).max(200),
});

const markPaidSchema = z.object({
  /** YYYY-MM-DD; defaults to today (IST). */
  paidDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  /** e.g. "UPI", "cash", txn note. */
  methodNote: z.string().min(1).max(120).optional(),
  /** Next renewal; defaults to one month after the later of paid/renewal. */
  renewalDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

const createStaffSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8).max(200),
  role: z.enum(['admin', 'waiter', 'kitchen', 'cashier']),
});

/* ---------- dashboard aggregates (29 Dec 2026 proper control panel) ----------
   Everything below is computed from store.daySummary loops — no new
   tables, no invented numbers. Ranges are capped so a fat-fingered
   query can never fan out into thousands of day summaries. */

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 24 * 60 * 60 * 1000;

function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00.000Z`) + days * DAY_MS)
    .toISOString()
    .slice(0, 10);
}

/** Inclusive list of YYYY-MM-DD from `from` to `to` (assumes from <= to). */
function datesBetween(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

interface SalesTotals {
  ordersPlaced: number;
  billsPaid: number;
  revenuePaise: number;
  upiPaise: number;
  upiBills: number;
  cashPaise: number;
  cashBills: number;
  cardPaise: number;
  cardBills: number;
  onlinePaise: number;
  onlineBills: number;
  cancelledCount: number;
}

const emptyTotals = (): SalesTotals => ({
  ordersPlaced: 0,
  billsPaid: 0,
  revenuePaise: 0,
  upiPaise: 0,
  upiBills: 0,
  cashPaise: 0,
  cashBills: 0,
  cardPaise: 0,
  cardBills: 0,
  onlinePaise: 0,
  onlineBills: 0,
  cancelledCount: 0,
});

type DaySummaryLike = Awaited<ReturnType<Store['daySummary']>>;

function addSummary(totals: SalesTotals, s: DaySummaryLike): void {
  totals.ordersPlaced += s.ordersPlaced;
  totals.billsPaid += s.billsPaid;
  totals.revenuePaise += s.revenuePaise;
  totals.upiPaise += s.upiPaise;
  totals.upiBills += s.upiBills;
  totals.cashPaise += s.cashPaise;
  totals.cashBills += s.cashBills;
  totals.cardPaise += s.cardPaise;
  totals.cardBills += s.cardBills;
  totals.onlinePaise += s.onlinePaise;
  totals.onlineBills += s.onlineBills;
  totals.cancelledCount += s.cancelledOrders.length;
}

/** Never let the SMS webhook secret leave the server — 'set' or null. */
function maskRestaurant<T extends { smsWebhookToken: string | null }>(r: T): T {
  return { ...r, smsWebhookToken: r.smsWebhookToken ? 'set' : null };
}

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

  // Overview tab: every restaurant's today + this month + last 7 days,
  // subscription dues and recent activity, in one call.
  router.get(
    '/overview',
    asyncHandler(async (_req, res) => {
      const today = istDateString(new Date());
      const monthFrom = `${today.slice(0, 7)}-01`;
      const last7 = datesBetween(addDays(today, -6), today);
      // One pass over the union of dates we need (month-to-date ∪ last 7).
      const needed = [...new Set([...datesBetween(monthFrom, today), ...last7])].sort();
      const restaurants = await store.listRestaurants();

      const perRestaurant = await Promise.all(
        restaurants.map(async (restaurant) => {
          const summaries = new Map<string, DaySummaryLike>();
          for (const date of needed) {
            summaries.set(date, await store.daySummary(restaurant.id, date));
          }
          const todaySummary = summaries.get(today)!;
          const month = emptyTotals();
          for (const date of datesBetween(monthFrom, today)) {
            addSummary(month, summaries.get(date)!);
          }
          return { restaurant, summaries, todaySummary, month };
        }),
      );

      const todayTotals = emptyTotals();
      const monthTotals = emptyTotals();
      for (const row of perRestaurant) {
        addSummary(todayTotals, row.todaySummary);
        for (const key of Object.keys(monthTotals) as Array<keyof SalesTotals>) {
          monthTotals[key] += row.month[key];
        }
      }

      const last7Days = last7.map((date) => {
        const totals = emptyTotals();
        for (const row of perRestaurant) addSummary(totals, row.summaries.get(date)!);
        return { date, revenuePaise: totals.revenuePaise, ordersPlaced: totals.ordersPlaced };
      });

      const dues = perRestaurant
        .map(({ restaurant }) => ({ restaurant, sub: subscriptionView(restaurant, today) }))
        .filter(({ sub }) => sub.warning)
        .sort((a, b) => (a.sub.daysLeft ?? 999) - (b.sub.daysLeft ?? 999))
        .map(({ restaurant, sub }) => ({
          id: restaurant.id,
          name: restaurant.name,
          isActive: restaurant.isActive,
          amountPaise: sub.amountPaise,
          status: sub.status,
          renewalDate: sub.renewalDate,
          daysLeft: sub.daysLeft,
          lastPaidDate: sub.lastPaidDate,
        }));

      // Recent activity = only facts we actually store: subscription
      // payments recorded by the owner + today's sale per restaurant.
      const recentPayments = perRestaurant
        .filter(({ restaurant }) => restaurant.subscriptionLastPaidDate)
        .map(({ restaurant }) => ({
          id: restaurant.id,
          name: restaurant.name,
          paidDate: restaurant.subscriptionLastPaidDate,
          method: restaurant.subscriptionLastPaidMethod,
          amountPaise: restaurant.subscriptionAmountPaise,
        }))
        .sort((a, b) => (b.paidDate! < a.paidDate! ? -1 : 1))
        .slice(0, 5);

      res.json({
        date: today,
        month: { from: monthFrom, to: today },
        counts: {
          total: restaurants.length,
          active: restaurants.filter((r) => r.isActive).length,
          disabled: restaurants.filter((r) => !r.isActive).length,
          closedNow: restaurants.filter((r) => r.isActive && r.isOpen === false).length,
          trial: restaurants.filter(
            (r) => r.planStatus === 'trial' || r.subscriptionStatus === 'trial',
          ).length,
        },
        today: todayTotals,
        monthTotals,
        last7Days,
        dues,
        recentPayments,
        todayByRestaurant: perRestaurant
          .map(({ restaurant, todaySummary, month }) => ({
            id: restaurant.id,
            name: restaurant.name,
            isActive: restaurant.isActive,
            isOpen: restaurant.isOpen,
            ordersPlaced: todaySummary.ordersPlaced,
            billsPaid: todaySummary.billsPaid,
            revenuePaise: todaySummary.revenuePaise,
            monthRevenuePaise: month.revenuePaise,
            monthOrdersPlaced: month.ordersPlaced,
          }))
          .sort((a, b) => b.revenuePaise - a.revenuePaise),
      });
    }),
  );

  // Sales tab: arbitrary range (max 62 days), per-restaurant breakdown,
  // method split, cancelled orders with reasons.
  router.get(
    '/sales',
    asyncHandler(async (req, res) => {
      const today = istDateString(new Date());
      const from = typeof req.query.from === 'string' ? req.query.from : addDays(today, -6);
      const to = typeof req.query.to === 'string' ? req.query.to : today;
      if (!DATE_RE.test(from) || !DATE_RE.test(to)) {
        throw badRequest('Date format YYYY-MM-DD rakho');
      }
      if (from > to) throw badRequest('From date, To date se pehle honi chahiye');
      const dates = datesBetween(from, to);
      if (dates.length > 62) {
        throw badRequest('Ek baar me zyada se zyada 62 din ki sale dekh sakte ho');
      }
      const restaurants = await store.listRestaurants();
      const totals = emptyTotals();
      const daily = dates.map((date) => ({ date, revenuePaise: 0, ordersPlaced: 0 }));
      const cancelled: Array<Record<string, unknown>> = [];

      const rows = await Promise.all(
        restaurants.map(async (restaurant) => {
          const row = emptyTotals();
          for (let i = 0; i < dates.length; i += 1) {
            const summary = await store.daySummary(restaurant.id, dates[i]);
            addSummary(row, summary);
            daily[i].revenuePaise += summary.revenuePaise;
            daily[i].ordersPlaced += summary.ordersPlaced;
            for (const c of summary.cancelledOrders) {
              cancelled.push({
                restaurantId: restaurant.id,
                restaurantName: restaurant.name,
                date: dates[i],
                reason: c.reason,
                cancelledBy: c.cancelledBy,
                itemsLabel: c.itemsLabel,
                totalPaise: c.totalPaise,
              });
            }
          }
          for (const key of Object.keys(totals) as Array<keyof SalesTotals>) {
            totals[key] += row[key];
          }
          return {
            id: restaurant.id,
            name: restaurant.name,
            isActive: restaurant.isActive,
            ...row,
            avgBillPaise: row.billsPaid ? Math.round(row.revenuePaise / row.billsPaid) : 0,
          };
        }),
      );
      cancelled.sort((a, b) => String(b.date).localeCompare(String(a.date)));

      res.json({
        from,
        to,
        days: dates.length,
        totals: {
          ...totals,
          avgBillPaise: totals.billsPaid
            ? Math.round(totals.revenuePaise / totals.billsPaid)
            : 0,
        },
        restaurants: rows.sort((a, b) => b.revenuePaise - a.revenuePaise),
        daily,
        cancelled: cancelled.slice(0, 200),
        cancelledTruncated: cancelled.length > 200,
      });
    }),
  );

  // Settings tab: honest system facts. The owner password lives in the
  // server environment (Render), so there is deliberately no fake
  // "change password" form here — only where to change it.
  router.get(
    '/settings',
    asyncHandler(async (req, res) => {
      const restaurants = await store.listRestaurants();
      const demo = restaurants.find((r) => r.name === 'Demo Restaurant') ?? null;
      res.json({
        ownerEmail: req.owner!.email,
        passwordSource: 'env',
        defaults: { gstRateBps: 500, language: 'en' },
        demo: demo
          ? { id: demo.id, name: demo.name, isActive: demo.isActive, isOpen: demo.isOpen }
          : null,
        system: {
          database: config.databaseUrl ? 'postgres' : 'memory',
          seedDemo: config.seedDemo,
          nodeEnv: config.nodeEnv,
          razorpayConfigured: Boolean(config.razorpay.keyId && config.razorpay.keySecret),
          ownerConfigured: Boolean(config.ownerEmail && config.ownerPassword),
        },
        // Guide PDF app ke andar se download hota hai (owner/admin only,
        // docs/TableTurn-Onboarding-Guide.md se request par banta hai).
        guide: { available: true, path: '/owner/api/guide.pdf' },
      });
    }),
  );

  // Onboarding guide PDF download (owner only — router.use(requireOwner)).
  router.get('/guide.pdf', (_req, res) => sendGuidePdf(res));

  // Demo data reset (owner only, typed confirm). Sirf demo restaurant —
  // id client se nahi aata, demo admin login se resolve hota hai, isliye
  // galti se bhi koi real restaurant reset nahi ho sakta.
  router.post(
    '/demo/reset',
    asyncHandler(async (req, res) => {
      const body = z.object({ confirm: z.string() }).parse(req.body ?? {});
      if (body.confirm !== 'RESET') {
        throw badRequest('Confirm karne ke liye RESET type karo');
      }
      const result = await resetDemoData(store);
      if (!result) throw notFound('Demo restaurant');
      res.json({ reset: true, ...result });
    }),
  );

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
            smsWebhookToken: restaurant.smsWebhookToken ? 'set' : null,
            subscription: subscriptionView(restaurant, date),
            tableCount: tables.length,
            staffCount: staff.length,
            menuCount: menu.length,
            today: {
              date,
              ordersPlaced: summary.ordersPlaced,
              billsPaid: summary.billsPaid,
              revenuePaise: summary.revenuePaise,
              upiPaise: summary.upiPaise,
              cashPaise: summary.cashPaise,
              cardPaise: summary.cardPaise,
              onlinePaise: summary.onlinePaise,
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
        restaurant: maskRestaurant(restaurant),
        tables,
        admin: { id: admin.id, email: admin.email, role: admin.role },
      });
    }),
  );

  router.patch(
    '/restaurants/:id',
    asyncHandler(async (req, res) => {
      const body = patchRestaurantSchema.parse(req.body);
      const existing = await store.getRestaurant(req.params.id);
      if (!existing) throw notFound('Restaurant');
      const next = { ...paymentSettingsOf(existing), ...body };
      if (typeof next.upiId === 'string') next.upiId = next.upiId.trim() || null;
      if (next.upiId && !isValidUpiId(next.upiId)) throw badRequest('UPI ID format sahi nahi hai');
      if (next.acceptUpi && !next.upiId) throw badRequest('UPI on karne ke liye UPI ID chahiye');
      const restaurant = await store.updateRestaurant(req.params.id, body);
      if (!restaurant) throw notFound('Restaurant');
      res.json({
        restaurant: maskRestaurant(restaurant),
        subscription: subscriptionView(restaurant),
      });
    }),
  );

  // Detail view for one restaurant: profile, counts, today + month
  // sales, payment settings, SMS-auto status (token value NEVER leaves
  // the server — only whether one is set), subscription, staff list.
  router.get(
    '/restaurants/:id',
    asyncHandler(async (req, res) => {
      const restaurant = await store.getRestaurant(req.params.id);
      if (!restaurant) throw notFound('Restaurant');
      const today = istDateString(new Date());
      const monthFrom = `${today.slice(0, 7)}-01`;
      const [tables, staff, menu] = await Promise.all([
        store.listTables(restaurant.id),
        store.listStaff(restaurant.id),
        store.listMenu(restaurant.id),
      ]);
      const month = emptyTotals();
      let todaySummary: DaySummaryLike | null = null;
      for (const date of datesBetween(monthFrom, today)) {
        const summary = await store.daySummary(restaurant.id, date);
        addSummary(month, summary);
        if (date === today) todaySummary = summary;
      }
      res.json({
        restaurant: maskRestaurant(restaurant),
        subscription: subscriptionView(restaurant, today),
        payment: paymentSettingsOf(restaurant),
        printing: printingSettingsOf(restaurant),
        sms: {
          tokenSet: Boolean(restaurant.smsWebhookToken),
          lastSmsAt: restaurant.lastSmsAt,
          lastSmsStatus: restaurant.lastSmsStatus,
        },
        counts: { tables: tables.length, menu: menu.length, staff: staff.length },
        today: {
          date: today,
          ordersPlaced: todaySummary!.ordersPlaced,
          billsPaid: todaySummary!.billsPaid,
          revenuePaise: todaySummary!.revenuePaise,
          upiPaise: todaySummary!.upiPaise,
          upiBills: todaySummary!.upiBills,
          cashPaise: todaySummary!.cashPaise,
          cashBills: todaySummary!.cashBills,
          cardPaise: todaySummary!.cardPaise,
          cardBills: todaySummary!.cardBills,
          onlinePaise: todaySummary!.onlinePaise,
          onlineBills: todaySummary!.onlineBills,
          cancelledCount: todaySummary!.cancelledOrders.length,
        },
        month: { from: monthFrom, to: today, ...month },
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

  // Mark subscription paid manually (owner records UPI/cash received
  // outside TableTurn). Sets status active + next renewal (+1 month).
  router.post(
    '/restaurants/:id/subscription/mark-paid',
    asyncHandler(async (req, res) => {
      const body = markPaidSchema.parse(req.body ?? {});
      const restaurant = await store.getRestaurant(req.params.id);
      if (!restaurant) throw notFound('Restaurant');
      const paidDate = body.paidDate ?? istDateString(new Date());
      const base =
        restaurant.subscriptionRenewalDate &&
        restaurant.subscriptionRenewalDate > paidDate
          ? restaurant.subscriptionRenewalDate
          : paidDate;
      const updated = await store.updateRestaurant(restaurant.id, {
        subscriptionStatus: 'active',
        subscriptionStartDate: restaurant.subscriptionStartDate ?? paidDate,
        subscriptionLastPaidDate: paidDate,
        subscriptionLastPaidMethod: body.methodNote ?? null,
        subscriptionRenewalDate: body.renewalDate ?? addOneMonth(base),
      });
      if (!updated) throw notFound('Restaurant');
      res.json({ restaurant: maskRestaurant(updated), subscription: subscriptionView(updated) });
    }),
  );

  // Owner table add (single ya bulk 1-20) — malik ke alawa Karan bhi.
  router.post(
    '/restaurants/:id/tables',
    asyncHandler(async (req, res) => {
      const restaurant = await store.getRestaurant(req.params.id);
      if (!restaurant) throw notFound('Restaurant');
      const body = z.object({
        label: z.string().trim().min(1).max(40).optional(),
        count: z.number().int().min(1).max(20).optional(),
        capacity: z.number().int().min(1).max(100).nullable().optional(),
        section: z.string().trim().max(40).nullable().optional(),
      }).parse(req.body ?? {});
      if (body.label && !body.count) {
        const table = await store.createTable(restaurant.id, body.label, {
          capacity: body.capacity ?? null, section: body.section?.trim() || null,
        });
        return res.status(201).json({ tables: [table] });
      }
      const count = body.count ?? 1;
      const labels = new Set(
        (await store.listTables(restaurant.id)).map((t) => t.label.toLowerCase()),
      );
      const created = [];
      let n = 1;
      while (created.length < count) {
        const label = `T${n}`;
        n += 1;
        if (labels.has(label.toLowerCase())) continue;
        labels.add(label.toLowerCase());
        created.push(await store.createTable(restaurant.id, label, {
          capacity: body.capacity ?? null, section: body.section?.trim() || null,
        }));
      }
      return res.status(201).json({ tables: created });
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
