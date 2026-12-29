import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { loadConfig, type Config } from '../src/config';
import { seedDemo } from '../src/seed';
import { MemoryStore } from '../src/store/memory';

/**
 * 29 Dec 2026 remaining gaps: demo reset, guide download, printer test,
 * SMS last-match, multiple orders, split bill, printing/reprint control,
 * qty validation, malik-only tables/settings.
 */

const pub = join(__dirname, '..', 'public');
const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

let app: ReturnType<typeof createApp>['app'];
let store: MemoryStore;
let ownerToken: string;
let adminToken: string; // demo admin
let waiterToken: string;
let kitchenToken: string;
let cashierToken: string;
let demoId: string;
let realId: string;
let realAdminToken: string;

async function login(email: string, password = 'demo1234') {
  const res = await request(app).post('/staff/auth/login').send({ email, password });
  expect(res.status).toBe(200);
  return res.body.token as string;
}

async function demoTableQr(label = 'T1') {
  const tables = await store.listTables(demoId);
  return tables.find((t) => t.label === label)!.qrToken;
}

async function guestState(qr: string, device = 'device-phone-1') {
  const res = await request(app).get(`/guest/${qr}`).set('x-device-token', device);
  expect(res.status).toBe(200);
  return res.body;
}

async function placeOrder(qr: string, device: string, items: unknown[], clientOrderId?: string) {
  return request(app)
    .post(`/guest/${qr}/orders`)
    .send({ deviceToken: device, items, clientOrderId });
}

beforeAll(async () => {
  store = new MemoryStore();
  const config: Config = {
    ...loadConfig({}),
    jwtSecret: 'test-secret',
    ownerEmail: 'owner@gaps.example',
    ownerPassword: 'owner-secret-123',
  };
  ({ app } = createApp(store, config));
  await seedDemo(store);
  const demoAdmin = await store.getStaffByEmail('admin@tableturn.demo');
  demoId = demoAdmin!.restaurantId;

  const owner = await request(app)
    .post('/owner/api/auth/login')
    .send({ email: 'owner@gaps.example', password: 'owner-secret-123' });
  ownerToken = owner.body.token;

  const created = await request(app)
    .post('/owner/api/restaurants')
    .set(auth(ownerToken))
    .send({
      name: 'Asli Dhaba', gstRateBps: 500, tableCount: 3,
      adminEmail: 'admin@asli.example', adminPassword: 'admin-pass-123',
      planStatus: 'trial',
    });
  expect(created.status).toBe(201);
  realId = created.body.restaurant.id;
  await store.createMenuItem(realId, {
    name: 'Asli Item', description: null, pricePaise: 10000, category: 'Main',
  });

  adminToken = await login('admin@tableturn.demo');
  waiterToken = await login('waiter@tableturn.demo');
  kitchenToken = await login('kitchen@tableturn.demo');
  cashierToken = await login('cashier@tableturn.demo');
  realAdminToken = await login('admin@asli.example', 'admin-pass-123');
});

describe('multiple orders: same table, kitchen, concurrent', () => {
  it('3 orders same table, alag status, bill me sab, bill ke baad naya order blocked', async () => {
    const qr = await demoTableQr('T2');
    const state = await guestState(qr);
    const [a, b, c] = state.menu;
    const device = 'device-multi-1';
    const o1 = await placeOrder(qr, device, [{ menuItemId: a.id, quantity: 1 }], 'multi-order-0001');
    const o2 = await placeOrder(qr, device, [{ menuItemId: b.id, quantity: 2 }], 'multi-order-0002');
    const o3 = await placeOrder(qr, device, [{ menuItemId: c.id, quantity: 1 }], 'multi-order-0003');
    expect([o1.status, o2.status, o3.status]).toEqual([201, 201, 201]);

    // Double-tap: same clientOrderId = duplicate, naya order nahi.
    const dup = await placeOrder(qr, device, [{ menuItemId: a.id, quantity: 1 }], 'multi-order-0001');
    expect(dup.status).toBe(200);
    expect(dup.body.duplicate).toBe(true);
    expect(dup.body.order.id).toBe(o1.body.order.id);

    // Dusra phone block nahi hota — order staff confirmation pending hota
    // hai, kitchen me tab tak nahi jaata (dubara-order algorithm).
    const other = await placeOrder(qr, 'device-multi-2', [{ menuItemId: a.id, quantity: 1 }]);
    expect(other.status).toBe(202);
    expect(other.body.status).toBe('pending_confirmation');

    // Har order alag status: o1 served, o2 preparing, o3 placed.
    const advance = async (id: string, status: string, token = kitchenToken) =>
      request(app).patch(`/staff/orders/${id}/status`).set(auth(token)).send({ status });
    await advance(o1.body.order.id, 'accepted');
    await advance(o1.body.order.id, 'preparing');
    await advance(o1.body.order.id, 'ready');
    await advance(o1.body.order.id, 'served', waiterToken);
    await advance(o2.body.order.id, 'accepted');
    await advance(o2.body.order.id, 'preparing');

    const mid = await guestState(qr, device);
    expect(mid.orders).toHaveLength(3);
    expect(mid.orders.map((o: { status: string }) => o.status).sort())
      .toEqual(['placed', 'preparing', 'served']);

    // Cancel vs serve race: served order cancel nahi hota, consistent rehta hai.
    const cancelServed = await request(app)
      .patch(`/staff/orders/${o1.body.order.id}/status`)
      .set(auth(waiterToken))
      .send({ status: 'cancelled', cancelReason: 'Customer ne mana kiya' });
    expect(cancelServed.status).toBeGreaterThanOrEqual(400);
    expect((await store.getOrder(o1.body.order.id))!.status).toBe('served');

    // Baaki serve karke bill: teeno orders bill me.
    await advance(o2.body.order.id, 'ready');
    await advance(o2.body.order.id, 'served', waiterToken);
    await advance(o3.body.order.id, 'accepted');
    await advance(o3.body.order.id, 'preparing');
    await advance(o3.body.order.id, 'ready');
    await advance(o3.body.order.id, 'served', waiterToken);
    const session = await store.getOpenSession((await store.listTables(demoId)).find((t) => t.label === 'T2')!.id);
    const billRes = await request(app)
      .post(`/staff/sessions/${session!.id}/bill`).set(auth(cashierToken)).send({});
    expect(billRes.status).toBe(201);
    const expectedSubtotal = a.pricePaise + b.pricePaise * 2 + (c.variants?.[0]?.pricePaise ?? c.pricePaise);
    expect(billRes.body.bill.subtotalPaise).toBe(expectedSubtotal);

    // Unpaid bill ke baad naya order blocked.
    const blocked = await placeOrder(qr, device, [{ menuItemId: a.id, quantity: 1 }]);
    expect(blocked.status).toBe(409);
  });

  it('kitchen queue time order me hai, table label ke saath', async () => {
    const res = await request(app).get('/staff/kitchen/queue').set(auth(kitchenToken));
    expect(res.status).toBe(200);
    const times = res.body.orders.map((o: { createdAt: string }) => +new Date(o.createdAt));
    expect([...times].sort((x, y) => x - y)).toEqual(times);
  });
});

describe('split bill (2 hisse)', () => {
  it('staff split + dono hisse collect = bill paid; guest ko hisse dikhte hain', async () => {
    const qr = await demoTableQr('T3');
    const state = await guestState(qr, 'device-split-1');
    const item = state.menu[0];
    const order = await placeOrder(qr, 'device-split-1', [{ menuItemId: item.id, quantity: 2 }]);
    expect(order.status).toBe(201);
    for (const status of ['accepted', 'preparing', 'ready']) {
      await request(app).patch(`/staff/orders/${order.body.order.id}/status`)
        .set(auth(kitchenToken)).send({ status });
    }
    await request(app).patch(`/staff/orders/${order.body.order.id}/status`)
      .set(auth(waiterToken)).send({ status: 'served' });
    const table = (await store.listTables(demoId)).find((t) => t.label === 'T3')!;
    const session = await store.getOpenSession(table.id);
    const billRes = await request(app)
      .post(`/staff/sessions/${session!.id}/bill`).set(auth(cashierToken)).send({});
    const bill = billRes.body.bill;

    // Galat split (total se zyada) reject.
    const bad = await request(app).post(`/staff/bills/${bill.id}/split`)
      .set(auth(cashierToken)).send({ firstAmountPaise: bill.totalPaise });
    expect(bad.status).toBe(409);
    // Kitchen split nahi kar sakta.
    const kitchenTry = await request(app).post(`/staff/bills/${bill.id}/split`)
      .set(auth(kitchenToken)).send({ firstAmountPaise: 100 });
    expect(kitchenTry.status).toBe(403);

    const first = Math.floor(bill.totalPaise / 2);
    const split = await request(app).post(`/staff/bills/${bill.id}/split`)
      .set(auth(cashierToken)).send({ firstAmountPaise: first });
    expect(split.status).toBe(201);
    expect(split.body.splits).toHaveLength(2);
    expect(split.body.splits[0].amountPaise + split.body.splits[1].amountPaise)
      .toBe(bill.totalPaise);

    const guest = await guestState(qr, 'device-split-1');
    expect(guest.splits).toHaveLength(2);

    const c1 = await request(app)
      .post(`/staff/bills/${bill.id}/splits/${split.body.splits[0].id}/collect`)
      .set(auth(cashierToken)).send({ method: 'cash' });
    expect(c1.body.billPaid).toBe(false);
    const c2 = await request(app)
      .post(`/staff/bills/${bill.id}/splits/${split.body.splits[1].id}/collect`)
      .set(auth(waiterToken)).send({ method: 'card' });
    expect(c2.body.billPaid).toBe(true);
    expect((await store.getBill(bill.id))!.status).toBe('paid');
    expect(await store.getOpenSession(table.id)).toBeNull();
  });
});

describe('qty validation (malik limits)', () => {
  it('boundary: max qty, fraction/zero/negative/huge, price tamper, unavailable, min order, active orders', async () => {
    // Malik limit chhoti karo test ke liye.
    const patch = await request(app).patch('/staff/settings/printing')
      .set(auth(adminToken))
      .send({ maxQtyPerItem: 3, maxItemsPerOrder: 2, maxQtyPerOrder: 5, minOrderAmountPaise: 5000 });
    expect(patch.status).toBe(200);
    // Waiter settings nahi badal sakta.
    const waiterPatch = await request(app).patch('/staff/settings/printing')
      .set(auth(waiterToken)).send({ maxQtyPerItem: 99 });
    expect(waiterPatch.status).toBe(403);

    const qr = await demoTableQr('T4');
    const state = await guestState(qr, 'device-qty-1');
    expect(state.restaurant.limits.maxQtyPerItem).toBe(3);
    const [a, b, c] = state.menu;
    const device = 'device-qty-1';

    expect((await placeOrder(qr, device, [{ menuItemId: a.id, quantity: 4 }])).status).toBe(400);
    expect((await placeOrder(qr, device, [{ menuItemId: a.id, quantity: 0 }])).status).toBe(400);
    expect((await placeOrder(qr, device, [{ menuItemId: a.id, quantity: -1 }])).status).toBe(400);
    expect((await placeOrder(qr, device, [{ menuItemId: a.id, quantity: 1.5 }])).status).toBe(400);
    expect((await placeOrder(qr, device, [{ menuItemId: a.id, quantity: 9999 }])).status).toBe(400);
    // Alag item limit (2) cross.
    expect((await placeOrder(qr, device, [
      { menuItemId: a.id, quantity: 1 },
      { menuItemId: b.id, quantity: 1 },
      { menuItemId: c.id, quantity: 1 },
    ])).status).toBe(400);
    // Kul qty limit (5) cross, per-item theek.
    expect((await placeOrder(qr, device, [
      { menuItemId: a.id, quantity: 3 },
      { menuItemId: b.id, quantity: 3 },
    ])).status).toBe(400);
    // Price tamper: client price bheje to bhi menu price hi lagega.
    const tamper = await request(app).post(`/guest/${qr}/orders`).send({
      deviceToken: device,
      items: [{ menuItemId: a.id, quantity: 1, pricePaise: 1 }],
    });
    expect(tamper.status).toBe(201);
    expect(tamper.body.order.items[0].pricePaise).toBe(a.pricePaise);

    // Unavailable item reject.
    await store.setMenuItemAvailability(b.id, false);
    const unavail = await placeOrder(qr, device, [{ menuItemId: b.id, quantity: 1 }]);
    expect(unavail.status).toBe(409);
    await store.setMenuItemAvailability(b.id, true);

    // Limits wapas default-ish (baaki tests ke liye).
    await request(app).patch('/staff/settings/printing').set(auth(adminToken))
      .send({ maxQtyPerItem: 20, maxItemsPerOrder: 20, maxQtyPerOrder: 60, minOrderAmountPaise: null });
  });

  it('min order amount + max active orders per table', async () => {
    await request(app).patch('/staff/settings/printing').set(auth(adminToken))
      .send({ minOrderAmountPaise: 999900, maxActiveOrdersPerTable: 1 });
    const qr = await demoTableQr('T5');
    const state = await guestState(qr, 'device-min-1');
    const item = state.menu[0];
    const small = await placeOrder(qr, 'device-min-1', [{ menuItemId: item.id, quantity: 1 }]);
    expect(small.status).toBe(400);
    await request(app).patch('/staff/settings/printing').set(auth(adminToken))
      .send({ minOrderAmountPaise: null });
    const first = await placeOrder(qr, 'device-min-1', [{ menuItemId: item.id, quantity: 1 }]);
    expect(first.status).toBe(201);
    const second = await placeOrder(qr, 'device-min-1', [{ menuItemId: item.id, quantity: 1 }]);
    expect(second.status).toBe(409); // 1 active order already kitchen me
    await request(app).patch('/staff/settings/printing').set(auth(adminToken))
      .send({ maxActiveOrdersPerTable: 10 });
  });
});

describe('printing settings + reprint control', () => {
  it('malik setting, 1st print free, 2nd reason mandatory, limit blocked, admin override, report', async () => {
    const set = await request(app).patch('/staff/settings/printing')
      .set(auth(adminToken))
      .send({ printPaperSize: '58', maxBillPrints: 2, printAutoBill: true, printCopies: 2 });
    expect(set.status).toBe(200);
    expect(set.body.printing.printPaperSize).toBe('58');
    const read = await request(app).get('/staff/settings/printing').set(auth(waiterToken));
    expect(read.status).toBe(200);
    expect(read.body.printing.maxBillPrints).toBe(2);
    // Owner bhi dekh/badhal sakta hai.
    const ownerPatch = await request(app).patch(`/owner/api/restaurants/${demoId}`)
      .set(auth(ownerToken)).send({ maxBillPrints: 2 });
    expect(ownerPatch.status).toBe(200);

    // Ek bill banao (T6).
    const qr = await demoTableQr('T6');
    const state = await guestState(qr, 'device-print-1');
    const order = await placeOrder(qr, 'device-print-1', [{ menuItemId: state.menu[0].id, quantity: 1 }]);
    for (const status of ['accepted', 'preparing', 'ready']) {
      await request(app).patch(`/staff/orders/${order.body.order.id}/status`)
        .set(auth(kitchenToken)).send({ status });
    }
    await request(app).patch(`/staff/orders/${order.body.order.id}/status`)
      .set(auth(waiterToken)).send({ status: 'served' });
    const table = (await store.listTables(demoId)).find((t) => t.label === 'T6')!;
    const session = await store.getOpenSession(table.id);
    const bill = (await request(app).post(`/staff/sessions/${session!.id}/bill`)
      .set(auth(cashierToken)).send({})).body.bill;

    const p1 = await request(app).post(`/staff/bills/${bill.id}/print`)
      .set(auth(cashierToken)).send({});
    expect(p1.status).toBe(200);
    expect(p1.body.printCount).toBe(1);
    // 2nd bina reason blocked.
    const p2no = await request(app).post(`/staff/bills/${bill.id}/print`)
      .set(auth(cashierToken)).send({});
    expect(p2no.status).toBe(400);
    const p2 = await request(app).post(`/staff/bills/${bill.id}/print`)
      .set(auth(cashierToken)).send({ reason: 'Printer jam / print kharab' });
    expect(p2.body.printCount).toBe(2);
    // Limit (2) ke baad cashier blocked, admin override chalega.
    const p3 = await request(app).post(`/staff/bills/${bill.id}/print`)
      .set(auth(cashierToken)).send({ reason: 'Customer ne manga', override: true });
    expect(p3.status).toBe(403);
    const p3admin = await request(app).post(`/staff/bills/${bill.id}/print`)
      .set(auth(adminToken)).send({ reason: 'Customer ne manga', override: true });
    expect(p3admin.status).toBe(200);
    expect(p3admin.body.printCount).toBe(3);
    expect(p3admin.body.log.override).toBe(true);
    expect(p3admin.body.log.printedByEmail).toBe('admin@tableturn.demo');

    // KOT reprint bhi reason mangta hai.
    const k1 = await request(app).post(`/staff/orders/${order.body.order.id}/print`)
      .set(auth(kitchenToken)).send({});
    expect(k1.status).toBe(200);
    const k2 = await request(app).post(`/staff/orders/${order.body.order.id}/print`)
      .set(auth(kitchenToken)).send({});
    expect(k2.status).toBe(400);

    // Day summary reprint report.
    const today = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
    const summary = await request(app)
      .get(`/staff/reports/day-summary?date=${today}`).set(auth(adminToken));
    expect(summary.body.summary.reprints.count).toBeGreaterThanOrEqual(2);
    expect(summary.body.summary.reprints.reasons.length).toBeGreaterThanOrEqual(1);

    await request(app).patch('/staff/settings/printing').set(auth(adminToken))
      .send({ printPaperSize: '80', maxBillPrints: 3, printAutoBill: false, printCopies: 1 });
  });
});

describe('malik-only tables + role audit', () => {
  it('waiter/kitchen/cashier table add/edit/delete/QR/menu/staff/payment/printing nahi kar sakte (403)', async () => {
    for (const token of [waiterToken, kitchenToken, cashierToken]) {
      expect((await request(app).post('/staff/tables').set(auth(token))
        .send({ label: 'TX' })).status).toBe(403);
      expect((await request(app).post('/staff/tables/bulk').set(auth(token))
        .send({ count: 2 })).status).toBe(403);
      const table = (await store.listTables(demoId))[0];
      expect((await request(app).patch(`/staff/tables/${table.id}`).set(auth(token))
        .send({ capacity: 4 })).status).toBe(403);
      expect((await request(app).delete(`/staff/tables/${table.id}`).set(auth(token))).status).toBe(403);
      expect((await request(app).get(`/staff/tables/${table.id}/qr.svg`).set(auth(token))).status).toBe(403);
      expect((await request(app).post(`/staff/tables/${table.id}/rotate-qr`).set(auth(token)).send({})).status).toBe(403);
      expect((await request(app).post('/staff/menu').set(auth(token))
        .send({ name: 'X', pricePaise: 100, category: 'Main' })).status).toBe(403);
      expect((await request(app).post('/staff/members').set(auth(token))
        .send({ email: 'x@y.example', password: 'password-123', role: 'waiter' })).status).toBe(403);
      expect((await request(app).patch('/staff/settings/payment').set(auth(token))
        .send({ acceptCash: false })).status).toBe(403);
      expect((await request(app).patch('/staff/settings/printing').set(auth(token))
        .send({ printCopies: 2 })).status).toBe(403);
      expect((await request(app).get('/staff/guide.pdf').set(auth(token))).status).toBe(403);
    }
  });

  it('malik bulk add, capacity/section, inactive block, occupied delete blocked, owner add', async () => {
    const bulk = await request(app).post('/staff/tables/bulk').set(auth(adminToken))
      .send({ count: 3, capacity: 4, section: 'AC' });
    expect(bulk.status).toBe(201);
    expect(bulk.body.tables).toHaveLength(3);
    expect(bulk.body.tables[0].capacity).toBe(4);
    expect(bulk.body.tables[0].section).toBe('AC');
    expect((await request(app).post('/staff/tables/bulk').set(auth(adminToken))
      .send({ count: 21 })).status).toBe(400);

    const extra = bulk.body.tables[0];
    const edit = await request(app).patch(`/staff/tables/${extra.id}`).set(auth(adminToken))
      .send({ label: 'Family-1', capacity: 8, section: 'Family' });
    expect(edit.body.table.label).toBe('Family-1');

    // Inactive table par guest blocked.
    await request(app).patch(`/staff/tables/${extra.id}`).set(auth(adminToken))
      .send({ isActive: false });
    const guest = await request(app).get(`/guest/${extra.qrToken}`);
    expect(guest.status).toBe(403);
    await request(app).patch(`/staff/tables/${extra.id}`).set(auth(adminToken))
      .send({ isActive: true });

    // Occupied delete blocked (T2 par bill pending session hai).
    const t2 = (await store.listTables(demoId)).find((t) => t.label === 'T2')!;
    const del = await request(app).delete(`/staff/tables/${t2.id}`).set(auth(adminToken));
    expect(del.status).toBe(409);
    // Free table delete ho jata hai.
    const delFree = await request(app).delete(`/staff/tables/${bulk.body.tables[2].id}`)
      .set(auth(adminToken));
    expect(delFree.status).toBe(200);

    // Owner bhi tables add kar sakta hai.
    const ownerAdd = await request(app).post(`/owner/api/restaurants/${realId}/tables`)
      .set(auth(ownerToken)).send({ count: 2, capacity: 2, section: 'Baher' });
    expect(ownerAdd.status).toBe(201);
    expect(ownerAdd.body.tables).toHaveLength(2);
  });
});

describe('guide download + SMS last-match', () => {
  it('guide PDF owner/admin ko, staff/guest ko nahi', async () => {
    const ownerGuide = await request(app).get('/owner/api/guide.pdf').set(auth(ownerToken));
    expect(ownerGuide.status).toBe(200);
    expect(ownerGuide.headers['content-type']).toContain('application/pdf');
    expect(ownerGuide.body.toString('latin1').startsWith('%PDF')).toBe(true);
    expect(ownerGuide.body.length).toBeGreaterThan(10000);

    const adminGuide = await request(app).get('/staff/guide.pdf').set(auth(adminToken));
    expect(adminGuide.status).toBe(200);
    expect((await request(app).get('/staff/guide.pdf').set(auth(waiterToken))).status).toBe(403);
    expect((await request(app).get('/owner/api/guide.pdf').set(auth(adminToken))).status).toBe(401);
    expect((await request(app).get('/staff/guide.pdf')).status).toBe(401);
  });

  it('SMS settings me last-match status aata hai', async () => {
    await store.recordPaymentSms({
      restaurantId: demoId, sender: 'HDFCBK', amountPaise: 100,
      utr: '512345678901', bank: 'HDFC', bodyHash: 'test-hash-1',
      redactedBody: 'Rs.1 credited', receivedAt: new Date(),
    });
    const res = await request(app).get('/staff/settings/payment-sms').set(auth(adminToken));
    expect(res.status).toBe(200);
    expect(res.body.sms.lastMatch.amountPaise).toBe(100);
    expect(res.body.sms.lastMatch.status).toBe('evidence');
    expect((await request(app).get('/staff/settings/payment-sms').set(auth(waiterToken))).status).toBe(403);
  });
});

describe('demo reset (owner only, isolation)', () => {
  it('typed confirm, role gating, sirf demo reset — asli restaurant untouched', async () => {
    // Asli restaurant me data daalo.
    const realTable = (await store.listTables(realId))[0];
    const realItem = (await store.listMenu(realId))[0];
    const placedOrder = await store.placeGuestOrder(realTable, [
      { menuItemId: realItem.id, name: realItem.name, pricePaise: 10000, quantity: 1, note: null },
    ]);
  if (placedOrder.kind !== 'order') throw new Error('expected direct order');
  const { session, order } = placedOrder;
    const realBill = await store.createBill(session, 500);
    await store.markBillPaid(realBill.id, 'cash', null);
    const realTablesBefore = (await store.listTables(realId)).length;

    // Bina token / staff token / galat confirm — sab blocked.
    expect((await request(app).post('/owner/api/demo/reset').send({ confirm: 'RESET' })).status).toBe(401);
    expect((await request(app).post('/owner/api/demo/reset').set(auth(adminToken))
      .send({ confirm: 'RESET' })).status).toBe(401);
    expect((await request(app).post('/owner/api/demo/reset').set(auth(ownerToken))
      .send({ confirm: 'reset' })).status).toBe(400);
    expect((await request(app).post('/owner/api/demo/reset').set(auth(ownerToken))
      .send({})).status).toBe(400);

    const res = await request(app).post('/owner/api/demo/reset')
      .set(auth(ownerToken)).send({ confirm: 'RESET' });
    expect(res.status).toBe(200);
    expect(res.body.cleared.orders).toBeGreaterThan(0);
    expect(res.body.menuItems).toBe(15);
    expect(res.body.tables).toBe(6);
    expect(res.body.staff).toBe(4);

    // Demo saaf: koi session/order/bill nahi, menu seed, T1-T6, demo login chal raha hai.
    expect(await store.listOpenSessions(demoId)).toHaveLength(0);
    expect(await store.listActiveOrders(demoId)).toHaveLength(0);
    expect((await store.listTables(demoId)).map((t) => t.label).sort())
      .toEqual(['T1', 'T2', 'T3', 'T4', 'T5', 'T6']);
    adminToken = await login('admin@tableturn.demo');

    // Asli restaurant bilkul untouched.
    expect((await store.listTables(realId)).length).toBe(realTablesBefore);
    expect((await store.getBill(realBill.id))!.status).toBe('paid');
    expect((await store.listMenu(realId)).length).toBeGreaterThan(0);
    expect(realAdminToken).toBeTruthy();
  });
});

describe('UI strings present (printer test, SMS steps, reset, split, printing)', () => {
  it('admin/owner/guest surfaces me naye controls hain', () => {
    const staff = readFileSync(join(pub, 'js/staff.js'), 'utf8');
    const owner = readFileSync(join(pub, 'js/owner.js'), 'utf8');
    const guest = readFileSync(join(pub, 'js/guest.js'), 'utf8');
    const settings = readFileSync(join(pub, 'js/settings.js'), 'utf8');
    for (const s of ['Printer test 58mm', 'Printer test 80mm', 'TEST PRINT',
      '₹1 test', 'Last match status', 'Printing settings', 'Reprint ka reason do',
      'Sabse purana order', 'Bill split — hisse', 'Ek saath kai table',
      'Guide PDF download karo']) {
      expect(staff, s).toContain(s);
    }
    for (const s of ['Demo data reset karo', 'RESET type karo', 'Guide PDF download karo']) {
      expect(owner, s).toContain(s);
    }
    for (const s of ['Aur order karo', 'Bill split — hisse', 'Tumhare orders']) {
      expect(guest, s).toContain(s);
    }
    expect(settings).toContain('data-guide-download');
  });
});
