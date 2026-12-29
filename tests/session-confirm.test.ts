import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { loadConfig, type Config } from '../src/config';
import { seedDemo } from '../src/seed';
import { MemoryStore } from '../src/store/memory';

/**
 * Dubara-order algorithm (Karan, 29 Dec 2026):
 * "ek table se dubara order aaye to confirmation le staff se,
 *  table completely block mat kar"
 * - Pehla order normal, same device repeat bina rukawat.
 * - Dusra device: order pending, staff Allow/Reject.
 * - Bill pending: staff confirm + bill clear tak hold.
 * - Modes: confirm (default) / strict / open. PIN optional bypass.
 */

const config: Config = { ...loadConfig({}), jwtSecret: 'test-secret' };

async function makeApp() {
  const store = new MemoryStore();
  const seeded = await seedDemo(store);
  const { app } = createApp(store, config);
  const restaurantId = (await store.getStaffByEmail('admin@tableturn.demo'))!.restaurantId;
  const guest = await request(app).get(`/guest/${seeded!.tables[0].qrToken}`);
  const menuItemId = guest.body.menu.find((m: any) => m.isAvailable).id as string;
  const tokens: Record<string, string> = {};
  for (const role of ['admin', 'waiter', 'kitchen', 'cashier']) {
    const res = await request(app)
      .post('/staff/auth/login')
      .send({ email: `${role}@tableturn.demo`, password: 'demo1234' });
    tokens[role] = res.body.token;
  }
  let n = 0;
  const freshTable = async () => store.createTable(restaurantId, `CFM${(n += 1)}`);
  const order = (qrToken: string, deviceToken: string, extra: Record<string, unknown> = {}) =>
    request(app)
      .post(`/guest/${qrToken}/orders`)
      .send({ items: [{ menuItemId, quantity: 1 }], deviceToken, ...extra });
  const auth = (role: string) => ({ Authorization: `Bearer ${tokens[role]}` });
  const serveAll = async (sessionId: string) => {
    for (const o of await store.listOrdersBySession(sessionId)) {
      if (o.status !== 'cancelled') await store.updateOrderStatus(o.id, 'served');
    }
  };
  const makeBill = async (sessionId: string) => {
    await serveAll(sessionId);
    const res = await request(app)
      .post(`/staff/sessions/${sessionId}/bill`)
      .set(auth('cashier'))
      .send({});
    expect([200, 201]).toContain(res.status);
    return res.body.bill;
  };
  return { app, store, restaurantId, menuItemId, tokens, freshTable, order, auth, makeBill, serveAll };
}

describe('confirm mode (default): dusra device pending, block nahi', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  beforeAll(async () => { ctx = await makeApp(); });

  it('Allow par order judta hai, Reject par order banta hi nahi + cooldown', async () => {
    const table = await ctx.freshTable();
    const first = await ctx.order(table.qrToken, 'device-primary-a1');
    expect(first.status).toBe(201);
    // Same device repeat — bina rukawat.
    const repeat = await ctx.order(table.qrToken, 'device-primary-a1');
    expect(repeat.status).toBe(201);

    const pending = await ctx.order(table.qrToken, 'device-second-a1');
    expect(pending.status).toBe(202);
    expect(pending.body.request.reason).toBe('occupied');
    const requestId = pending.body.request.id;

    // Ek pending per table: teesra device abhi nahi ghus sakta.
    const third = await ctx.order(table.qrToken, 'device-third-a1');
    expect(third.status).toBe(409);
    expect(third.body.error.code).toBe('PENDING_EXISTS');
    // Wahi device dobara bheje to wahi request (duplicate).
    const again = await ctx.order(table.qrToken, 'device-second-a1');
    expect(again.status).toBe(202);
    expect(again.body.request.id).toBe(requestId);
    expect(again.body.duplicate).toBe(true);

    // Kitchen decide nahi kar sakta.
    const kitchenTry = await request(ctx.app)
      .post(`/staff/order-requests/${requestId}/allow`)
      .set(ctx.auth('kitchen')).send({});
    expect(kitchenTry.status).toBe(403);

    // Guest poll: abhi pending.
    const poll = await request(ctx.app)
      .get(`/guest/${table.qrToken}/order-requests/${requestId}`)
      .set('x-device-token', 'device-second-a1');
    expect(poll.body.request.status).toBe('pending');
    expect(poll.body.order).toBeNull();
    // Dusra device request nahi dekh sakta.
    const spy = await request(ctx.app)
      .get(`/guest/${table.qrToken}/order-requests/${requestId}`)
      .set('x-device-token', 'device-spy-a1');
    expect(spy.status).toBe(404);

    // Reminder 2 min se pehle nahi jaata.
    const remind = await request(ctx.app)
      .post(`/guest/${table.qrToken}/order-requests/${requestId}/remind`)
      .set('x-device-token', 'device-second-a1').send({});
    expect(remind.body.reminded).toBe(false);

    // Staff Allow → order session me jud gaya.
    const allowed = await request(ctx.app)
      .post(`/staff/order-requests/${requestId}/allow`)
      .set(ctx.auth('waiter')).send({});
    expect(allowed.status).toBe(200);
    expect(allowed.body.order.sessionId).toBe(first.body.session.id);
    const orders = await ctx.store.listOrdersBySession(first.body.session.id);
    expect(orders).toHaveLength(3);

    // Dobara decide nahi hota.
    const reDecide = await request(ctx.app)
      .post(`/staff/order-requests/${requestId}/reject`)
      .set(ctx.auth('waiter')).send({});
    expect(reDecide.status).toBe(409);

    // Audit log me created + allowed dono hain.
    const audit = await request(ctx.app)
      .get('/staff/audit-log').set(ctx.auth('admin'));
    const actions = audit.body.entries.map((e: any) => e.action);
    expect(actions).toContain('order_request_created');
    expect(actions).toContain('order_request_allowed');
  });

  it('Reject: polite status, order nahi banta, turant retry par cooldown', async () => {
    const table = await ctx.freshTable();
    const first = await ctx.order(table.qrToken, 'device-primary-b1');
    const pending = await ctx.order(table.qrToken, 'device-fake-b1');
    const rejected = await request(ctx.app)
      .post(`/staff/order-requests/${pending.body.request.id}/reject`)
      .set(ctx.auth('cashier')).send({});
    expect(rejected.status).toBe(200);
    expect(rejected.body.request.status).toBe('rejected');
    expect(rejected.body.order).toBeNull();
    expect(await ctx.store.listOrdersBySession(first.body.session.id)).toHaveLength(1);

    const poll = await request(ctx.app)
      .get(`/guest/${table.qrToken}/order-requests/${pending.body.request.id}`)
      .set('x-device-token', 'device-fake-b1');
    expect(poll.body.request.status).toBe('rejected');

    const retry = await ctx.order(table.qrToken, 'device-fake-b1');
    expect(retry.status).toBe(429);
    expect(retry.body.error.code).toBe('REJECT_COOLDOWN');
  });

  it('race: do device ek saath — ek pending, dusra PENDING_EXISTS', async () => {
    const table = await ctx.freshTable();
    await ctx.order(table.qrToken, 'device-primary-c1');
    const [a, b] = await Promise.all([
      ctx.order(table.qrToken, 'device-race-c1'),
      ctx.order(table.qrToken, 'device-race-c2'),
    ]);
    const statuses = [a.status, b.status].sort();
    expect(statuses).toEqual([202, 409]);
    const active = await ctx.store.listPendingOrderRequests(ctx.restaurantId);
    expect(active.filter((r) => r.tableId === table.id)).toHaveLength(1);
  });
});

describe('bill pending: staff confirm + bill clear tak hold', () => {
  it('Allow ke baad bhi order bill clear hone par hi banta hai (naya session)', async () => {
    const ctx = await makeApp();
    const table = await ctx.freshTable();
    const first = await ctx.order(table.qrToken, 'device-primary-d1');
    const bill = await ctx.makeBill(first.body.session.id);

    // Primary device bhi bill ke baad seedha order nahi kar sakta.
    const pending = await ctx.order(table.qrToken, 'device-primary-d1');
    expect(pending.status).toBe(202);
    expect(pending.body.request.reason).toBe('bill_pending');

    const allowed = await request(ctx.app)
      .post(`/staff/order-requests/${pending.body.request.id}/allow`)
      .set(ctx.auth('waiter')).send({});
    expect(allowed.status).toBe(200);
    expect(allowed.body.order).toBeNull();
    expect(allowed.body.request.hold).toBe(true);

    // Bill clear se pehle poll: hold hi rahega, order nahi.
    const pollHold = await request(ctx.app)
      .get(`/guest/${table.qrToken}/order-requests/${pending.body.request.id}`)
      .set('x-device-token', 'device-primary-d1');
    expect(pollHold.body.order).toBeNull();
    expect(pollHold.body.request.hold).toBe(true);

    // Bill pay → session band. Ab poll order bana dega naye session me.
    const paid = await request(ctx.app)
      .post(`/staff/bills/${bill.id}/pay`)
      .set(ctx.auth('cashier')).send({ method: 'cash' });
    expect(paid.status).toBe(200);
    const pollDone = await request(ctx.app)
      .get(`/guest/${table.qrToken}/order-requests/${pending.body.request.id}`)
      .set('x-device-token', 'device-primary-d1');
    expect(pollDone.body.order.id).toBeTruthy();
    expect(pollDone.body.order.sessionId).not.toBe(first.body.session.id);
    expect(pollDone.body.request.status).toBe('approved');
  });
});

describe('malik modes: strict / open + PIN optional', () => {
  it('strict me purana block, open me seedha join, confirm wapas default', async () => {
    const ctx = await makeApp();
    const setMode = (mode: string, role = 'admin') =>
      request(ctx.app).patch('/staff/settings/session-confirm')
        .set(ctx.auth(role)).send({ mode });
    expect((await setMode('strict', 'waiter')).status).toBe(403);
    expect((await setMode('strict')).body.sessionConfirmMode).toBe('strict');

    const table = await ctx.freshTable();
    await ctx.order(table.qrToken, 'device-primary-e1');
    const blocked = await ctx.order(table.qrToken, 'device-second-e1');
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('TABLE_OCCUPIED');

    await setMode('open');
    const joined = await ctx.order(table.qrToken, 'device-second-e1');
    expect(joined.status).toBe(201);

    // Open + bill pending: staff confirm nahi, seedha hold.
    const bill = await ctx.makeBill(joined.body.session.id);
    const hold = await ctx.order(table.qrToken, 'device-second-e1');
    expect(hold.status).toBe(202);
    expect(hold.body.request.status).toBe('approved');
    expect(hold.body.request.hold).toBe(true);
    await request(ctx.app).post(`/staff/bills/${bill.id}/pay`)
      .set(ctx.auth('cashier')).send({ method: 'cash' });
    const done = await request(ctx.app)
      .get(`/guest/${table.qrToken}/order-requests/${hold.body.request.id}`)
      .set('x-device-token', 'device-second-e1');
    expect(done.body.order.id).toBeTruthy();

    await setMode('confirm');
    const view = await request(ctx.app).get(`/guest/${table.qrToken}`);
    expect(view.body.sessionConfirmMode).toBe('confirm');
  });

  it('sahi Table PIN dusre device ko seedha join karata hai (confirm bypass)', async () => {
    const ctx = await makeApp();
    const table = await ctx.freshTable();
    await request(ctx.app).patch('/staff/settings/pin-mode')
      .set(ctx.auth('admin')).send({ enabled: true });
    const opened = await request(ctx.app)
      .post(`/staff/tables/${table.id}/open-session`)
      .set(ctx.auth('waiter')).send({});
    const pin = opened.body.session.pin;
    const first = await ctx.order(table.qrToken, 'device-primary-f1', { pin });
    expect(first.status).toBe(201);
    const second = await ctx.order(table.qrToken, 'device-second-f1', { pin });
    expect(second.status).toBe(201);
    expect(second.body.session.id).toBe(first.body.session.id);
  });
});
