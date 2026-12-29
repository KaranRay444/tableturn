import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { loadConfig, type Config } from '../src/config';
import { istDateString } from '../src/domain/daySummary';
import { seedDemo } from '../src/seed';
import { MemoryStore } from '../src/store/memory';

// i18n.js is a browser script with a CommonJS export for tests.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const i18n = require('../public/js/i18n.js');

/**
 * Owner control panel (Karan, 29 Dec 2026): Overview / Restaurants /
 * Sales / Subscriptions / Settings. Aggregates come from daySummary
 * loops; staff tokens must never open these endpoints; the SMS webhook
 * token value must never leave the server.
 */

const pub = join(__dirname, '..', 'public');
const today = istDateString(new Date());
const addDays = (date: string, days: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10);

let app: ReturnType<typeof createApp>['app'];
let store: MemoryStore;
let ownerToken: string;
let staffToken: string;
let alphaId: string;
let betaId: string;
const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

async function paidOrder(
  restaurantId: string,
  pricePaise: number,
  quantity: number,
  method: 'upi' | 'cash',
) {
  const table = (await store.listTables(restaurantId))[0];
  const item = await store.createMenuItem(restaurantId, {
    name: `Item ${pricePaise}`,
    description: null,
    pricePaise,
    category: 'Main',
  });
  const placedOrder = await store.placeGuestOrder(table, [
    { menuItemId: item.id, name: item.name, pricePaise, quantity, note: null },
  ]);
  if (placedOrder.kind !== 'order') throw new Error('expected direct order');
  const { session, order } = placedOrder;
  const bill = await store.createBill(session, 500);
  await store.markBillPaid(bill.id, method, null);
  return bill;
}

beforeAll(async () => {
  store = new MemoryStore();
  const config: Config = {
    ...loadConfig({}),
    jwtSecret: 'test-secret',
    ownerEmail: 'owner@dash.example',
    ownerPassword: 'owner-secret-123',
  };
  ({ app } = createApp(store, config));
  await seedDemo(store);

  const owner = await request(app)
    .post('/owner/api/auth/login')
    .send({ email: 'owner@dash.example', password: 'owner-secret-123' });
  ownerToken = owner.body.token;

  const create = async (name: string, adminEmail: string) => {
    const res = await request(app)
      .post('/owner/api/restaurants')
      .set(auth(ownerToken))
      .send({
        name,
        gstRateBps: 500,
        tableCount: 2,
        adminEmail,
        adminPassword: 'admin-pass-123',
        planStatus: 'trial',
      });
    expect(res.status).toBe(201);
    return res.body.restaurant.id as string;
  };
  alphaId = await create('Alpha Dhaba', 'admin@alpha.example');
  betaId = await create('Beta Cafe', 'admin@beta.example');

  // Alpha: overdue subscription. Beta: active, marked paid today.
  await request(app)
    .patch(`/owner/api/restaurants/${alphaId}`)
    .set(auth(ownerToken))
    .send({
      subscriptionAmountPaise: 99900,
      subscriptionStatus: 'active',
      subscriptionRenewalDate: addDays(today, -3),
      upiId: 'alpha@okhdfcbank',
      acceptUpi: true,
    });
  await request(app)
    .patch(`/owner/api/restaurants/${betaId}`)
    .set(auth(ownerToken))
    .send({ subscriptionAmountPaise: 149900, subscriptionStatus: 'active' });
  const paid = await request(app)
    .post(`/owner/api/restaurants/${betaId}/subscription/mark-paid`)
    .set(auth(ownerToken))
    .send({ methodNote: 'UPI' });
  expect(paid.status).toBe(200);

  // Sales today: Alpha 2 x Rs100 + 5% GST = Rs210 UPI; Beta Rs300 + GST
  // = Rs315 cash. Plus one cancelled Alpha order with a reason.
  await paidOrder(alphaId, 10000, 2, 'upi');
  await paidOrder(betaId, 30000, 1, 'cash');
  const alphaTable = (await store.listTables(alphaId))[1];
  const alphaItem = (await store.listMenu(alphaId))[0];
  const placedOrder = await store.placeGuestOrder(alphaTable, [
    { menuItemId: alphaItem.id, name: alphaItem.name, pricePaise: 10000, quantity: 1, note: null },
  ]);
  if (placedOrder.kind !== 'order') throw new Error('expected direct order');
  const { order } = placedOrder;
  await store.updateOrderStatus(order.id, 'cancelled', {
    reason: 'Customer ne mana kiya',
    by: 'admin@alpha.example',
  });

  const staff = await request(app)
    .post('/staff/auth/login')
    .send({ email: 'admin@alpha.example', password: 'admin-pass-123' });
  expect(staff.status).toBe(200);
  staffToken = staff.body.token;
});

describe('owner dashboard API is owner-only', () => {
  it('staff token and no token are rejected on every new endpoint', async () => {
    for (const path of [
      '/owner/api/overview',
      '/owner/api/sales',
      '/owner/api/settings',
      `/owner/api/restaurants/${alphaId}`,
    ]) {
      const asStaff = await request(app).get(path).set(auth(staffToken));
      expect([401, 403], path).toContain(asStaff.status);
      const anon = await request(app).get(path);
      expect(anon.status, path).toBe(401);
    }
  });
});

describe('GET /owner/api/overview', () => {
  it('aggregates today + month + 7 days across restaurants', async () => {
    const res = await request(app).get('/owner/api/overview').set(auth(ownerToken));
    expect(res.status).toBe(200);
    expect(res.body.date).toBe(today);
    expect(res.body.counts.total).toBe(3); // demo + Alpha + Beta
    expect(res.body.counts.active).toBe(3);
    expect(res.body.counts.disabled).toBe(0);
    expect(res.body.today.revenuePaise).toBe(52500);
    expect(res.body.today.ordersPlaced).toBe(3);
    expect(res.body.today.billsPaid).toBe(2);
    expect(res.body.today.upiPaise).toBe(21000);
    expect(res.body.today.cashPaise).toBe(31500);
    expect(res.body.today.cancelledCount).toBe(1);
    expect(res.body.monthTotals.revenuePaise).toBe(52500);
    expect(res.body.last7Days).toHaveLength(7);
    expect(res.body.last7Days[6]).toMatchObject({ date: today, revenuePaise: 52500 });
    expect(res.body.todayByRestaurant[0]).toMatchObject({ name: 'Beta Cafe', revenuePaise: 31500 });
  });

  it('dues list has the overdue restaurant; recent payments has Beta', async () => {
    const res = await request(app).get('/owner/api/overview').set(auth(ownerToken));
    const alpha = res.body.dues.find((d: { id: string }) => d.id === alphaId);
    expect(alpha).toBeTruthy();
    expect(alpha.status).toBe('expired');
    expect(alpha.daysLeft).toBe(-3);
    expect(alpha.amountPaise).toBe(99900);
    expect(res.body.dues.find((d: { id: string }) => d.id === betaId)).toBeUndefined();
    expect(res.body.recentPayments[0]).toMatchObject({
      name: 'Beta Cafe',
      paidDate: today,
      method: 'UPI',
    });
  });
});

describe('GET /owner/api/sales', () => {
  it('range totals, per-restaurant rows, method split, cancelled reasons', async () => {
    const res = await request(app)
      .get(`/owner/api/sales?from=${today}&to=${today}`)
      .set(auth(ownerToken));
    expect(res.status).toBe(200);
    expect(res.body.days).toBe(1);
    expect(res.body.totals).toMatchObject({
      revenuePaise: 52500,
      ordersPlaced: 3,
      billsPaid: 2,
      upiPaise: 21000,
      cashPaise: 31500,
      cancelledCount: 1,
      avgBillPaise: 26250,
    });
    const alpha = res.body.restaurants.find((r: { id: string }) => r.id === alphaId);
    expect(alpha).toMatchObject({ revenuePaise: 21000, ordersPlaced: 2, cancelledCount: 1 });
    expect(res.body.cancelled).toHaveLength(1);
    expect(res.body.cancelled[0]).toMatchObject({
      restaurantName: 'Alpha Dhaba',
      reason: 'Customer ne mana kiya',
    });
    expect(res.body.daily).toEqual([{ date: today, revenuePaise: 52500, ordersPlaced: 3 }]);
  });

  it('empty past range is honest zeros; bad ranges are 400', async () => {
    const past = await request(app)
      .get(`/owner/api/sales?from=${addDays(today, -30)}&to=${addDays(today, -29)}`)
      .set(auth(ownerToken));
    expect(past.status).toBe(200);
    expect(past.body.totals.revenuePaise).toBe(0);
    expect(past.body.cancelled).toHaveLength(0);

    const tooLong = await request(app)
      .get(`/owner/api/sales?from=${addDays(today, -90)}&to=${today}`)
      .set(auth(ownerToken));
    expect(tooLong.status).toBe(400);
    const reversed = await request(app)
      .get(`/owner/api/sales?from=${today}&to=${addDays(today, -1)}`)
      .set(auth(ownerToken));
    expect(reversed.status).toBe(400);
    const badFormat = await request(app)
      .get('/owner/api/sales?from=29-12-2026&to=today')
      .set(auth(ownerToken));
    expect(badFormat.status).toBe(400);
  });
});

describe('GET /owner/api/restaurants/:id detail', () => {
  it('profile, counts, today/month, payment, SMS status, subscription', async () => {
    const res = await request(app).get(`/owner/api/restaurants/${alphaId}`).set(auth(ownerToken));
    expect(res.status).toBe(200);
    expect(res.body.counts).toMatchObject({ tables: 2, staff: 1 });
    expect(res.body.today).toMatchObject({ revenuePaise: 21000, upiPaise: 21000, upiBills: 1 });
    expect(res.body.month.revenuePaise).toBe(21000);
    expect(res.body.payment).toMatchObject({ upiId: 'alpha@okhdfcbank', acceptUpi: true });
    expect(res.body.sms.tokenSet).toBe(false);
    expect(res.body.subscription).toMatchObject({ status: 'expired', amountPaise: 99900 });
    expect(res.body.staff[0]).toMatchObject({ email: 'admin@alpha.example', role: 'admin' });
  });

  it('SMS token value never leaves the server (detail, list, patch)', async () => {
    await store.updateRestaurant(alphaId, { smsWebhookToken: 'super-secret-token-xyz' });
    const detail = await request(app).get(`/owner/api/restaurants/${alphaId}`).set(auth(ownerToken));
    expect(detail.body.sms.tokenSet).toBe(true);
    expect(JSON.stringify(detail.body)).not.toContain('super-secret-token-xyz');
    const list = await request(app).get('/owner/api/restaurants').set(auth(ownerToken));
    expect(JSON.stringify(list.body)).not.toContain('super-secret-token-xyz');
    const patch = await request(app)
      .patch(`/owner/api/restaurants/${alphaId}`)
      .set(auth(ownerToken))
      .send({ openingHoursNote: '11 AM – 11 PM', isOpen: false });
    expect(patch.status).toBe(200);
    expect(JSON.stringify(patch.body)).not.toContain('super-secret-token-xyz');
    expect(patch.body.restaurant).toMatchObject({ openingHoursNote: '11 AM – 11 PM', isOpen: false });
    // restore for other tests
    await request(app)
      .patch(`/owner/api/restaurants/${alphaId}`)
      .set(auth(ownerToken))
      .send({ isOpen: true });
  });
});

describe('GET /owner/api/settings', () => {
  it('honest facts: env password, defaults, demo, DB type, guide download available', async () => {
    const res = await request(app).get('/owner/api/settings').set(auth(ownerToken));
    expect(res.status).toBe(200);
    expect(res.body.ownerEmail).toBe('owner@dash.example');
    expect(res.body.passwordSource).toBe('env');
    expect(res.body.defaults).toMatchObject({ gstRateBps: 500, language: 'en' });
    expect(res.body.demo).toMatchObject({ name: 'Demo Restaurant', isActive: true });
    expect(res.body.system.database).toBe('memory');
    expect(res.body.guide.available).toBe(true);
    expect(JSON.stringify(res.body)).not.toContain('owner-secret-123');
  });
});

describe('owner dashboard UI files', () => {
  it('five tabs, zoom disabled, CSV export, no browser popups', () => {
    const html = readFileSync(join(pub, 'owner.html'), 'utf8');
    for (const tab of ['overview', 'restaurants', 'sales', 'subscriptions', 'settings']) {
      expect(html).toContain(`data-tab="${tab}"`);
    }
    expect(html).toContain('maximum-scale=1');
    expect(html).toContain('user-scalable=no');
    const js = readFileSync(join(pub, 'js', 'owner.js'), 'utf8');
    expect(js).toContain('text/csv');
    expect(js).toContain('o-sales-csv');
    expect(js).not.toMatch(/\bprompt\s*\(/);
    expect(js).not.toMatch(/\bconfirm\s*\(/);
    expect(js).not.toMatch(/\balert\s*\(/);
    const css = readFileSync(join(pub, 'css', 'owner.css'), 'utf8');
    expect(css).toContain('.o-tabs');
    expect(css).toContain('#FAF5EC');
  });

  it('tab labels translate in all three languages', () => {
    for (const label of ['Overview', 'Sales', 'Subscriptions', 'Settings', 'Subscription dues']) {
      expect(i18n.translate(label, 'en').length).toBeGreaterThan(0);
      expect(i18n.translate(label, 'hi')).toMatch(/[\u0900-\u097F]/);
      expect(i18n.translate(label, 'hinglish').length).toBeGreaterThan(0);
    }
  });
});
