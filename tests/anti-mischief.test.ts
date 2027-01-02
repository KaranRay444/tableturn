import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { loadConfig, type Config } from '../src/config';
import { seedDemo } from '../src/seed';
import { MemoryStore } from '../src/store/memory';

/**
 * Anti-mischief + dubara-order algorithm (29 Dec 2026): pehla device
 * primary, wahi device repeat bina rukawat; dusra device block nahi —
 * order staff confirmation pending hota hai (Allow/Reject). Strict/open
 * modes, optional Table PIN, rate limit, staff kick, first-order verify.
 */

const config: Config = { ...loadConfig({}), jwtSecret: 'test-secret' };

async function makeApp() {
  const store = new MemoryStore();
  const seeded = await seedDemo(store);
  const { app } = createApp(store, config);
  const restaurantId = (await store.getStaffByEmail('admin@tableturn.demo'))!.restaurantId;
  const guest = await request(app).get(`/guest/${seeded!.tables[0].qrToken}`);
  const menuItemId = guest.body.menu[0].id as string;
  const tokens: Record<string, string> = {};
  for (const role of ['admin', 'waiter', 'kitchen', 'cashier']) {
    const res = await request(app)
      .post('/staff/auth/login')
      .send({ email: `${role}@tableturn.demo`, password: 'demo1234' });
    tokens[role] = res.body.token;
  }
  let n = 0;
  const freshTable = async () => store.createTable(restaurantId, `SEC${(n += 1)}`);
  const order = (qrToken: string, deviceToken: string, extra: Record<string, unknown> = {}) =>
    request(app)
      .post(`/guest/${qrToken}/orders`)
      .send({ items: [{ menuItemId, quantity: 1 }], deviceToken, ...extra });
  return { app, store, restaurantId, menuItemId, tokens, freshTable, order };
}

describe('session device lock', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  beforeAll(async () => {
    ctx = await makeApp();
  });

  it('first device primary; dusra device pending confirmation me jaata hai, bill nahi dikhta', async () => {
    const table = await ctx.freshTable();
    const first = await ctx.order(table.qrToken, 'device-genuine-1');
    expect(first.status).toBe(201);
    expect(first.body.order.isFirstInSession).toBe(true);
    // Device hashes never leak to clients.
    expect(first.body.order.deviceTokenHash).toBeUndefined();
    expect(first.body.session.deviceTokenHashes).toBeUndefined();
    expect(first.body.session.pin).toBeUndefined();

    const mischief = await ctx.order(table.qrToken, 'device-mischief-1');
    expect(mischief.status).toBe(202);
    expect(mischief.body.status).toBe('pending_confirmation');
    expect(mischief.body.request.status).toBe('pending');
    expect(mischief.body.order).toBeUndefined();

    // No device token at all cannot hijack a bound session either.
    const anonymous = await request(ctx.app)
      .post(`/guest/${table.qrToken}/orders`)
      .send({ items: [{ menuItemId: ctx.menuItemId, quantity: 1 }] });
    expect(anonymous.status).toBe(403);
    expect(anonymous.body.error.code).toBe('TABLE_OCCUPIED');

    // The other phone sees "occupied" and none of the session's orders.
    const view = await request(ctx.app)
      .get(`/guest/${table.qrToken}`)
      .set('x-device-token', 'device-mischief-1');
    expect(view.body.tableOccupied).toBe(true);
    expect(view.body.tableState).toBe('occupied');
    expect(view.body.deviceState).toBe('pending');
    expect(view.body.deviceApproved).toBe(false);
    expect(view.body.canOrder).toBe(true);
    expect(view.body.orders).toEqual([]);
    expect(view.body.bill).toBeNull();

    // Genuine device keeps ordering smoothly, no PIN, no friction.
    const second = await ctx.order(table.qrToken, 'device-genuine-1');
    expect(second.status).toBe(201);
    expect(second.body.order.isFirstInSession).toBe(false);
    expect(second.body.session.id).toBe(first.body.session.id);
  });

  it('staff Allow karte hi pending order session me jud jaata hai', async () => {
    const table = await ctx.freshTable();
    await ctx.order(table.qrToken, 'device-owner-22');
    const pending = await ctx.order(table.qrToken, 'device-family-22');
    expect(pending.status).toBe(202);

    const tables = await request(ctx.app)
      .get('/staff/tables')
      .set('Authorization', `Bearer ${ctx.tokens.waiter}`);
    const row = tables.body.tables.find((t: any) => t.id === table.id);
    expect(row.session.pendingDeviceCount).toBe(1);
    const mine = tables.body.pendingOrderRequests.filter((r: any) => r.tableId === table.id);
    expect(mine).toHaveLength(1);
    expect(mine[0].tableLabel).toBe(table.label);

    const allowed = await request(ctx.app)
      .post(`/staff/order-requests/${pending.body.request.id}/allow`)
      .set('Authorization', `Bearer ${ctx.tokens.waiter}`)
      .send({});
    expect(allowed.status).toBe(200);
    expect(allowed.body.request.status).toBe('approved');
    expect(allowed.body.order.id).toBeTruthy();
    expect(allowed.body.session.deviceCount).toBe(2);

    // Ab family device bhi primary ki tarah repeat order kar sakta hai.
    const joined = await ctx.order(table.qrToken, 'device-family-22');
    expect(joined.status).toBe(201);
  });

  it('allow-device with nobody waiting opens a join window for the next phone', async () => {
    const table = await ctx.freshTable();
    const first = await ctx.order(table.qrToken, 'device-owner-33');
    const allowed = await request(ctx.app)
      .post(`/staff/sessions/${first.body.session.id}/allow-device`)
      .set('Authorization', `Bearer ${ctx.tokens.cashier}`)
      .send({});
    expect(allowed.status).toBe(200);
    expect(allowed.body.session.joinWindowUntil).toBeTruthy();

    const joined = await ctx.order(table.qrToken, 'device-friend-33');
    expect(joined.status).toBe(201);
    expect(joined.body.session.id).toBe(first.body.session.id);
  });

  it('reject-device clears waiting phones and closes the join window', async () => {
    const table = await ctx.freshTable();
    const first = await ctx.order(table.qrToken, 'device-owner-55');
    await request(ctx.app)
      .post(`/staff/sessions/${first.body.session.id}/allow-device`)
      .set('Authorization', `Bearer ${ctx.tokens.waiter}`).send({});
    const rejected = await request(ctx.app)
      .post(`/staff/sessions/${first.body.session.id}/reject-device`)
      .set('Authorization', `Bearer ${ctx.tokens.waiter}`).send({});
    expect(rejected.status).toBe(200);
    expect(rejected.body.session.pendingDeviceCount).toBe(0);
    expect(rejected.body.session.joinWindowUntil).toBeFalsy();
    // Kitchen cannot reject devices.
    const kitchen = await request(ctx.app)
      .post(`/staff/sessions/${first.body.session.id}/reject-device`)
      .set('Authorization', `Bearer ${ctx.tokens.kitchen}`).send({});
    expect(kitchen.status).toBe(403);
  });

  it('first order is flagged for kitchen verify; later orders are not', async () => {
    const table = await ctx.freshTable();
    await ctx.order(table.qrToken, 'device-verify-44');
    await ctx.order(table.qrToken, 'device-verify-44');
    const queue = await request(ctx.app)
      .get('/staff/kitchen/queue')
      .set('Authorization', `Bearer ${ctx.tokens.kitchen}`);
    const mine = queue.body.orders.filter((o: any) => o.tableId === table.id);
    expect(mine).toHaveLength(2);
    expect(mine[0].isFirstInSession).toBe(true);
    expect(mine[1].isFirstInSession).toBe(false);
    expect(mine[0].deviceTokenHash).toBeUndefined();
  });

  it('staff can kick a fake session instantly and the table frees up', async () => {
    const table = await ctx.freshTable();
    const fake = await ctx.order(table.qrToken, 'device-fake-55');
    expect(fake.status).toBe(201);

    const closed = await request(ctx.app)
      .post(`/staff/sessions/${fake.body.session.id}/close`)
      .set('Authorization', `Bearer ${ctx.tokens.waiter}`)
      .send({});
    expect(closed.status).toBe(200);
    expect(closed.body.cancelledOrderIds).toContain(fake.body.order.id);

    const order = await ctx.store.getOrder(fake.body.order.id);
    expect(order?.status).toBe('cancelled');

    // Table is free: a genuine guest starts a fresh session.
    const genuine = await ctx.order(table.qrToken, 'device-genuine-55');
    expect(genuine.status).toBe(201);
    expect(genuine.body.session.id).not.toBe(fake.body.session.id);
    expect(genuine.body.order.isFirstInSession).toBe(true);
  });

  it('duplicate clientOrderId returns the same order instead of double-ordering', async () => {
    const table = await ctx.freshTable();
    const first = await ctx.order(table.qrToken, 'device-dupe-66', {
      clientOrderId: 'checkout-attempt-1',
    });
    const retry = await ctx.order(table.qrToken, 'device-dupe-66', {
      clientOrderId: 'checkout-attempt-1',
    });
    expect(first.status).toBe(201);
    expect(retry.status).toBe(200);
    expect(retry.body.duplicate).toBe(true);
    expect(retry.body.order.id).toBe(first.body.order.id);
    const orders = await ctx.store.listOrdersBySession(first.body.session.id);
    expect(orders).toHaveLength(1);
  });
});

describe('Table PIN mode (admin toggle, default off)', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  beforeAll(async () => {
    ctx = await makeApp();
  });

  it('off by default: guest orders directly, no PIN anywhere', async () => {
    const table = await ctx.freshTable();
    const view = await request(ctx.app).get(`/guest/${table.qrToken}`);
    expect(view.body.pinModeEnabled).toBe(false);
    expect(view.body.needsPin).toBe(false);
    const placed = await ctx.order(table.qrToken, 'device-nopin-77');
    expect(placed.status).toBe(201);
  });

  it('on: staff open table, guest enters PIN once, then orders freely', async () => {
    const table = await ctx.freshTable();

    // Only admin can toggle PIN mode.
    const waiterToggle = await request(ctx.app)
      .patch('/staff/settings/pin-mode')
      .set('Authorization', `Bearer ${ctx.tokens.waiter}`)
      .send({ enabled: true });
    expect(waiterToggle.status).toBe(403);
    const on = await request(ctx.app)
      .patch('/staff/settings/pin-mode')
      .set('Authorization', `Bearer ${ctx.tokens.admin}`)
      .send({ enabled: true });
    expect(on.body.pinModeEnabled).toBe(true);

    // Table not opened by staff yet — guest cannot start a session.
    const tooEarly = await ctx.order(table.qrToken, 'device-pin-88');
    expect(tooEarly.status).toBe(409);
    expect(tooEarly.body.error.code).toBe('TABLE_NOT_OPEN');

    // Staff open the table; PIN is shown to staff only.
    const opened = await request(ctx.app)
      .post(`/staff/tables/${table.id}/open-session`)
      .set('Authorization', `Bearer ${ctx.tokens.waiter}`)
      .send({});
    expect(opened.status).toBe(201);
    const pin = opened.body.session.pin as string;
    expect(pin).toMatch(/^\d{4}$/);

    const guestView = await request(ctx.app)
      .get(`/guest/${table.qrToken}`)
      .set('x-device-token', 'device-pin-88');
    expect(guestView.body.pinModeEnabled).toBe(true);
    expect(guestView.body.needsPin).toBe(true);
    expect(guestView.body.session.pin).toBeUndefined();

    const noPin = await ctx.order(table.qrToken, 'device-pin-88');
    expect(noPin.status).toBe(403);
    expect(noPin.body.error.code).toBe('PIN_REQUIRED');

    const wrongPin = pin === '0000' ? '1111' : '0000';
    const wrong = await ctx.order(table.qrToken, 'device-pin-88', { pin: wrongPin });
    expect(wrong.status).toBe(403);
    expect(wrong.body.error.code).toBe('PIN_INVALID');

    const correct = await ctx.order(table.qrToken, 'device-pin-88', { pin });
    expect(correct.status).toBe(201);

    // Bound now: same phone orders again with no PIN.
    const again = await ctx.order(table.qrToken, 'device-pin-88');
    expect(again.status).toBe(201);

    // Another phone still needs the PIN (or staff approval).
    const stranger = await ctx.order(table.qrToken, 'device-stranger-88');
    expect(stranger.status).toBe(403);
    expect(stranger.body.error.code).toBe('PIN_REQUIRED');
    const strangerWithPin = await ctx.order(table.qrToken, 'device-stranger-88', { pin });
    expect(strangerWithPin.status).toBe(201);

    // PIN regenerates: old PIN dies for the next new device.
    const regen = await request(ctx.app)
      .post(`/staff/sessions/${opened.body.session.id}/regenerate-pin`)
      .set('Authorization', `Bearer ${ctx.tokens.waiter}`)
      .send({});
    expect(regen.status).toBe(200);
    expect(regen.body.session.pin).toMatch(/^\d{4}$/);

    // Turning PIN mode off restores direct ordering on a fresh table.
    const off = await request(ctx.app)
      .patch('/staff/settings/pin-mode')
      .set('Authorization', `Bearer ${ctx.tokens.admin}`)
      .send({ enabled: false });
    expect(off.body.pinModeEnabled).toBe(false);
    const table2 = await ctx.freshTable();
    const direct = await ctx.order(table2.qrToken, 'device-direct-88');
    expect(direct.status).toBe(201);
  });
});

describe('per-device rate limit', () => {
  it('caps one phone at 10 orders/minute on a table', async () => {
    const ctx = await makeApp();
    const table = await ctx.freshTable();
    let last: any;
    for (let i = 0; i < 11; i += 1) {
      last = await ctx.order(table.qrToken, 'device-spam-99');
      if (i < 10) expect(last.status).toBe(201);
    }
    expect(last.status).toBe(429);
    expect(last.body.error.code).toBe('RATE_LIMITED');
    expect(last.headers['retry-after']).toBeTruthy();
  });
});
