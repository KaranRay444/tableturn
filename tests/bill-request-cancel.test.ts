import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { loadConfig, type Config } from '../src/config';
import { MemoryStore } from '../src/store/memory';

/**
 * Karan, 29 Dec 2026 live test:
 * 1. "Order serve hone k baad payment collection nhi aa rha h" — guest can
 *    request the bill themselves after all served; waiter can collect.
 * 2. "cancel reson bhi nhi puchh rha" — staff cancel requires a reason,
 *    stored + visible to guest + day summary.
 * 3. Audit fixes: admin restaurant name/GST edit, friendly 404.
 */

let app: ReturnType<typeof createApp>['app'];
let adminToken: string;
let waiterToken: string;
let kitchenToken: string;
let qrTokens: string[] = [];
let menuItemId: string;
const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

async function login(email: string, password: string): Promise<string> {
  const res = await request(app).post('/staff/auth/login').send({ email, password });
  expect(res.status).toBe(200);
  return res.body.token;
}

let seq = 0;
async function placeOrder(tableIdx: number, device: string) {
  seq += 1;
  const res = await request(app)
    .post(`/guest/${qrTokens[tableIdx]}/orders`)
    .set('x-device-token', device)
    .send({
      items: [{ menuItemId, quantity: 1 }],
      deviceToken: device,
      clientOrderId: `bill-req-${seq}-order`,
    });
  expect(res.status).toBe(201);
  return res.body.order.id as string;
}

async function advance(orderId: string, token: string, status: string, extra = {}) {
  return request(app)
    .patch(`/staff/orders/${orderId}/status`)
    .set(auth(token))
    .send({ status, ...extra });
}

async function serveFully(orderId: string) {
  for (const [token, status] of [
    [kitchenToken, 'accepted'],
    [kitchenToken, 'preparing'],
    [kitchenToken, 'ready'],
    [waiterToken, 'served'],
  ] as const) {
    const res = await advance(orderId, token, status);
    expect(res.status).toBe(200);
  }
}

beforeAll(async () => {
  const config: Config = {
    ...loadConfig({}),
    ownerEmail: 'owner@billreq.example',
    ownerPassword: 'owner-secret-123',
  };
  app = createApp(new MemoryStore(), config).app;
  const owner = await request(app)
    .post('/owner/api/auth/login')
    .send({ email: 'owner@billreq.example', password: 'owner-secret-123' });
  const created = await request(app)
    .post('/owner/api/restaurants')
    .set(auth(owner.body.token))
    .send({
      name: 'Bill Req Dhaba',
      gstRateBps: 500,
      tableCount: 4,
      adminEmail: 'admin@billreq.example',
      adminPassword: 'test-admin-123',
      planStatus: 'trial',
    });
  expect(created.status).toBe(201);
  const restaurantId = created.body.restaurant.id;
  qrTokens = created.body.tables.map((t: { qrToken: string }) => t.qrToken);
  for (const role of ['waiter', 'kitchen']) {
    await request(app)
      .post(`/owner/api/restaurants/${restaurantId}/staff`)
      .set(auth(owner.body.token))
      .send({ email: `${role}@billreq.example`, password: `${role}-pass-123`, role });
  }
  adminToken = await login('admin@billreq.example', 'test-admin-123');
  waiterToken = await login('waiter@billreq.example', 'waiter-pass-123');
  kitchenToken = await login('kitchen@billreq.example', 'kitchen-pass-123');
  const item = await request(app)
    .post('/staff/menu')
    .set(auth(adminToken))
    .send({ name: 'Masala Dosa', pricePaise: 14900, category: 'Main' });
  menuItemId = item.body.item.id;
});

describe('guest bill request after served', () => {
  it('served -> guest taps Pay -> bill + methods; idempotent; stranger blocked', async () => {
    const device = 'guest-phone-aaaa1111';
    const orderId = await placeOrder(0, device);

    // Not served yet: bill request refused with friendly message.
    const early = await request(app)
      .post(`/guest/${qrTokens[0]}/bill/request`)
      .set('x-device-token', device)
      .send({ deviceToken: device });
    expect(early.status).toBe(409);

    await serveFully(orderId);

    // Stranger phone cannot create/see the bill.
    const stranger = await request(app)
      .post(`/guest/${qrTokens[0]}/bill/request`)
      .set('x-device-token', 'stranger-phone-zzzz9999')
      .send({ deviceToken: 'stranger-phone-zzzz9999' });
    expect(stranger.status).toBe(403);

    const asked = await request(app)
      .post(`/guest/${qrTokens[0]}/bill/request`)
      .set('x-device-token', device)
      .send({ deviceToken: device });
    expect(asked.status).toBe(201);
    expect(asked.body.bill.status).toBe('unpaid');
    expect(asked.body.bill.totalPaise).toBeGreaterThan(14900);

    // Double-tap: same bill, no duplicate.
    const again = await request(app)
      .post(`/guest/${qrTokens[0]}/bill/request`)
      .set('x-device-token', device)
      .send({ deviceToken: device });
    expect(again.status).toBe(200);
    expect(again.body.bill.id).toBe(asked.body.bill.id);
    expect(again.body.duplicate).toBe(true);

    // Guest state now carries bill + payment methods (cash/card default).
    const guest = await request(app).get(`/guest/${qrTokens[0]}`).set('x-device-token', device);
    expect(guest.body.bill.id).toBe(asked.body.bill.id);
    expect(guest.body.payment.methods).toContain('cash');

    // Bill ke baad naya order block nahi — staff confirm + bill clear tak
    // hold (dubara-order algorithm). Order abhi banta nahi.
    const blocked = await request(app)
      .post(`/guest/${qrTokens[0]}/orders`)
      .set('x-device-token', device)
      .send({ items: [{ menuItemId, quantity: 1 }], deviceToken: device, clientOrderId: 'bill-req-blocked-1' });
    expect(blocked.status).toBe(202);
    expect(blocked.body.request.reason).toBe('bill_pending');
    expect(blocked.body.order).toBeUndefined();

    const paid = await request(app)
      .post(`/staff/bills/${asked.body.bill.id}/pay`)
      .set(auth(waiterToken))
      .send({ method: 'cash' });
    expect(paid.status).toBe(200);
    expect(paid.body.bill.status).toBe('paid');
  });

  it('kitchen cannot bill or collect; waiter can generate bill from floor', async () => {
    const device = 'guest-phone-bbbb2222';
    const orderId = await placeOrder(1, device);
    await serveFully(orderId);
    const tables = await request(app).get('/staff/tables').set(auth(waiterToken));
    const table = tables.body.tables.find((t: { session: unknown }) => t.session);
    const sessionId = table.session.id;

    const kitchenBill = await request(app)
      .post(`/staff/sessions/${sessionId}/bill`)
      .set(auth(kitchenToken))
      .send({});
    expect(kitchenBill.status).toBe(403);

    const waiterBill = await request(app)
      .post(`/staff/sessions/${sessionId}/bill`)
      .set(auth(waiterToken))
      .send({});
    expect(waiterBill.status).toBe(201);
  });
});

describe('cancel reason required', () => {
  it('cancel without reason rejected; with reason stored + guest + summary visible', async () => {
    const device = 'guest-phone-cccc3333';
    const orderId = await placeOrder(2, device);

    const noReason = await advance(orderId, waiterToken, 'cancelled');
    expect(noReason.status).toBe(400);
    expect(noReason.body.error.message).toContain('reason');

    const withReason = await advance(orderId, waiterToken, 'cancelled', {
      cancelReason: 'Item out of stock hai',
    });
    expect(withReason.status).toBe(200);
    expect(withReason.body.order.status).toBe('cancelled');
    expect(withReason.body.order.cancelReason).toBe('Item out of stock hai');
    expect(withReason.body.order.cancelledBy).toBe('waiter@billreq.example');
    expect(withReason.body.order.cancelledAt).toBeTruthy();

    const guest = await request(app).get(`/guest/${qrTokens[2]}`).set('x-device-token', device);
    const cancelled = guest.body.orders.find((o: { id: string }) => o.id === orderId);
    expect(cancelled.cancelReason).toBe('Item out of stock hai');

    const today = new Date().toISOString().slice(0, 10);
    const summary = await request(app)
      .get(`/staff/reports/day-summary?date=${today}`)
      .set(auth(adminToken));
    expect(summary.status).toBe(200);
    const entry = summary.body.summary.cancelledOrders.find(
      (o: { id: string }) => o.id === orderId,
    );
    expect(entry).toMatchObject({ reason: 'Item out of stock hai', totalPaise: 14900 });
  });

  it('kitchen still cannot cancel', async () => {
    const orderId = await placeOrder(3, 'guest-phone-dddd4444');
    const res = await advance(orderId, kitchenToken, 'cancelled', {
      cancelReason: 'Customer ne mana kiya',
    });
    expect(res.status).toBe(403);
  });
});

describe('audit fixes', () => {
  it('admin edits restaurant name + GST; waiter denied', async () => {
    const denied = await request(app)
      .patch('/staff/settings/restaurant')
      .set(auth(waiterToken))
      .send({ name: 'Hack Dhaba' });
    expect(denied.status).toBe(403);

    const ok = await request(app)
      .patch('/staff/settings/restaurant')
      .set(auth(adminToken))
      .send({ name: 'Bill Req Family Dhaba', gstRateBps: 1200 });
    expect(ok.status).toBe(200);
    // Batch A: profile also carries open/closed state for the admin tab.
    expect(ok.body.restaurant).toEqual({
      name: 'Bill Req Family Dhaba',
      gstRateBps: 1200,
      isOpen: true,
      openingHoursNote: null,
    });

    const bad = await request(app)
      .patch('/staff/settings/restaurant')
      .set(auth(adminToken))
      .send({ gstRateBps: 9900 });
    expect(bad.status).toBe(400);
  });

  it('unknown page gets friendly Hinglish 404, API keeps JSON', async () => {
    const page = await request(app).get('/koi-page-nahi');
    expect(page.status).toBe(404);
    expect(page.text).toContain('Ye page nahi mila');
    const api = await request(app).get('/staff/unknown-thing').set(auth(adminToken));
    expect(api.status).toBe(404);
    expect(api.body.error).toBeTruthy();
  });
});
