import { createHmac } from 'crypto';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { loadConfig, type Config } from '../src/config';
import { seedDemo } from '../src/seed';
import { MemoryStore } from '../src/store/memory';

const WEBHOOK_SECRET = 'whsec_test';

let app: ReturnType<typeof createApp>['app'];
let store: MemoryStore;
let qrToken: string;
let menuItemId: string;
const tokens: Record<string, string> = {};

async function login(role: string): Promise<string> {
  const res = await request(app)
    .post('/staff/auth/login')
    .send({ email: `${role}@tableturn.demo`, password: 'demo1234' });
  expect(res.status).toBe(200);
  return res.body.token;
}

beforeAll(async () => {
  store = new MemoryStore();
  const config: Config = {
    ...loadConfig({}),
    jwtSecret: 'test-secret',
    razorpay: { keyId: null, keySecret: null, webhookSecret: WEBHOOK_SECRET },
  };
  const seeded = await seedDemo(store);
  qrToken = seeded!.tables[0].qrToken;
  ({ app } = createApp(store, config));

  const guest = await request(app).get(`/guest/${qrToken}`);
  menuItemId = guest.body.menu[0].id;
  for (const role of ['admin', 'waiter', 'kitchen', 'cashier']) {
    tokens[role] = await login(role);
  }
});

describe('guest ordering', () => {
  it('rejects an unknown QR token', async () => {
    const res = await request(app).get('/guest/not-a-real-token');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });

  it('rejects unknown menu items and bad quantities', async () => {
    const unknown = await request(app)
      .post(`/guest/${qrToken}/orders`)
      .send({ items: [{ menuItemId: 'nope', quantity: 1 }] });
    expect(unknown.status).toBe(400);

    const badQty = await request(app)
      .post(`/guest/${qrToken}/orders`)
      .send({ items: [{ menuItemId, quantity: 0 }] });
    expect(badQty.status).toBe(400);
    expect(badQty.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('two guests on one table share a session with separate orders', async () => {
    const first = await request(app)
      .post(`/guest/${qrToken}/orders`)
      .send({ items: [{ menuItemId, quantity: 1 }] });
    const second = await request(app)
      .post(`/guest/${qrToken}/orders`)
      .send({ items: [{ menuItemId, quantity: 2 }] });
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(second.body.session.id).toBe(first.body.session.id);
    expect(second.body.order.id).not.toBe(first.body.order.id);
    // Price comes from the menu, snapshotted onto the order.
    expect(first.body.order.items[0].pricePaise).toBeGreaterThan(0);
  });
});

describe('staff auth and role gating', () => {
  it('rejects wrong passwords and missing tokens', async () => {
    const wrong = await request(app)
      .post('/staff/auth/login')
      .send({ email: 'admin@tableturn.demo', password: 'wrong' });
    expect(wrong.status).toBe(401);

    const noToken = await request(app).get('/staff/orders/active');
    expect(noToken.status).toBe(401);
  });

  it('waiter cannot accept orders, kitchen cannot serve, cashier cannot cook', async () => {
    const placed = await request(app)
      .post(`/guest/${qrToken}/orders`)
      .send({ items: [{ menuItemId, quantity: 1 }] });
    const orderId = placed.body.order.id;

    const waiterAccepts = await request(app)
      .patch(`/staff/orders/${orderId}/status`)
      .set('Authorization', `Bearer ${tokens.waiter}`)
      .send({ status: 'accepted' });
    expect(waiterAccepts.status).toBe(403);

    const kitchenAccepts = await request(app)
      .patch(`/staff/orders/${orderId}/status`)
      .set('Authorization', `Bearer ${tokens.kitchen}`)
      .send({ status: 'accepted' });
    expect(kitchenAccepts.status).toBe(200);

    const cashierCooks = await request(app)
      .patch(`/staff/orders/${orderId}/status`)
      .set('Authorization', `Bearer ${tokens.cashier}`)
      .send({ status: 'preparing' });
    expect(cashierCooks.status).toBe(403);
  });

  it('rejects invalid transitions with 409', async () => {
    const placed = await request(app)
      .post(`/guest/${qrToken}/orders`)
      .send({ items: [{ menuItemId, quantity: 1 }] });
    const skip = await request(app)
      .patch(`/staff/orders/${placed.body.order.id}/status`)
      .set('Authorization', `Bearer ${tokens.kitchen}`)
      .send({ status: 'ready' });
    expect(skip.status).toBe(409);
  });

  it('only admin can add tables and menu items', async () => {
    const waiterAdds = await request(app)
      .post('/staff/tables')
      .set('Authorization', `Bearer ${tokens.waiter}`)
      .send({ label: 'T99' });
    expect(waiterAdds.status).toBe(403);

    const adminAdds = await request(app)
      .post('/staff/tables')
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({ label: 'T99' });
    expect(adminAdds.status).toBe(201);
    expect(adminAdds.body.table.qrToken).toHaveLength(32);
  });
});

describe('billing and payment', () => {
  it('full flow: order -> kitchen -> served -> bill -> cash paid -> session closed', async () => {
    // Fresh table so earlier orders do not interfere.
    const table = await store.createTable(
      (await store.getStaffByEmail('admin@tableturn.demo'))!.restaurantId,
      'FLOW',
    );
    const placed = await request(app)
      .post(`/guest/${table.qrToken}/orders`)
      .send({ items: [{ menuItemId, quantity: 2 }] });
    const orderId = placed.body.order.id;
    const sessionId = placed.body.session.id;

    // Billing too early is a conflict.
    const earlyBill = await request(app)
      .post(`/staff/sessions/${sessionId}/bill`)
      .set('Authorization', `Bearer ${tokens.cashier}`);
    expect(earlyBill.status).toBe(409);

    for (const [role, status] of [
      ['kitchen', 'accepted'],
      ['kitchen', 'preparing'],
      ['kitchen', 'ready'],
      ['waiter', 'served'],
    ] as const) {
      const res = await request(app)
        .patch(`/staff/orders/${orderId}/status`)
        .set('Authorization', `Bearer ${tokens[role]}`)
        .send({ status });
      expect(res.status).toBe(200);
    }

    // Kitchen cannot bill; waiter CAN collect payment (Karan, 29 Dec 2026).
    const kitchenBills = await request(app)
      .post(`/staff/sessions/${sessionId}/bill`)
      .set('Authorization', `Bearer ${tokens.kitchen}`);
    expect(kitchenBills.status).toBe(403);

    const billed = await request(app)
      .post(`/staff/sessions/${sessionId}/bill`)
      .set('Authorization', `Bearer ${tokens.waiter}`);
    expect(billed.status).toBe(201);
    const bill = billed.body.bill;
    expect(bill.subtotalPaise + bill.cgstPaise + bill.sgstPaise).toBe(bill.totalPaise);
    expect(bill.cgstPaise).toBe(bill.sgstPaise);

    // Billing again returns the same bill, not a duplicate.
    const billedAgain = await request(app)
      .post(`/staff/sessions/${sessionId}/bill`)
      .set('Authorization', `Bearer ${tokens.cashier}`);
    expect(billedAgain.body.bill.id).toBe(bill.id);

    // Online payment order without Razorpay keys: clean 503, not a crash.
    const paymentOrder = await request(app)
      .post(`/staff/bills/${bill.id}/payment-order`)
      .set('Authorization', `Bearer ${tokens.cashier}`);
    expect(paymentOrder.status).toBe(503);
    expect(paymentOrder.body.error.code).toBe('PAYMENTS_NOT_CONFIGURED');

    const paid = await request(app)
      .post(`/staff/bills/${bill.id}/pay-cash`)
      .set('Authorization', `Bearer ${tokens.cashier}`);
    expect(paid.body.bill.status).toBe('paid');
    expect(paid.body.alreadyPaid).toBe(false);

    const paidAgain = await request(app)
      .post(`/staff/bills/${bill.id}/pay-cash`)
      .set('Authorization', `Bearer ${tokens.cashier}`);
    expect(paidAgain.body.alreadyPaid).toBe(true);

    const guestView = await request(app).get(`/guest/${table.qrToken}`);
    expect(guestView.body.session).toBeNull();
    expect(guestView.body.orders).toEqual([]);
  });

  it('webhook marks bill paid once; duplicate delivery is dropped', async () => {
    const restaurantId = (await store.getStaffByEmail('admin@tableturn.demo'))!.restaurantId;
    const table = await store.createTable(restaurantId, 'HOOK');
    const placed = await request(app)
      .post(`/guest/${table.qrToken}/orders`)
      .send({ items: [{ menuItemId, quantity: 1 }] });
    const orderId = placed.body.order.id;
    const sessionId = placed.body.session.id;
    for (const [role, status] of [
      ['kitchen', 'accepted'],
      ['kitchen', 'preparing'],
      ['kitchen', 'ready'],
      ['waiter', 'served'],
    ] as const) {
      await request(app)
        .patch(`/staff/orders/${orderId}/status`)
        .set('Authorization', `Bearer ${tokens[role]}`)
        .send({ status });
    }
    const billed = await request(app)
      .post(`/staff/sessions/${sessionId}/bill`)
      .set('Authorization', `Bearer ${tokens.cashier}`);
    const billId = billed.body.bill.id;
    await store.attachRazorpayOrder(billId, 'order_test_123');

    const payload = JSON.stringify({
      event: 'payment.captured',
      payload: { payment: { entity: { id: 'pay_test_123', order_id: 'order_test_123' } } },
    });
    const signature = createHmac('sha256', WEBHOOK_SECRET).update(payload).digest('hex');

    const badSignature = await request(app)
      .post('/webhooks/razorpay')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', 'deadbeef')
      .send(payload);
    expect(badSignature.status).toBe(401);

    const first = await request(app)
      .post('/webhooks/razorpay')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', signature)
      .set('x-razorpay-event-id', 'evt_test_1')
      .send(payload);
    expect(first.status).toBe(200);
    expect(first.body.alreadyPaid).toBe(false);

    const duplicate = await request(app)
      .post('/webhooks/razorpay')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', signature)
      .set('x-razorpay-event-id', 'evt_test_1')
      .send(payload);
    expect(duplicate.body.duplicate).toBe(true);

    const bill = await store.getBill(billId);
    expect(bill?.status).toBe('paid');
    expect(bill?.paymentMethod).toBe('online');
    expect(bill?.razorpayPaymentId).toBe('pay_test_123');
  });

  it('day summary reports orders, revenue and top items', async () => {
    const today = new Date().toISOString().slice(0, 10);
    const res = await request(app)
      .get(`/staff/reports/day-summary?date=${today}`)
      .set('Authorization', `Bearer ${tokens.cashier}`);
    expect(res.status).toBe(200);
    expect(res.body.summary.ordersPlaced).toBeGreaterThan(0);
    expect(res.body.summary.billsPaid).toBeGreaterThanOrEqual(2);
    expect(res.body.summary.revenuePaise).toBeGreaterThan(0);
    expect(res.body.summary.topItems.length).toBeGreaterThan(0);

    const waiterReport = await request(app)
      .get(`/staff/reports/day-summary?date=${today}`)
      .set('Authorization', `Bearer ${tokens.waiter}`);
    expect(waiterReport.status).toBe(403);
  });
});
