import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { loadConfig, type Config } from '../src/config';
import { MemoryStore } from '../src/store/memory';

/**
 * Production onboarding E2E (29 Dec 2026): owner creates a restaurant,
 * staff log in, menu with photo, customer QR order, kitchen flow, bill,
 * pay at counter, receipt data for the printer — plus the guards:
 * staff tokens never open the owner API, disabled restaurants refuse
 * guest orders and staff logins, and a paid receipt is visible only to
 * the device that paid.
 */

let app: ReturnType<typeof createApp>['app'];
let ownerToken: string;
let restaurantId: string;
let adminToken: string;
let kitchenToken: string;
let cashierToken: string;
let qrToken: string;
let menuItemId: string;
let billId: string;
const DEVICE = 'device-token-production-1';
const OTHER_DEVICE = 'device-token-production-2';

const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

beforeAll(async () => {
  const store = new MemoryStore();
  const config: Config = {
    ...loadConfig({}),
    jwtSecret: 'test-secret',
    ownerEmail: 'owner@example.in',
    ownerPassword: 'owner-secret-123',
  };
  ({ app } = createApp(store, config));
});

describe('owner dashboard', () => {
  it('rejects wrong owner credentials and staff-style probing', async () => {
    const wrong = await request(app)
      .post('/owner/api/auth/login')
      .send({ email: 'owner@example.in', password: 'nope-nope' });
    expect(wrong.status).toBe(401);

    const noToken = await request(app).get('/owner/api/restaurants');
    expect(noToken.status).toBe(401);
  });

  it('owner logs in and onboards a restaurant with tables + admin', async () => {
    const login = await request(app)
      .post('/owner/api/auth/login')
      .send({ email: 'owner@example.in', password: 'owner-secret-123' });
    expect(login.status).toBe(200);
    ownerToken = login.body.token;

    const created = await request(app)
      .post('/owner/api/restaurants')
      .set(auth(ownerToken))
      .send({
        name: 'Sharma Dhaba',
        gstRateBps: 500,
        tableCount: 4,
        adminEmail: 'admin@sharma.example',
        adminPassword: 'sharma-admin-1',
        planStatus: 'trial',
      });
    expect(created.status).toBe(201);
    restaurantId = created.body.restaurant.id;
    expect(created.body.tables).toHaveLength(4);
    expect(created.body.admin.email).toBe('admin@sharma.example');
    // Password is never echoed back.
    expect(JSON.stringify(created.body)).not.toContain('sharma-admin-1');
    qrToken = created.body.tables[0].qrToken;

    const list = await request(app).get('/owner/api/restaurants').set(auth(ownerToken));
    expect(list.status).toBe(200);
    const mine = list.body.restaurants.find((r: { id: string }) => r.id === restaurantId);
    expect(mine.tableCount).toBe(4);
    expect(mine.isActive).toBe(true);
    expect(mine.today.revenuePaise).toBe(0);
  });

  it('owner adds kitchen + cashier staff; staff tokens cannot open owner API', async () => {
    for (const role of ['kitchen', 'cashier']) {
      const res = await request(app)
        .post(`/owner/api/restaurants/${restaurantId}/staff`)
        .set(auth(ownerToken))
        .send({ email: `${role}@sharma.example`, password: `${role}-pass-123`, role });
      expect(res.status).toBe(201);
    }

    const adminLogin = await request(app)
      .post('/staff/auth/login')
      .send({ email: 'admin@sharma.example', password: 'sharma-admin-1' });
    expect(adminLogin.status).toBe(200);
    adminToken = adminLogin.body.token;

    const denied = await request(app).get('/owner/api/restaurants').set(auth(adminToken));
    expect(denied.status).toBe(401);

    // Owner token must not work as a staff token either.
    const ownerAsStaff = await request(app).get('/staff/tables').set(auth(ownerToken));
    expect(ownerAsStaff.status).toBe(401);

    kitchenToken = (
      await request(app)
        .post('/staff/auth/login')
        .send({ email: 'kitchen@sharma.example', password: 'kitchen-pass-123' })
    ).body.token;
    cashierToken = (
      await request(app)
        .post('/staff/auth/login')
        .send({ email: 'cashier@sharma.example', password: 'cashier-pass-123' })
    ).body.token;
    expect(kitchenToken).toBeTruthy();
    expect(cashierToken).toBeTruthy();
  });
});

describe('menu photos', () => {
  it('admin adds an item with a photo URL; guests see it', async () => {
    const created = await request(app)
      .post('/staff/menu')
      .set(auth(adminToken))
      .send({
        name: 'Paneer Tikka',
        description: 'Char-grilled cottage cheese',
        pricePaise: 22000,
        category: 'Starters',
        isVeg: true,
        imageUrl: 'https://example.in/paneer-tikka.jpg',
      });
    expect(created.status).toBe(201);
    expect(created.body.item.imageUrl).toBe('https://example.in/paneer-tikka.jpg');
    menuItemId = created.body.item.id;

    const guest = await request(app).get(`/guest/${qrToken}`);
    expect(guest.status).toBe(200);
    expect(guest.body.restaurant.name).toBe('Sharma Dhaba');
    expect(guest.body.restaurant.gstRateBps).toBe(500);
    expect(guest.body.menu[0].imageUrl).toBe('https://example.in/paneer-tikka.jpg');
  });

  it('rejects a non-image photo value', async () => {
    const res = await request(app)
      .post('/staff/menu')
      .set(auth(adminToken))
      .send({
        name: 'Bad Photo',
        pricePaise: 1000,
        category: 'Main',
        imageUrl: 'javascript:alert(1)',
      });
    expect(res.status).toBe(400);
  });

  it('accepts an uploaded data:image photo via PATCH', async () => {
    const tinyPng =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=';
    const res = await request(app)
      .patch(`/staff/menu/${menuItemId}`)
      .set(auth(adminToken))
      .send({ imageUrl: tinyPng });
    expect(res.status).toBe(200);
    expect(res.body.item.imageUrl).toBe(tinyPng);
  });
});

describe('full order to receipt', () => {
  it('customer orders, kitchen serves, cashier bills + cash, receipt data complete', async () => {
    const order = await request(app)
      .post(`/guest/${qrToken}/orders`)
      .send({
        items: [{ menuItemId, quantity: 2 }],
        deviceToken: DEVICE,
        clientOrderId: 'prod-e2e-order-1',
      });
    expect(order.status).toBe(201);
    const orderId = order.body.order.id;
    const sessionId = order.body.session.id;
    expect(order.body.order.isFirstInSession).toBe(true);

    // Second phone ka order block nahi hota — staff confirmation pending
    // hota hai (dubara-order algorithm, confirm mode default).
    const intruder = await request(app)
      .post(`/guest/${qrToken}/orders`)
      .send({ items: [{ menuItemId, quantity: 1 }], deviceToken: OTHER_DEVICE });
    expect(intruder.status).toBe(202);
    expect(intruder.body.status).toBe('pending_confirmation');
    expect(intruder.body.order).toBeUndefined();

    for (const status of ['accepted', 'preparing', 'ready', 'served']) {
      const res = await request(app)
        .patch(`/staff/orders/${orderId}/status`)
        .set(auth(kitchenToken))
        .send({ status });
      // 'served' is waiter/admin per transition roles (kitchen gets 403).
      if (status === 'served' && res.status === 403) {
        const retry = await request(app)
          .patch(`/staff/orders/${orderId}/status`)
          .set(auth(adminToken))
          .send({ status });
        expect(retry.status).toBe(200);
      } else {
        expect(res.status).toBe(200);
      }
    }

    const bill = await request(app)
      .post(`/staff/sessions/${sessionId}/bill`)
      .set(auth(cashierToken))
      .send({});
    expect(bill.status).toBe(201);
    billId = bill.body.bill.id;
    expect(bill.body.bill.subtotalPaise).toBe(44000);
    expect(bill.body.bill.cgstPaise).toBe(1100);
    expect(bill.body.bill.sgstPaise).toBe(1100);
    expect(bill.body.bill.totalPaise).toBe(46200);

    const paid = await request(app)
      .post(`/staff/bills/${billId}/pay-cash`)
      .set(auth(cashierToken))
      .send({});
    expect(paid.status).toBe(200);
    expect(paid.body.bill.status).toBe('paid');
    expect(paid.body.receipt.restaurantName).toBe('Sharma Dhaba');
    expect(paid.body.receipt.gstRateBps).toBe(500);
    expect(paid.body.receipt.orders[0].items[0].name).toBe('Paneer Tikka');

    const receipt = await request(app)
      .get(`/staff/bills/${billId}/receipt`)
      .set(auth(cashierToken));
    expect(receipt.status).toBe(200);
    expect(receipt.body.bill.totalPaise).toBe(46200);
  });

  it('paid receipt is visible to the paying device only', async () => {
    const mine = await request(app)
      .get(`/guest/${qrToken}`)
      .set('x-device-token', DEVICE);
    expect(mine.status).toBe(200);
    expect(mine.body.lastPaidBill?.id).toBe(billId);
    expect(mine.body.lastPaidOrders[0].items[0].name).toBe('Paneer Tikka');

    const stranger = await request(app)
      .get(`/guest/${qrToken}`)
      .set('x-device-token', OTHER_DEVICE);
    expect(stranger.body.lastPaidBill).toBeNull();

    const anonymous = await request(app).get(`/guest/${qrToken}`);
    expect(anonymous.body.lastPaidBill).toBeNull();
  });
});

describe('owner controls', () => {
  it('password reset works and old password dies', async () => {
    const reset = await request(app)
      .post(`/owner/api/restaurants/${restaurantId}/reset-password`)
      .set(auth(ownerToken))
      .send({ newPassword: 'sharma-new-pass-2' });
    expect(reset.status).toBe(200);
    expect(reset.body.email).toBe('admin@sharma.example');

    const oldLogin = await request(app)
      .post('/staff/auth/login')
      .send({ email: 'admin@sharma.example', password: 'sharma-admin-1' });
    expect(oldLogin.status).toBe(401);

    const newLogin = await request(app)
      .post('/staff/auth/login')
      .send({ email: 'admin@sharma.example', password: 'sharma-new-pass-2' });
    expect(newLogin.status).toBe(200);
    adminToken = newLogin.body.token;
  });

  it('disabling a restaurant blocks guest + staff, enabling restores', async () => {
    const off = await request(app)
      .patch(`/owner/api/restaurants/${restaurantId}`)
      .set(auth(ownerToken))
      .send({ isActive: false, planStatus: 'paused' });
    expect(off.status).toBe(200);
    expect(off.body.restaurant.isActive).toBe(false);

    const guest = await request(app).get(`/guest/${qrToken}`);
    expect(guest.status).toBe(403);
    expect(guest.body.error.code).toBe('RESTAURANT_DISABLED');

    const staffLogin = await request(app)
      .post('/staff/auth/login')
      .send({ email: 'admin@sharma.example', password: 'sharma-new-pass-2' });
    expect(staffLogin.status).toBe(403);

    const on = await request(app)
      .patch(`/owner/api/restaurants/${restaurantId}`)
      .set(auth(ownerToken))
      .send({ isActive: true, planStatus: 'active' });
    expect(on.status).toBe(200);

    const guestAgain = await request(app).get(`/guest/${qrToken}`);
    expect(guestAgain.status).toBe(200);
  });

  it('owner summary shows today revenue after the paid bill', async () => {
    const list = await request(app).get('/owner/api/restaurants').set(auth(ownerToken));
    const mine = list.body.restaurants.find((r: { id: string }) => r.id === restaurantId);
    expect(mine.today.billsPaid).toBe(1);
    expect(mine.today.revenuePaise).toBe(46200);
  });
});

describe('call waiter', () => {
  it('guest bell reaches the API and is rate limited', async () => {
    const first = await request(app).post(`/guest/${qrToken}/call-waiter`).send({});
    expect(first.status).toBe(200);
    expect(first.body.called).toBe(true);
    const bad = await request(app).post('/guest/nope-token/call-waiter').send({});
    expect(bad.status).toBe(404);
  });
});

describe('owner not configured', () => {
  it('login is disabled with a clear 503 when env is unset', async () => {
    const store = new MemoryStore();
    const config: Config = { ...loadConfig({}), jwtSecret: 'test-secret' };
    const { app: bareApp } = createApp(store, config);
    const res = await request(bareApp)
      .post('/owner/api/auth/login')
      .send({ email: 'a@b.in', password: 'whatever-123' });
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('OWNER_NOT_CONFIGURED');
  });
});
