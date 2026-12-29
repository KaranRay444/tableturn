import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { loadConfig, type Config } from '../src/config';
import { computeDaySummary, istDateString } from '../src/domain/daySummary';
import type { Bill, Order } from '../src/domain/types';
import { iconPng } from '../src/pwa/icon';
import { MemoryStore } from '../src/store/memory';

/**
 * Batch A (29 Dec 2026) functional gaps:
 *  1. Restaurant open/close toggle + timing note
 *  2. Restaurant-admin staff management (waiter/kitchen/cashier only)
 *  3. Owner modal forms (no browser popups in owner.js)
 *  4. PWA manifest + service worker (static shell only, never API)
 *  5. Day summary completeness (split + cancelled + reconcile)
 */

const pub = join(__dirname, '..', 'public');
const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

let app: ReturnType<typeof createApp>['app'];
let ownerToken: string;
let restaurantId: string;
let qrToken: string;
let qrToken2: string;
let adminToken: string;
let waiterToken: string;
let kitchenToken: string;
let cashierToken: string;
let menuItemId: string;
const DEVICE = { 'x-device-token': 'batch-a-device-0001' };

async function login(email: string, password: string) {
  const res = await request(app).post('/staff/auth/login').send({ email, password });
  expect(res.status).toBe(200);
  return res.body.token as string;
}

beforeAll(async () => {
  const store = new MemoryStore();
  const config: Config = {
    ...loadConfig({}),
    jwtSecret: 'test-secret',
    ownerEmail: 'owner@batcha.example',
    ownerPassword: 'owner-secret-123',
  };
  ({ app } = createApp(store, config));
  const owner = await request(app)
    .post('/owner/api/auth/login')
    .send({ email: 'owner@batcha.example', password: 'owner-secret-123' });
  ownerToken = owner.body.token;
  const created = await request(app)
    .post('/owner/api/restaurants')
    .set(auth(ownerToken))
    .send({
      name: 'Batch A Dhaba',
      gstRateBps: 500,
      tableCount: 3,
      adminEmail: 'admin@batcha.example',
      adminPassword: 'batch-admin-123',
      planStatus: 'trial',
    });
  expect(created.status).toBe(201);
  restaurantId = created.body.restaurant.id;
  qrToken = created.body.tables[0].qrToken;
  qrToken2 = created.body.tables[1].qrToken;
  for (const [email, role] of [
    ['waiter@batcha.example', 'waiter'],
    ['kitchen@batcha.example', 'kitchen'],
    ['cashier@batcha.example', 'cashier'],
  ] as const) {
    const res = await request(app)
      .post(`/owner/api/restaurants/${restaurantId}/staff`)
      .set(auth(ownerToken))
      .send({ email, password: 'batch-pass-123', role });
    expect(res.status).toBe(201);
  }
  adminToken = await login('admin@batcha.example', 'batch-admin-123');
  waiterToken = await login('waiter@batcha.example', 'batch-pass-123');
  kitchenToken = await login('kitchen@batcha.example', 'batch-pass-123');
  cashierToken = await login('cashier@batcha.example', 'batch-pass-123');

  const item = await request(app)
    .post('/staff/menu')
    .set(auth(adminToken))
    .send({ name: 'Batch Thali', pricePaise: 20000, category: 'Main' });
  expect(item.status).toBe(201);
  menuItemId = item.body.item.id;
});

async function placeOrder(token = qrToken, device = DEVICE) {
  return request(app)
    .post(`/guest/${token}/orders`)
    .set(device)
    .send({
      items: [{ menuItemId, quantity: 1 }],
      deviceToken: device['x-device-token'],
    });
}

async function setOpen(isOpen: boolean, note?: string | null) {
  const body: Record<string, unknown> = { isOpen };
  if (note !== undefined) body.openingHoursNote = note;
  return request(app)
    .patch('/staff/settings/open-status')
    .set(auth(adminToken))
    .send(body);
}

describe('1. open/close toggle + timing note', () => {
  it('defaults open; guest payload carries open state', async () => {
    const res = await request(app).get(`/guest/${qrToken}`).set(DEVICE);
    expect(res.status).toBe(200);
    expect(res.body.restaurantOpen).toBe(true);
    expect(res.body.openingHoursNote).toBeNull();
    expect(res.body.canOrder).toBe(true);
    const status = await request(app)
      .get('/staff/settings/open-status')
      .set(auth(adminToken));
    expect(status.body).toEqual({ isOpen: true, openingHoursNote: null });
  });

  it('only admin can toggle — waiter/kitchen/cashier denied', async () => {
    for (const token of [waiterToken, kitchenToken, cashierToken]) {
      const patch = await request(app)
        .patch('/staff/settings/open-status')
        .set(auth(token))
        .send({ isOpen: false });
      expect(patch.status).toBe(403);
      const get = await request(app)
        .get('/staff/settings/open-status')
        .set(auth(token));
      expect(get.status).toBe(403);
    }
  });

  it('closed blocks new guest orders and new sessions, with timing note', async () => {
    const closed = await setOpen(false, '11 AM – 11 PM');
    expect(closed.status).toBe(200);
    expect(closed.body).toEqual({ isOpen: false, openingHoursNote: '11 AM – 11 PM' });

    const guest = await request(app).get(`/guest/${qrToken2}`);
    expect(guest.body.restaurantOpen).toBe(false);
    expect(guest.body.openingHoursNote).toBe('11 AM – 11 PM');
    expect(guest.body.canOrder).toBe(false);
    expect(guest.body.restaurant.isOpen).toBe(false);

    const order = await placeOrder(qrToken2, { 'x-device-token': 'batch-a-device-0002' });
    expect(order.status).toBe(403);
    expect(order.body.error.code).toBe('RESTAURANT_CLOSED');
    expect(order.body.error.message).toContain('11 AM – 11 PM');

    // Staff cannot open a brand-new table session while closed.
    const tables = await request(app).get('/staff/tables').set(auth(waiterToken));
    expect(tables.body.isOpen).toBe(false);
    const t2 = tables.body.tables.find((t: { label: string }) => t.label === 'T2');
    const open = await request(app)
      .post(`/staff/tables/${t2.id}/open-session`)
      .set(auth(waiterToken))
      .send({});
    expect(open.status).toBe(409);
    expect(open.body.error.code).toBe('RESTAURANT_CLOSED');

    // Staff login still works while closed (unlike owner disable).
    await login('waiter@batcha.example', 'batch-pass-123');
  });

  it('existing session bill + payment still works while closed; reopen restores ordering', async () => {
    // Reopen, run a full session on T1, close mid-session.
    expect((await setOpen(true)).status).toBe(200);
    const order = await placeOrder();
    expect(order.status).toBe(201);
    const orderId = order.body.order.id;
    for (const [token, status] of [
      [kitchenToken, 'accepted'],
      [kitchenToken, 'preparing'],
      [kitchenToken, 'ready'],
      [waiterToken, 'served'],
    ] as const) {
      const res = await request(app)
        .patch(`/staff/orders/${orderId}/status`)
        .set(auth(token))
        .send({ status });
      expect(res.status).toBe(200);
    }

    expect((await setOpen(false, '11 AM – 11 PM')).status).toBe(200);

    // No new order even for the seated guest…
    const more = await placeOrder();
    expect(more.status).toBe(403);
    expect(more.body.error.code).toBe('RESTAURANT_CLOSED');

    // …but bill request + staff payment + receipt all still work.
    const billReq = await request(app)
      .post(`/guest/${qrToken}/bill/request`)
      .set(DEVICE)
      .send({});
    expect([200, 201]).toContain(billReq.status);
    const billId = billReq.body.bill.id;
    const pay = await request(app)
      .post(`/staff/bills/${billId}/pay`)
      .set(auth(cashierToken))
      .send({ method: 'cash' });
    expect(pay.status).toBe(200);
    expect(pay.body.bill.status).toBe('paid');
    const receipt = await request(app)
      .get(`/staff/bills/${billId}/receipt`)
      .set(auth(cashierToken));
    expect(receipt.status).toBe(200);
    // Guest still sees the paid receipt while closed.
    const guest = await request(app).get(`/guest/${qrToken}`).set(DEVICE);
    expect(guest.body.lastPaidBill?.id).toBe(billId);

    // Reopen restores ordering.
    expect((await setOpen(true)).status).toBe(200);
    const again = await placeOrder(qrToken, { 'x-device-token': 'batch-a-device-0003' });
    expect(again.status).toBe(201);
  });

  it('owner dashboard list shows open/closed + timing per restaurant', async () => {
    expect((await setOpen(false, '9 AM – 9 PM')).status).toBe(200);
    const list = await request(app).get('/owner/api/restaurants').set(auth(ownerToken));
    const rest = list.body.restaurants.find((r: { id: string }) => r.id === restaurantId);
    expect(rest.isOpen).toBe(false);
    expect(rest.openingHoursNote).toBe('9 AM – 9 PM');
    expect((await setOpen(true, null)).status).toBe(200);
  });

  it('socket event + guest/staff listeners are wired', () => {
    const staffRoutes = readFileSync(join(__dirname, '..', 'src/routes/staff.ts'), 'utf8');
    expect(staffRoutes).toContain("'restaurant:status'");
    expect(staffRoutes).toContain('emitToTable');
    const guestJs = readFileSync(join(pub, 'js/guest.js'), 'utf8');
    expect(guestJs).toContain("socket.on('restaurant:status'");
    expect(guestJs).toContain('Restaurant abhi band hai.');
    const staffJs = readFileSync(join(pub, 'js/staff.js'), 'utf8');
    expect(staffJs).toContain("socket.on('restaurant:status'");
  });

  it('pg migration is idempotent DDL', () => {
    const schema = readFileSync(join(__dirname, '..', 'src/store/schema.sql'), 'utf8');
    expect(schema).toContain(
      'ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS is_open BOOLEAN NOT NULL DEFAULT true',
    );
    expect(schema).toContain(
      'ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS opening_hours_note TEXT',
    );
  });
});

describe('2. admin staff management', () => {
  let memberId: string;

  it('admin lists own staff; other roles cannot', async () => {
    const list = await request(app).get('/staff/members').set(auth(adminToken));
    expect(list.status).toBe(200);
    const emails = list.body.members.map((m: { email: string }) => m.email);
    expect(emails).toContain('admin@batcha.example');
    expect(emails).toContain('waiter@batcha.example');
    expect(list.body.selfId).toBeTruthy();
    for (const token of [waiterToken, kitchenToken, cashierToken]) {
      expect((await request(app).get('/staff/members').set(auth(token))).status).toBe(403);
      expect(
        (await request(app)
          .post('/staff/members')
          .set(auth(token))
          .send({ email: 'x@batcha.example', password: 'batch-pass-123', role: 'waiter' }))
          .status,
      ).toBe(403);
    }
  });

  it('admin adds waiter/kitchen/cashier; new login works', async () => {
    const created = await request(app)
      .post('/staff/members')
      .set(auth(adminToken))
      .send({ email: 'new-waiter@batcha.example', password: 'new-pass-1234', role: 'waiter' });
    expect(created.status).toBe(201);
    memberId = created.body.member.id;
    await login('new-waiter@batcha.example', 'new-pass-1234');
    const dup = await request(app)
      .post('/staff/members')
      .set(auth(adminToken))
      .send({ email: 'new-waiter@batcha.example', password: 'new-pass-1234', role: 'cashier' });
    expect(dup.status).toBe(409);
  });

  it('admin cannot create admin/owner from staff management', async () => {
    for (const role of ['admin', 'owner']) {
      const res = await request(app)
        .post('/staff/members')
        .set(auth(adminToken))
        .send({ email: `sneaky-${role}@batcha.example`, password: 'batch-pass-123', role });
      expect(res.status).toBe(400);
    }
  });

  it('admin resets staff password; old password dies', async () => {
    const reset = await request(app)
      .post(`/staff/members/${memberId}/reset-password`)
      .set(auth(adminToken))
      .send({ newPassword: 'reset-pass-5678' });
    expect(reset.status).toBe(200);
    const oldLogin = await request(app)
      .post('/staff/auth/login')
      .send({ email: 'new-waiter@batcha.example', password: 'new-pass-1234' });
    expect(oldLogin.status).toBe(401);
    await login('new-waiter@batcha.example', 'reset-pass-5678');
    const short = await request(app)
      .post(`/staff/members/${memberId}/reset-password`)
      .set(auth(adminToken))
      .send({ newPassword: 'short' });
    expect(short.status).toBe(400);
  });

  it('admin cannot remove/reset self or another admin', async () => {
    const list = await request(app).get('/staff/members').set(auth(adminToken));
    const self = list.body.members.find((m: { id: string }) => m.id === list.body.selfId);
    expect(self.role).toBe('admin');
    const removeSelf = await request(app)
      .delete(`/staff/members/${self.id}`)
      .set(auth(adminToken));
    expect(removeSelf.status).toBe(403);
    const resetSelf = await request(app)
      .post(`/staff/members/${self.id}/reset-password`)
      .set(auth(adminToken))
      .send({ newPassword: 'whatever-1234' });
    expect(resetSelf.status).toBe(403);
  });

  it('admin removes staff; removed login stops working', async () => {
    const removed = await request(app)
      .delete(`/staff/members/${memberId}`)
      .set(auth(adminToken));
    expect(removed.status).toBe(200);
    const loginAfter = await request(app)
      .post('/staff/auth/login')
      .send({ email: 'new-waiter@batcha.example', password: 'reset-pass-5678' });
    expect(loginAfter.status).toBe(401);
    const again = await request(app)
      .delete(`/staff/members/${memberId}`)
      .set(auth(adminToken));
    expect(again.status).toBe(404);
  });

  it('admin UI has staff management card with confirm/modal flows', () => {
    const staffJs = readFileSync(join(pub, 'js/staff.js'), 'utf8');
    expect(staffJs).toContain('Staff management');
    expect(staffJs).toContain("staffApi('/staff/members')");
    expect(staffJs).toContain('confirmModal');
    expect(staffJs).toContain('data-member-remove');
    expect(staffJs).toContain('data-member-reset');
  });
});

describe('3. owner modal forms', () => {
  it('no browser popups left in owner.js', () => {
    const ownerJs = readFileSync(join(pub, 'js/owner.js'), 'utf8');
    expect(ownerJs).not.toMatch(/\bprompt\s*\(/);
    expect(ownerJs).not.toMatch(/\bconfirm\s*\(/);
    expect(ownerJs).not.toMatch(/\balert\s*\(/);
  });

  it('modal forms exist for subscription, paid, onboard, reset, staff, plan, toggle', () => {
    const ownerJs = readFileSync(join(pub, 'js/owner.js'), 'utf8');
    for (const title of [
      'Subscription set karo',
      'Subscription paid mark karo',
      'Naya restaurant onboard karo',
      'Admin password reset',
      'Staff add karo',
      'Plan status badlo',
      'Restaurant disable karo',
    ]) {
      expect(ownerJs).toContain(title);
    }
    expect(ownerJs).toContain('o-form-error'); // validation messages in-form
    expect(ownerJs).toContain('Closed'); // open/closed chip on dashboard
    const ownerHtml = readFileSync(join(pub, 'owner.html'), 'utf8');
    expect(ownerHtml).not.toContain('o-create-form'); // onboard moved to modal
    const ownerCss = readFileSync(join(pub, 'css/owner.css'), 'utf8');
    expect(ownerCss).toContain('.o-modal');
    expect(ownerCss).toContain('#FAF5EC');
  });
});

describe('4. PWA', () => {
  it('manifest served with name, cream theme and 192/512 icons', async () => {
    const res = await request(app).get('/manifest.webmanifest');
    expect(res.status).toBe(200);
    const manifest = JSON.parse(res.text);
    expect(manifest.name).toBe('TableTurn');
    expect(manifest.theme_color).toBe('#FAF5EC');
    expect(manifest.background_color).toBe('#FAF5EC');
    expect(manifest.display).toBe('standalone');
    const sizes = manifest.icons.map((i: { sizes: string }) => i.sizes);
    expect(sizes).toContain('192x192');
    expect(sizes).toContain('512x512');
    expect(manifest.icons.some((i: { purpose: string }) => i.purpose === 'maskable')).toBe(true);
  });

  it('PNG icons are real PNGs at the declared sizes', async () => {
    for (const [path, size] of [
      ['/icons/icon-192.png', 192],
      ['/icons/icon-512.png', 512],
      ['/icons/icon-maskable-512.png', 512],
    ] as const) {
      const res = await request(app).get(path).buffer(true).parse((r, cb) => {
        const chunks: Buffer[] = [];
        r.on('data', (c: Buffer) => chunks.push(c));
        r.on('end', () => cb(null, Buffer.concat(chunks)));
      });
      expect(res.status).toBe(200);
      const buf = res.body as Buffer;
      expect(buf.subarray(0, 8)).toEqual(
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      );
      expect(buf.readUInt32BE(16)).toBe(size); // IHDR width
      expect(buf.readUInt32BE(20)).toBe(size); // IHDR height
    }
    expect(iconPng(192).length).toBeGreaterThan(200);
  });

  it('service worker caches static shell only — never API/socket', async () => {
    const res = await request(app).get('/sw.js');
    expect(res.status).toBe(200);
    const sw = res.text;
    // Shell assets present
    for (const asset of ['/css/app.css', '/js/guest.js', '/js/staff.js', '/offline.html', '/manifest.webmanifest']) {
      expect(sw).toContain(asset);
    }
    // API/socket exclusions present and checked before any cache use
    for (const prefix of ['/socket.io/', '/guest/', '/owner/api', '/webhooks', '/health']) {
      expect(sw).toContain(prefix);
    }
    expect(sw).toContain('isApiPath');
    expect(sw).toContain("request.method !== 'GET'");
    expect(sw).toContain("request.headers.has('authorization')");
    // No API path sneaks into the precache list
    const shellBlock = sw.slice(sw.indexOf('const SHELL'), sw.indexOf('];', sw.indexOf('const SHELL')));
    expect(shellBlock).not.toContain('/guest/');
    expect(shellBlock).not.toContain('/owner/api');
    expect(shellBlock).not.toContain('/socket.io');
    expect(shellBlock).not.toContain('/webhooks');
  });

  it('manifest + theme + SW registration on guest, staff, owner, landing', () => {
    for (const page of ['guest.html', 'staff.html', 'owner.html', 'index.html']) {
      const html = readFileSync(join(pub, page), 'utf8');
      expect(html, page).toContain('<link rel="manifest" href="/manifest.webmanifest" />');
      expect(html, page).toContain('<meta name="theme-color" content="#FAF5EC" />');
      expect(html, page).toContain('/js/pwa.js');
      expect(html, page).toContain('maximum-scale=1'); // zoom stays disabled
    }
    const pwaJs = readFileSync(join(pub, 'js/pwa.js'), 'utf8');
    expect(pwaJs).toContain("navigator.serviceWorker.register('/sw.js')");
  });

  it('offline page speaks all three languages', async () => {
    const res = await request(app).get('/offline.html');
    expect(res.status).toBe(200);
    expect(res.text).toContain('You are offline');
    expect(res.text).toContain('इंटरनेट कनेक्शन नहीं मिल रहा');
    expect(res.text).toContain('Internet band hai');
    expect(res.text).toContain('maximum-scale=1');
  });
});

describe('5. day summary completeness', () => {
  it('split totals reconcile with revenue, GST and bill counts', () => {
    const today = istDateString(new Date());
    const at = new Date();
    const mkBill = (id: string, method: Bill['paymentMethod'], total: number): Bill => ({
      id,
      restaurantId: 'r1',
      sessionId: `s-${id}`,
      subtotalPaise: Math.round(total / 1.05),
      cgstPaise: Math.floor((total - Math.round(total / 1.05)) / 2),
      sgstPaise: total - Math.round(total / 1.05) - Math.floor((total - Math.round(total / 1.05)) / 2),
      totalPaise: total,
      status: 'paid',
      razorpayOrderId: null,
      razorpayPaymentId: null,
      paymentMethod: method,
      paymentClaimStatus: 'none',
      claimedMethod: null,
      claimedAt: null,
      paymentUtr: null,
      verifiedAt: null,
      verifiedByStaffId: null,
      paymentRejectedCount: 0,
      lastPaymentRejectReason: null,
      billNumber: null, discountPaise: 0, discountReason: null,
      discountByStaffId: null, discountApprovedByStaffId: null,
      serviceChargePaise: 0, packagingPaise: 0, roundOffPaise: 0,
      isNc: false, voidReason: null, voidByStaffId: null, voidAt: null,
      refundMethod: null,
      createdAt: at,
      paidAt: at,
    });
    const bills = [
      mkBill('b1', 'upi', 21000),
      mkBill('b2', 'upi', 10500),
      mkBill('b3', 'cash', 5250),
      mkBill('b4', 'card', 31500),
      mkBill('b5', 'online', 42000),
    ];
    const cancelled: Order = {
      id: 'o-cancelled',
      restaurantId: 'r1',
      sessionId: 's-x',
      tableId: 't1',
      orderType: 'dinein',
      tokenNumber: null,
      status: 'cancelled',
      items: [{ id: 'i1', orderId: 'o-cancelled', menuItemId: 'm1', name: 'Batch Thali', pricePaise: 20000, quantity: 1, note: null, variantName: null, addons: [] }],
      isFirstInSession: true,
      clientOrderId: null,
      cancelReason: 'Customer ne mana kiya',
      cancelledBy: 'waiter@batcha.example',
      cancelledAt: at,
      deviceTokenHash: null,
      createdAt: at,
      updatedAt: at,
    };
    const summary = computeDaySummary(today, [cancelled], bills);
    expect(summary.upiBills).toBe(2);
    expect(summary.upiPaise).toBe(31500);
    expect(summary.cashBills).toBe(1);
    expect(summary.cardBills).toBe(1);
    expect(summary.onlineBills).toBe(1);
    // The reconcile identity the UI checks:
    expect(
      summary.upiPaise + summary.cashPaise + summary.cardPaise + summary.onlinePaise,
    ).toBe(summary.revenuePaise);
    expect(
      summary.upiBills + summary.cashBills + summary.cardBills + summary.onlineBills,
    ).toBe(summary.billsPaid);
    expect(summary.subtotalPaise + summary.cgstPaise + summary.sgstPaise).toBe(
      summary.revenuePaise,
    );
    // Cancelled section carries reason and stays out of item sales.
    expect(summary.cancelledOrders).toHaveLength(1);
    expect(summary.cancelledOrders[0].reason).toBe('Customer ne mana kiya');
    expect(summary.items).toHaveLength(0);
  });

  it('live summary API reconciles after real payments', async () => {
    const today = istDateString(new Date());
    const res = await request(app)
      .get(`/staff/reports/day-summary?date=${today}`)
      .set(auth(adminToken));
    expect(res.status).toBe(200);
    const s = res.body.summary;
    expect(s.cashBills).toBeGreaterThanOrEqual(1); // paid in test 1
    expect(s.upiPaise + s.cashPaise + s.cardPaise + s.onlinePaise).toBe(s.revenuePaise);
    expect(s.subtotalPaise + s.cgstPaise + s.sgstPaise).toBe(s.revenuePaise);
    expect(Array.isArray(s.cancelledOrders)).toBe(true);
  });

  it('summary UI has split table, cancelled section, reconcile line; admin due banner wired', () => {
    const staffJs = readFileSync(join(pub, 'js/staff.js'), 'utf8');
    expect(staffJs).toContain('Payment method split');
    expect(staffJs).toContain('Total check: UPI + Cash + Card + Online = Revenue ✓');
    expect(staffJs).toContain('Cancel hue order');
    // Subscription due banner: admin only, <=3 days, dismiss per day, no lock
    expect(staffJs).toContain('Subscription renewal due hai.');
    expect(staffJs).toContain('sub.daysLeft <= 3');
    expect(staffJs).toContain('tableturn.subBannerDismissed');
    expect(staffJs).toContain("role() === 'admin'");
  });

  it('subscription view exposes daysLeft for the 3-day banner', async () => {
    const soon = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);
    await request(app)
      .patch(`/owner/api/restaurants/${restaurantId}`)
      .set(auth(ownerToken))
      .send({ subscriptionStatus: 'active', subscriptionRenewalDate: soon, subscriptionAmountPaise: 49900 });
    const res = await request(app)
      .get('/staff/settings/subscription')
      .set(auth(adminToken));
    expect(res.status).toBe(200);
    expect(res.body.subscription.daysLeft).toBeLessThanOrEqual(3);
    expect(res.body.subscription.daysLeft).toBeGreaterThanOrEqual(0);
    // No lock: ordering still works with renewal due.
    const order = await placeOrder(qrToken2, { 'x-device-token': 'batch-a-device-0009' });
    expect(order.status).toBe(201);
  });
});
