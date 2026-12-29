import { Router, type Request } from 'express';
import { z } from 'zod';
import { hashPassword, requireAuth, requireRole, signStaffToken, verifyPassword } from '../auth/auth';
import type { Config } from '../config';
import { discountAmountPaise, equalSplitAmounts } from '../domain/billing';
import { istDateString } from '../domain/daySummary';
import { resolveOrderItems } from '../domain/orderItems';
import { MENU_CSV_TEMPLATE, parseMenuCsv } from '../domain/p0';
import { publicOrder, publicSessionForStaff } from '../domain/sessionAccess';
import type { Bill, PaymentMethod } from '../domain/types';
import { ApiError, asyncHandler, badRequest, conflict, forbidden, notFound, unauthorized } from '../errors';
import { rateLimit } from '../middleware/rateLimit';
import type { Realtime } from '../realtime/socket';
import type { Store } from '../store/store';

/**
 * P0 final completeness (29 Dec 2026, research file working-model-features):
 * staff PIN login/approval, discount/void/NC, partial + equal split,
 * takeaway token, table transfer, guest calls, CSV menu import,
 * billing settings (FSSAI/packaging/round-off/service-charge),
 * reports screens, day-close Z + lock, audit log.
 * Mounted inside staffRouter BEFORE its requireAuth so PIN login is public;
 * this router applies requireAuth itself after the public PIN routes.
 */

const pinSchema = z.string().regex(/^\d{4}$/, 'PIN 4 digit ka hona chahiye');
const reasonSchema = z.string().trim().min(3, 'Reason zaroor likho').max(200);
const orderLineSchema = z.object({
  menuItemId: z.string().min(1),
  quantity: z.number().int().min(1).max(50),
  note: z.string().max(200).nullable().optional(),
  variantId: z.string().max(80).nullable().optional(),
  addonIds: z.array(z.string().max(80)).max(20).optional(),
});

export function staffP0Router(store: Store, config: Config, realtime: Realtime): Router {
  const router = Router();

  async function audit(
    req: Request,
    action: string,
    entityType: string,
    entityId: string | null,
    details: string | null,
    reason: string | null = null,
  ) {
    await store.addAuditLog({
      restaurantId: req.staff!.restaurantId,
      actorStaffId: req.staff!.sub,
      actorEmail: req.staff!.email,
      actorRole: req.staff!.role,
      action,
      entityType,
      entityId,
      details,
      reason,
    });
  }

  /**
   * Malik PIN approval — ek hi system discount-limit/void/refund/NC ke liye.
   * Malik (admin) khud kare to PIN nahi chahiye (reason phir bhi mandatory);
   * staff kare to kisi admin ka sahi PIN chahiye. Admin ne PIN set hi nahi
   * kiya to staff ko saaf message milta hai, chup-chaap allow kabhi nahi.
   */
  async function requireMalikApproval(
    req: Request,
    approverPin: string | undefined,
  ): Promise<string | null> {
    if (req.staff!.role === 'admin') return req.staff!.sub;
    const members = await store.listStaff(req.staff!.restaurantId);
    const admins = members.filter((m) => m.role === 'admin');
    if (!admins.some((m) => m.pinHash)) {
      throw new ApiError(
        403,
        'MALIK_PIN_NOT_SET',
        'Malik ne abhi apna approval PIN set nahi kiya hai — malik login se Admin > Staff me PIN set karo, phir ye kaam hoga.',
      );
    }
    if (!approverPin) {
      throw new ApiError(
        403,
        'MALIK_PIN_REQUIRED',
        'Iske liye malik ka PIN chahiye — malik se PIN dalwao.',
      );
    }
    for (const admin of admins) {
      if (admin.pinHash && (await verifyPassword(approverPin, admin.pinHash))) {
        return admin.id;
      }
    }
    throw new ApiError(403, 'MALIK_PIN_INVALID', 'Malik PIN galat hai.');
  }

  async function resolveBill(req: Request): Promise<Bill> {
    const bill = await store.getBill(req.params.id);
    if (!bill || bill.restaurantId !== req.staff!.restaurantId) throw notFound('Bill');
    return bill;
  }

  /** Band din (day-close ho chuka) ke bill edit nahi hote. */
  async function assertBillEditable(bill: Bill) {
    const date = istDateString(bill.createdAt);
    const close = await store.getDayClose(bill.restaurantId, date);
    if (close) {
      throw new ApiError(
        409,
        'DAY_LOCKED',
        `${date} ka din band (Z report) ho chuka hai — us din ke bill ab edit nahi honge.`,
      );
    }
  }

  /* ---------------- Staff PIN login (fast switch) ---------------- */

  router.post(
    '/auth/pin-login',
    rateLimit({
      windowMs: 15 * 60_000,
      max: 8,
      keyFn: (req) =>
        `${req.ip || 'unknown'}:${(req.body as { staffId?: string; email?: string })?.staffId || (req.body as { email?: string })?.email || ''}`,
      message: 'Bahut baar galat PIN try hua — 15 minute ruko ya password se login karo.',
    }),
    asyncHandler(async (req, res) => {
      const body = z
        .object({
          staffId: z.string().min(1).optional(),
          email: z.string().email().optional(),
          pin: pinSchema,
        })
        .refine((b) => b.staffId || b.email, { message: 'staffId ya email chahiye' })
        .parse(req.body ?? {});
      const user = body.staffId
        ? await store.getStaffById(body.staffId)
        : await store.getStaffByEmail(body.email!);
      if (!user || !user.pinHash || !(await verifyPassword(body.pin, user.pinHash))) {
        throw unauthorized('PIN galat hai ya PIN set nahi hai — password se login karo.');
      }
      const restaurant = await store.getRestaurant(user.restaurantId);
      if (restaurant && !restaurant.isActive) {
        throw new ApiError(403, 'RESTAURANT_DISABLED', 'Ye restaurant abhi active nahi hai. Owner se baat karo.');
      }
      res.json({
        token: signStaffToken(config, user),
        staff: {
          id: user.id, email: user.email, role: user.role,
          restaurantId: user.restaurantId, displayName: user.displayName,
        },
      });
    }),
  );

  router.use(requireAuth(config));

  // Fast switch list: shared device par naam tap karo, PIN dalo, switch.
  router.get(
    '/pin-switch-list',
    asyncHandler(async (req, res) => {
      const members = await store.listStaff(req.staff!.restaurantId);
      res.json({
        staff: members.map((m) => ({
          id: m.id,
          name: m.displayName || m.email.split('@')[0],
          role: m.role,
          hasPin: Boolean(m.pinHash),
        })),
      });
    }),
  );

  // Malik kisi staff ka PIN set/reset kare (naam ke saath).
  router.patch(
    '/members/:id/pin',
    requireRole('admin'),
    asyncHandler(async (req, res) => {
      const body = z
        .object({
          pin: pinSchema.nullable().optional(),
          displayName: z.string().trim().min(1).max(60).nullable().optional(),
        })
        .refine((b) => b.pin !== undefined || b.displayName !== undefined, {
          message: 'Nothing to update',
        })
        .parse(req.body ?? {});
      const members = await store.listStaff(req.staff!.restaurantId);
      const target = members.find((m) => m.id === req.params.id);
      if (!target) throw notFound('Staff user');
      if (target.role === 'admin' && target.id !== req.staff!.sub) {
        throw forbidden('Dusre admin ka PIN yahan se nahi badla ja sakta.');
      }
      const updated = await store.updateStaffPin(
        target.id,
        body.pin === undefined ? target.pinHash : body.pin ? await hashPassword(body.pin) : null,
        body.displayName,
      );
      await audit(req, 'staff_pin_set', 'staff', target.id,
        `${target.email} ka PIN ${body.pin ? 'set/reset' : 'hataya'} gaya`);
      res.json({
        member: {
          id: updated!.id, email: updated!.email, role: updated!.role,
          displayName: updated!.displayName, hasPin: Boolean(updated!.pinHash),
        },
      });
    }),
  );

  // Apna PIN khud set karo (malik approval PIN yahi hai).
  router.patch(
    '/me/pin',
    asyncHandler(async (req, res) => {
      const body = z
        .object({
          pin: pinSchema.nullable(),
          displayName: z.string().trim().min(1).max(60).nullable().optional(),
        })
        .parse(req.body ?? {});
      const updated = await store.updateStaffPin(
        req.staff!.sub,
        body.pin ? await hashPassword(body.pin) : null,
        body.displayName,
      );
      if (!updated) throw notFound('Staff user');
      await audit(req, 'staff_pin_set', 'staff', updated.id, 'Apna PIN set/reset kiya');
      res.json({ hasPin: Boolean(updated.pinHash), displayName: updated.displayName });
    }),
  );

  /* ---------------- Billing settings (malik) ---------------- */

  const billingSettingsView = (r: {
    fssai: string | null; packagingChargePaise: number; roundOffEnabled: boolean;
    discountStaffLimitPercent: number; serviceChargeEnabled: boolean; gstin: string | null;
  }) => ({
    fssai: r.fssai,
    packagingChargePaise: r.packagingChargePaise,
    roundOffEnabled: r.roundOffEnabled,
    discountStaffLimitPercent: r.discountStaffLimitPercent,
    serviceChargeEnabled: r.serviceChargeEnabled,
    gstin: r.gstin,
  });

  router.get(
    '/settings/billing',
    requireRole('admin'),
    asyncHandler(async (req, res) => {
      const restaurant = await store.getRestaurant(req.staff!.restaurantId);
      if (!restaurant) throw notFound('Restaurant');
      res.json({ billing: billingSettingsView(restaurant) });
    }),
  );

  router.patch(
    '/settings/billing',
    requireRole('admin'),
    asyncHandler(async (req, res) => {
      const body = z
        .object({
          fssai: z.string().trim().max(20).nullable().optional(),
          packagingChargePaise: z.number().int().min(0).max(100_000).optional(),
          roundOffEnabled: z.boolean().optional(),
          discountStaffLimitPercent: z.number().int().min(0).max(100).optional(),
          serviceChargeEnabled: z.boolean().optional(),
        })
        .refine((b) => Object.keys(b).length > 0, { message: 'Nothing to update' })
        .parse(req.body ?? {});
      const patch = { ...body };
      if (patch.fssai !== undefined) {
        const fssai = patch.fssai?.replace(/\s/g, '') || null;
        if (fssai && !/^\d{14}$/.test(fssai)) {
          throw badRequest('FSSAI number 14 digit ka hota hai — licence par dekho.');
        }
        patch.fssai = fssai;
      }
      const updated = await store.updateRestaurant(req.staff!.restaurantId, patch);
      if (!updated) throw notFound('Restaurant');
      await audit(req, 'settings_change', 'restaurant', updated.id,
        `Billing settings: ${Object.keys(patch).join(', ')}`);
      res.json({ billing: billingSettingsView(updated) });
    }),
  );

  /* ---------------- CSV menu import (malik) ---------------- */

  router.get(
    '/menu/import/template',
    requireRole('admin'),
    (_req, res) => {
      res.type('text/csv').send(MENU_CSV_TEMPLATE);
    },
  );

  router.post(
    '/menu/import',
    requireRole('admin'),
    asyncHandler(async (req, res) => {
      const body = z
        .object({ csv: z.string().min(1).max(500_000), preview: z.boolean().optional() })
        .parse(req.body ?? {});
      const parsed = parseMenuCsv(body.csv);
      const existing = await store.listMenu(req.staff!.restaurantId);
      const byName = new Map(existing.map((m) => [m.name.toLowerCase(), m]));
      const previewRows = parsed.rows.map((row) => ({
        ...row,
        action: byName.has(row.name.toLowerCase()) ? 'update' : 'create',
      }));
      if (body.preview) {
        return res.json({ preview: true, rows: previewRows, errors: parsed.errors });
      }
      if (!parsed.rows.length) {
        throw badRequest('CSV me koi sahi item nahi mila — errors dekho aur template se milao.');
      }
      let created = 0;
      let updatedCount = 0;
      for (const row of parsed.rows) {
        const found = byName.get(row.name.toLowerCase());
        if (found) {
          await store.updateMenuItem(found.id, {
            category: row.category,
            pricePaise: row.pricePaise,
            dietType: row.dietType,
            isVeg: row.dietType === 'veg',
            description: row.description ?? found.description,
          });
          updatedCount += 1;
        } else {
          const item = await store.createMenuItem(req.staff!.restaurantId, {
            name: row.name,
            description: row.description,
            pricePaise: row.pricePaise,
            category: row.category,
            dietType: row.dietType,
            isVeg: row.dietType === 'veg',
          });
          byName.set(row.name.toLowerCase(), item);
          created += 1;
        }
      }
      await audit(req, 'menu_csv_import', 'menu', null,
        `CSV import: ${created} naye, ${updatedCount} update, ${parsed.errors.length} error`);
      return res.json({ preview: false, created, updated: updatedCount, errors: parsed.errors });
    }),
  );

  /* ---------------- Guest calls (waiter/paani/bill) ---------------- */

  router.get(
    '/guest-calls',
    requireRole('waiter', 'cashier', 'admin'),
    asyncHandler(async (req, res) => {
      res.json({ calls: await store.listOpenGuestCalls(req.staff!.restaurantId) });
    }),
  );

  router.post(
    '/guest-calls/:id/done',
    requireRole('waiter', 'cashier', 'admin'),
    asyncHandler(async (req, res) => {
      const calls = await store.listOpenGuestCalls(req.staff!.restaurantId);
      if (!calls.some((c) => c.id === req.params.id)) throw notFound('Call');
      const done = await store.completeGuestCall(req.params.id, req.staff!.sub);
      realtime.emitToRestaurant(req.staff!.restaurantId, 'guest:call-done', { id: req.params.id });
      res.json({ call: done });
    }),
  );

  /* ---------------- Table transfer ---------------- */

  router.post(
    '/sessions/:id/transfer',
    requireRole('waiter', 'cashier', 'admin'),
    asyncHandler(async (req, res) => {
      const body = z.object({ toTableId: z.string().min(1) }).parse(req.body ?? {});
      const session = await store.getSession(req.params.id);
      if (!session || session.restaurantId !== req.staff!.restaurantId) throw notFound('Session');
      if (session.status === 'closed') throw conflict('Session band hai — transfer nahi hoga');
      if (session.orderType !== 'dinein') throw conflict('Takeaway/counter order table par transfer nahi hota');
      const tables = await store.listTables(req.staff!.restaurantId);
      const from = tables.find((t) => t.id === session.tableId);
      const to = tables.find((t) => t.id === body.toTableId);
      if (!to) throw notFound('Table');
      if (to.id === session.tableId) throw conflict('Guest pehle se isi table par hai');
      const occupied = await store.getOpenSession(to.id);
      if (occupied) throw conflict(`${to.label} par pehle se guest hai — khali table chuno`);
      const updated = await store.transferSession(session.id, to.id);
      await audit(req, 'table_transfer', 'session', session.id,
        `${from?.label ?? '?'} se ${to.label} par transfer`);
      realtime.emitToRestaurant(session.restaurantId, 'session:transferred', {
        sessionId: session.id, fromTableId: session.tableId, toTableId: to.id, toLabel: to.label,
      });
      res.json({ session: publicSessionForStaff(updated) });
    }),
  );

  /* ---------------- Takeaway / counter ---------------- */

  router.get(
    '/takeaway',
    requireRole('waiter', 'cashier', 'admin', 'kitchen'),
    asyncHandler(async (req, res) => {
      const sessions = await store.listOpenTakeawaySessions(req.staff!.restaurantId);
      const enriched = await Promise.all(
        sessions.map(async (session) => {
          const orders = await store.listOrdersBySession(session.id);
          const bill = await store.getBillBySession(session.id);
          return {
            session: publicSessionForStaff(session),
            orders: orders.map(publicOrder),
            bill,
            runningTotalPaise: orders
              .filter((o) => o.status !== 'cancelled')
              .reduce((sum, o) => sum + o.items.reduce((s, i) => s + i.pricePaise * i.quantity, 0), 0),
          };
        }),
      );
      const restaurant = await store.getRestaurant(req.staff!.restaurantId);
      res.json({ takeaway: enriched, packagingChargePaise: restaurant?.packagingChargePaise ?? 0 });
    }),
  );

  router.post(
    '/takeaway/orders',
    requireRole('waiter', 'cashier', 'admin'),
    asyncHandler(async (req, res) => {
      const body = z
        .object({
          orderType: z.enum(['takeaway', 'counter']).default('takeaway'),
          guestName: z.string().trim().max(60).nullable().optional(),
          guestPhone: z.string().trim().max(15).nullable().optional(),
          items: z.array(orderLineSchema).min(1).max(50),
        })
        .parse(req.body ?? {});
      const restaurant = await store.getRestaurant(req.staff!.restaurantId);
      if (restaurant && !restaurant.isOpen) {
        throw new ApiError(409, 'RESTAURANT_CLOSED', 'Restaurant band hai — naya takeaway order nahi hoga.');
      }
      const items = await resolveOrderItems(store, req.staff!.restaurantId, body.items);
      const { session, order } = await store.createTakeawayOrder({
        restaurantId: req.staff!.restaurantId,
        orderType: body.orderType,
        items,
        guestName: body.guestName?.trim() || null,
        guestPhone: body.guestPhone?.trim() || null,
      });
      realtime.emitToRestaurant(session.restaurantId, 'order:created', publicOrder(order));
      res.status(201).json({
        session: publicSessionForStaff(session),
        order: publicOrder(order),
        tokenNumber: session.tokenNumber,
      });
    }),
  );

  /* ---------------- Discount / void / NC (malik approval) ---------------- */

  router.post(
    '/bills/:id/discount',
    requireRole('waiter', 'cashier', 'admin'),
    asyncHandler(async (req, res) => {
      const body = z
        .object({
          percent: z.number().min(0).max(100).nullable().optional(),
          flatPaise: z.number().int().min(0).nullable().optional(),
          reason: reasonSchema,
          approverPin: pinSchema.optional(),
        })
        .refine((b) => b.percent != null || b.flatPaise != null, {
          message: 'Discount percent ya flat amount do',
        })
        .parse(req.body ?? {});
      const bill = await resolveBill(req);
      if (bill.status === 'void') throw conflict('Ye bill void hai — discount nahi lagega');
      if (bill.status === 'paid') throw conflict('Bill paid ho chuka hai — discount ab nahi lagega');
      await assertBillEditable(bill);
      const discountPaise = discountAmountPaise(bill.subtotalPaise, body);
      const effectivePercent = bill.subtotalPaise
        ? (discountPaise / bill.subtotalPaise) * 100
        : 0;
      const restaurant = await store.getRestaurant(bill.restaurantId);
      const limit = restaurant?.discountStaffLimitPercent ?? 10;
      let approvedBy: string | null = null;
      if (effectivePercent > limit) {
        approvedBy = await requireMalikApproval(req, body.approverPin);
      } else if (req.staff!.role === 'admin') {
        approvedBy = req.staff!.sub;
      }
      const updated = await store.updateBillAdjustments(bill.id, {
        discountPaise,
        discountReason: body.reason,
        discountByStaffId: req.staff!.sub,
        discountApprovedByStaffId: approvedBy,
      });
      await audit(req, 'discount', 'bill', bill.id,
        `Bill ${bill.billNumber ?? bill.id}: discount ₹${(discountPaise / 100).toFixed(2)} (${effectivePercent.toFixed(1)}%)`,
        body.reason);
      const session = await store.getSession(bill.sessionId);
      realtime.emitToRestaurant(bill.restaurantId, 'bill:updated', updated);
      if (session) realtime.emitToTable(session.tableId, 'bill:updated', updated);
      res.json({ bill: updated });
    }),
  );

  router.post(
    '/bills/:id/void',
    requireRole('cashier', 'admin'),
    asyncHandler(async (req, res) => {
      const body = z
        .object({
          reason: reasonSchema,
          approverPin: pinSchema.optional(),
          refundMethod: z.enum(['cash', 'upi', 'card']).nullable().optional(),
        })
        .parse(req.body ?? {});
      const bill = await resolveBill(req);
      if (bill.status === 'void') throw conflict('Bill pehle se void hai');
      await assertBillEditable(bill);
      const wasPaid = bill.status === 'paid';
      if (wasPaid && !body.refundMethod) {
        throw badRequest('Paid bill void = refund. Refund kis method se diya (cash/UPI/card) batao.');
      }
      await requireMalikApproval(req, body.approverPin);
      const updated = await store.updateBillAdjustments(bill.id, {
        status: 'void',
        voidReason: body.reason,
        voidByStaffId: req.staff!.sub,
        voidAt: new Date(),
        refundMethod: wasPaid ? (body.refundMethod as PaymentMethod) : null,
      });
      await audit(req, wasPaid ? 'refund_void' : 'bill_void', 'bill', bill.id,
        `Bill ${bill.billNumber ?? bill.id} void${wasPaid ? ` + refund ${body.refundMethod}` : ''} ₹${(bill.totalPaise / 100).toFixed(2)}`,
        body.reason);
      if (!wasPaid) {
        // Table free karo; bill void record me rehta hai, delete kabhi nahi.
        await store.closeSession(bill.sessionId).catch(() => null);
      }
      const session = await store.getSession(bill.sessionId);
      realtime.emitToRestaurant(bill.restaurantId, 'bill:void', updated);
      if (session) realtime.emitToTable(session.tableId, 'bill:void', updated);
      res.json({ bill: await store.getBill(bill.id) });
    }),
  );

  router.post(
    '/bills/:id/nc',
    requireRole('cashier', 'admin'),
    asyncHandler(async (req, res) => {
      const body = z
        .object({ reason: reasonSchema, approverPin: pinSchema.optional() })
        .parse(req.body ?? {});
      const bill = await resolveBill(req);
      if (bill.status !== 'unpaid') throw conflict('NC sirf unpaid bill par hoga');
      await assertBillEditable(bill);
      await requireMalikApproval(req, body.approverPin);
      await store.updateBillAdjustments(bill.id, {
        isNc: true,
        discountReason: body.reason,
        discountByStaffId: req.staff!.sub,
        discountApprovedByStaffId: req.staff!.role === 'admin' ? req.staff!.sub : null,
      });
      // NC bill total 0 — paid mark karke table free, receipt par NC dikhega.
      const { bill: paid } = await store.markBillPaid(bill.id, 'cash', null, {
        verifiedByStaffId: req.staff!.sub,
      });
      await audit(req, 'nc_bill', 'bill', bill.id,
        `Bill ${bill.billNumber ?? bill.id} NC (no-charge)`, body.reason);
      realtime.emitToRestaurant(bill.restaurantId, 'bill:paid', paid);
      res.json({ bill: paid });
    }),
  );

  /* ---------------- Partial payment + equal split ---------------- */

  router.get(
    '/bills/:id/payments',
    requireRole('waiter', 'cashier', 'admin'),
    asyncHandler(async (req, res) => {
      const bill = await resolveBill(req);
      const payments = await store.listBillPayments(bill.id);
      const paidPaise = payments.reduce((s, x) => s + x.amountPaise, 0);
      res.json({
        payments,
        paidPaise,
        remainingPaise: Math.max(0, bill.totalPaise - paidPaise),
      });
    }),
  );

  router.post(
    '/bills/:id/payments',
    requireRole('waiter', 'cashier', 'admin'),
    asyncHandler(async (req, res) => {
      const body = z
        .object({
          amountPaise: z.number().int().positive(),
          method: z.enum(['cash', 'upi', 'card']),
        })
        .parse(req.body ?? {});
      const bill = await resolveBill(req);
      if (bill.status === 'void') throw conflict('Ye bill void hai');
      if (bill.status === 'paid') throw conflict('Bill already paid hai');
      const splits = await store.listBillSplits(bill.id);
      if (splits.length) {
        throw conflict('Is bill par split hisse bane hain — hisse collect karo, partial entry nahi hogi');
      }
      const existing = await store.listBillPayments(bill.id);
      const paidSoFar = existing.reduce((s, x) => s + x.amountPaise, 0);
      const remaining = bill.totalPaise - paidSoFar;
      if (body.amountPaise > remaining) {
        throw conflict(
          `Bacha hua sirf ₹${(remaining / 100).toFixed(2)} hai — usse zyada entry nahi hogi`,
        );
      }
      const result = await store.addBillPayment({
        billId: bill.id,
        amountPaise: body.amountPaise,
        method: body.method,
        staffId: req.staff!.sub,
      });
      if (!result) throw notFound('Bill');
      await audit(req, 'partial_payment', 'bill', bill.id,
        `Bill ${bill.billNumber ?? bill.id}: ₹${(body.amountPaise / 100).toFixed(2)} ${body.method}, bacha ₹${(result.remainingPaise / 100).toFixed(2)}`);
      const session = await store.getSession(bill.sessionId);
      realtime.emitToRestaurant(bill.restaurantId, 'bill:payment', {
        billId: bill.id, paidPaise: result.paidPaise, remainingPaise: result.remainingPaise,
      });
      if (result.billPaid) {
        realtime.emitToRestaurant(bill.restaurantId, 'bill:paid', result.bill);
        if (session) realtime.emitToTable(session.tableId, 'bill:paid', result.bill);
      }
      res.status(201).json(result);
    }),
  );

  router.post(
    '/bills/:id/split-equal',
    requireRole('waiter', 'cashier', 'admin'),
    asyncHandler(async (req, res) => {
      const body = z.object({ parts: z.number().int().min(2).max(10) }).parse(req.body ?? {});
      const bill = await resolveBill(req);
      if (bill.status !== 'unpaid') throw conflict('Split sirf unpaid bill ka hoga');
      await assertBillEditable(bill);
      const payments = await store.listBillPayments(bill.id);
      if (payments.length) throw conflict('Partial payment ho chuka hai — ab equal split nahi hoga');
      const amounts = equalSplitAmounts(bill.totalPaise, body.parts);
      const splits = await store.createBillSplits(bill.id, amounts);
      await audit(req, 'bill_split_equal', 'bill', bill.id,
        `Bill ${bill.billNumber ?? bill.id} ${body.parts} barabar hisso me`);
      const session = await store.getSession(bill.sessionId);
      realtime.emitToRestaurant(bill.restaurantId, 'bill:split', { billId: bill.id, splits });
      if (session) realtime.emitToTable(session.tableId, 'bill:split', { billId: bill.id, splits });
      res.status(201).json({ bill, splits });
    }),
  );

  /* ---------------- Reports + Z + audit ---------------- */

  async function paymentTotals(restaurantId: string, from: string, to: string) {
    const bills = await store.listBillsInRange(restaurantId, from, to);
    const totals: Record<string, { count: number; amountPaise: number }> = {
      cash: { count: 0, amountPaise: 0 },
      upi: { count: 0, amountPaise: 0 },
      card: { count: 0, amountPaise: 0 },
      online: { count: 0, amountPaise: 0 },
    };
    const inRange = (d: Date | null) => {
      if (!d) return false;
      const s = istDateString(d);
      return s >= from && s <= to;
    };
    for (const bill of bills) {
      if (bill.status !== 'paid') continue;
      const payments = await store.listBillPayments(bill.id);
      const splits = await store.listBillSplits(bill.id);
      const paidSplits = splits.filter((s) => s.status === 'paid');
      if (payments.length) {
        for (const pay of payments) {
          if (!inRange(pay.createdAt)) continue;
          totals[pay.method].count += 1;
          totals[pay.method].amountPaise += pay.amountPaise;
        }
      } else if (paidSplits.length) {
        for (const split of paidSplits) {
          if (!split.method || !inRange(split.paidAt)) continue;
          totals[split.method].count += 1;
          totals[split.method].amountPaise += split.amountPaise;
        }
      } else if (bill.paymentMethod && inRange(bill.paidAt) && !bill.isNc) {
        totals[bill.paymentMethod].count += 1;
        totals[bill.paymentMethod].amountPaise += bill.totalPaise;
      }
    }
    return { bills, totals };
  }

  async function exceptionsFor(restaurantId: string, from: string, to: string) {
    const [bills, orders, printLogs, members] = await Promise.all([
      store.listBillsInRange(restaurantId, from, to),
      store.listOrdersInRange(restaurantId, from, to),
      store.listPrintLogsInRange(restaurantId, from, to),
      store.listStaff(restaurantId),
    ]);
    const nameOf = (id: string | null) => {
      const m = members.find((x) => x.id === id);
      return m ? m.displayName || m.email : id ?? '—';
    };
    const exceptions: Array<Record<string, unknown>> = [];
    for (const bill of bills) {
      if (bill.status === 'void') {
        exceptions.push({
          kind: bill.refundMethod ? 'refund' : 'void',
          billNumber: bill.billNumber, amountPaise: bill.totalPaise,
          reason: bill.voidReason, by: nameOf(bill.voidByStaffId),
          at: bill.voidAt ?? bill.createdAt,
        });
      }
      if (bill.discountPaise > 0) {
        exceptions.push({
          kind: 'discount', billNumber: bill.billNumber,
          amountPaise: bill.discountPaise, reason: bill.discountReason,
          by: nameOf(bill.discountByStaffId),
          approvedBy: bill.discountApprovedByStaffId ? nameOf(bill.discountApprovedByStaffId) : null,
          at: bill.createdAt,
        });
      }
      if (bill.isNc) {
        exceptions.push({
          kind: 'nc', billNumber: bill.billNumber, amountPaise: bill.subtotalPaise,
          reason: bill.discountReason, by: nameOf(bill.discountByStaffId), at: bill.createdAt,
        });
      }
    }
    for (const order of orders) {
      if (order.status === 'cancelled') {
        exceptions.push({
          kind: 'order_cancel',
          amountPaise: order.items.reduce((s, i) => s + i.pricePaise * i.quantity, 0),
          reason: order.cancelReason, by: order.cancelledBy,
          at: order.cancelledAt ?? order.createdAt,
          itemsLabel: order.items.map((i) => `${i.quantity}× ${i.name}`).join(', '),
        });
      }
    }
    for (const log of printLogs) {
      if (log.printNumber > 1) {
        exceptions.push({
          kind: 'reprint', printKind: log.kind, printNumber: log.printNumber,
          reason: log.reason, by: log.printedByEmail, at: log.createdAt,
        });
      }
    }
    exceptions.sort((a, b) => String(b.at).localeCompare(String(a.at)));
    return exceptions;
  }

  router.get(
    '/reports/full',
    requireRole('cashier', 'admin'),
    asyncHandler(async (req, res) => {
      const today = istDateString(new Date());
      const to = typeof req.query.to === 'string' ? req.query.to : today;
      const from = typeof req.query.from === 'string' ? req.query.from : to;
      const ok = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d));
      if (!ok(from) || !ok(to) || from > to) throw conflict('from/to must be YYYY-MM-DD, from <= to');
      const [orders, menu, payments, exceptions] = await Promise.all([
        store.listOrdersInRange(req.staff!.restaurantId, from, to),
        store.listMenu(req.staff!.restaurantId),
        paymentTotals(req.staff!.restaurantId, from, to),
        exceptionsFor(req.staff!.restaurantId, from, to),
      ]);
      const categoryOf = new Map(menu.map((m) => [m.id, m.category]));
      const itemMap = new Map<string, { name: string; category: string; quantity: number; revenuePaise: number }>();
      const categoryMap = new Map<string, { category: string; quantity: number; revenuePaise: number }>();
      for (const order of orders) {
        if (order.status === 'cancelled') continue;
        for (const item of order.items) {
          const category = categoryOf.get(item.menuItemId) ?? 'Other';
          const label = item.variantName ? `${item.name} (${item.variantName})` : item.name;
          const entry = itemMap.get(label) ?? { name: label, category, quantity: 0, revenuePaise: 0 };
          entry.quantity += item.quantity;
          entry.revenuePaise += item.pricePaise * item.quantity;
          itemMap.set(label, entry);
          const cat = categoryMap.get(category) ?? { category, quantity: 0, revenuePaise: 0 };
          cat.quantity += item.quantity;
          cat.revenuePaise += item.pricePaise * item.quantity;
          categoryMap.set(category, cat);
        }
      }
      const paidBills = payments.bills.filter((b) => b.status === 'paid');
      res.json({
        from,
        to,
        items: [...itemMap.values()].sort((a, b) => b.revenuePaise - a.revenuePaise),
        categories: [...categoryMap.values()].sort((a, b) => b.revenuePaise - a.revenuePaise),
        payments: payments.totals,
        totals: {
          revenuePaise: paidBills.reduce((s, b) => s + b.totalPaise, 0),
          billsPaid: paidBills.length,
          discountPaise: payments.bills.reduce((s, b) => s + b.discountPaise, 0),
          voidBills: payments.bills.filter((b) => b.status === 'void').length,
          ncBills: payments.bills.filter((b) => b.isNc).length,
          serviceChargePaise: paidBills.reduce((s, b) => s + b.serviceChargePaise, 0),
          packagingPaise: paidBills.reduce((s, b) => s + b.packagingPaise, 0),
          roundOffPaise: paidBills.reduce((s, b) => s + b.roundOffPaise, 0),
        },
        exceptions,
      });
    }),
  );

  async function zPreview(restaurantId: string, date: string) {
    const [summary, payments, exceptions, close] = await Promise.all([
      store.daySummary(restaurantId, date),
      paymentTotals(restaurantId, date, date),
      exceptionsFor(restaurantId, date, date),
      store.getDayClose(restaurantId, date),
    ]);
    // Expected cash = cash collections - cash refunds (void paid bills).
    const cashRefunds = payments.bills
      .filter((b) => b.status === 'void' && b.refundMethod === 'cash'
        && b.voidAt && istDateString(b.voidAt) === date)
      .reduce((s, b) => s + b.totalPaise, 0);
    const expectedCashPaise = payments.totals.cash.amountPaise - cashRefunds;
    return { date, summary, payments: payments.totals, exceptions, expectedCashPaise, cashRefundsPaise: cashRefunds, close };
  }

  router.get(
    '/reports/z',
    requireRole('cashier', 'admin'),
    asyncHandler(async (req, res) => {
      const date = typeof req.query.date === 'string' ? req.query.date : istDateString(new Date());
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw conflict('date must be YYYY-MM-DD');
      res.json(await zPreview(req.staff!.restaurantId, date));
    }),
  );

  router.post(
    '/day-close',
    requireRole('admin'),
    asyncHandler(async (req, res) => {
      const body = z
        .object({
          date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
          countedCashPaise: z.number().int().min(0),
        })
        .parse(req.body ?? {});
      const date = body.date ?? istDateString(new Date());
      const existing = await store.getDayClose(req.staff!.restaurantId, date);
      if (existing) throw conflict(`${date} ka din pehle se band hai — Z report dobara nahi banega`);
      const preview = await zPreview(req.staff!.restaurantId, date);
      const close = await store.createDayClose({
        restaurantId: req.staff!.restaurantId,
        date,
        expectedCashPaise: preview.expectedCashPaise,
        countedCashPaise: body.countedCashPaise,
        variancePaise: body.countedCashPaise - preview.expectedCashPaise,
        summary: {
          revenuePaise: preview.summary.revenuePaise,
          billsPaid: preview.summary.billsPaid,
          ordersPlaced: preview.summary.ordersPlaced,
          payments: preview.payments,
        },
        exceptions: preview.exceptions,
        closedByStaffId: req.staff!.sub,
        closedByEmail: req.staff!.email,
      });
      await audit(req, 'day_close', 'day_close', close.id,
        `${date} band: expected cash ₹${(preview.expectedCashPaise / 100).toFixed(2)}, counted ₹${(body.countedCashPaise / 100).toFixed(2)}, farak ₹${(close.variancePaise / 100).toFixed(2)}`);
      realtime.emitToRestaurant(req.staff!.restaurantId, 'day:closed', { date });
      res.status(201).json({ close, preview });
    }),
  );

  router.get(
    '/day-closes',
    requireRole('cashier', 'admin'),
    asyncHandler(async (req, res) => {
      res.json({ closes: await store.listDayCloses(req.staff!.restaurantId, 30) });
    }),
  );

  router.get(
    '/audit-log',
    requireRole('admin'),
    asyncHandler(async (req, res) => {
      const limit = Math.min(500, Math.max(1, Number(req.query.limit) || 200));
      res.json({ entries: await store.listAuditLog(req.staff!.restaurantId, limit) });
    }),
  );

  return router;
}
