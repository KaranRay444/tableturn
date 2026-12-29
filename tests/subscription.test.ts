import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { loadConfig, type Config } from '../src/config';
import { addOneMonth } from '../src/domain/subscription';
import { MemoryStore } from '../src/store/memory';

/**
 * Monthly subscription (Karan, 29 Dec 2026): owner sets per-restaurant
 * plan (monthly amount, start/renewal, status), marks paid manually;
 * restaurant admin sees status/next due read-only; staff cannot edit;
 * expiry warns only — never locks the restaurant out. Pricing TBD, so
 * new restaurants default trial/free with amount unset.
 */

let app: ReturnType<typeof createApp>['app'];
let ownerToken: string;
let restaurantId: string;
let qrToken: string;
let adminToken: string;
let cashierToken: string;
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
  const owner = await request(app)
    .post('/owner/api/auth/login')
    .send({ email: 'owner@example.in', password: 'owner-secret-123' });
  ownerToken = owner.body.token;
  const created = await request(app)
    .post('/owner/api/restaurants')
    .set(auth(ownerToken))
    .send({
      name: 'Sub Dhaba',
      gstRateBps: 500,
      tableCount: 1,
      adminEmail: 'admin@sub.example',
      adminPassword: 'sub-admin-123',
      planStatus: 'trial',
    });
  expect(created.status).toBe(201);
  restaurantId = created.body.restaurant.id;
  qrToken = created.body.tables[0].qrToken;
  await request(app)
    .post(`/owner/api/restaurants/${restaurantId}/staff`)
    .set(auth(ownerToken))
    .send({ email: 'cashier@sub.example', password: 'cashier-pass-1', role: 'cashier' });
  const login = async (email: string, password: string) => {
    const res = await request(app).post('/staff/auth/login').send({ email, password });
    expect(res.status).toBe(200);
    return res.body.token as string;
  };
  adminToken = await login('admin@sub.example', 'sub-admin-123');
  cashierToken = await login('cashier@sub.example', 'cashier-pass-1');
});

describe('subscription defaults', () => {
  it('new restaurant is trial/free with amount unset; admin sees it read-only', async () => {
    const res = await request(app).get('/staff/settings/subscription').set(auth(adminToken));
    expect(res.status).toBe(200);
    expect(res.body.subscription).toMatchObject({
      amountPaise: null,
      status: 'trial',
      renewalDate: null,
      warning: false,
    });
  });

  it('regular staff cannot view subscription; nobody staff-side can edit it', async () => {
    const view = await request(app).get('/staff/settings/subscription').set(auth(cashierToken));
    expect(view.status).toBe(403);
    // No staff-side edit endpoint exists at all (admin included).
    const edit = await request(app)
      .patch('/staff/settings/subscription')
      .set(auth(adminToken))
      .send({ subscriptionAmountPaise: 0 });
    expect(edit.status).toBe(404);
  });
});

describe('owner manages subscription', () => {
  it('owner sets monthly amount, status and renewal date', async () => {
    const res = await request(app)
      .patch(`/owner/api/restaurants/${restaurantId}`)
      .set(auth(ownerToken))
      .send({
        subscriptionAmountPaise: 99900,
        subscriptionStatus: 'active',
        subscriptionStartDate: '2026-12-29',
        subscriptionRenewalDate: '2027-01-29',
      });
    expect(res.status).toBe(200);
    expect(res.body.restaurant.subscriptionAmountPaise).toBe(99900);

    const adminView = await request(app)
      .get('/staff/settings/subscription')
      .set(auth(adminToken));
    expect(adminView.body.subscription).toMatchObject({
      amountPaise: 99900,
      status: 'active',
      renewalDate: '2027-01-29',
      warning: false,
    });

    const list = await request(app).get('/owner/api/restaurants').set(auth(ownerToken));
    const mine = list.body.restaurants.find((r: { id: string }) => r.id === restaurantId);
    expect(mine.subscription.amountPaise).toBe(99900);
    expect(mine.subscription.status).toBe('active');
  });

  it('owner marks paid manually: date + method note recorded, renewal +1 month', async () => {
    const res = await request(app)
      .post(`/owner/api/restaurants/${restaurantId}/subscription/mark-paid`)
      .set(auth(ownerToken))
      .send({ paidDate: '2027-01-29', methodNote: 'UPI' });
    expect(res.status).toBe(200);
    expect(res.body.subscription).toMatchObject({
      status: 'active',
      lastPaidDate: '2027-01-29',
      lastPaidMethod: 'UPI',
      renewalDate: '2027-02-28', // 29 Jan + 1 month, clamped
    });
  });

  it('staff token cannot use owner subscription endpoints', async () => {
    const res = await request(app)
      .post(`/owner/api/restaurants/${restaurantId}/subscription/mark-paid`)
      .set(auth(adminToken))
      .send({});
    expect(res.status).toBe(401);
  });
});

describe('expiry warns, never locks', () => {
  it('past renewal shows expired + warning; login and guest ordering still work', async () => {
    const res = await request(app)
      .patch(`/owner/api/restaurants/${restaurantId}`)
      .set(auth(ownerToken))
      .send({ subscriptionRenewalDate: '2020-01-01', subscriptionStatus: 'active' });
    expect(res.status).toBe(200);

    const adminView = await request(app)
      .get('/staff/settings/subscription')
      .set(auth(adminToken));
    expect(adminView.body.subscription.status).toBe('expired');
    expect(adminView.body.subscription.warning).toBe(true);
    expect(adminView.body.subscription.warningText).toContain('band nahi hua');

    // Staff login still works.
    const login = await request(app)
      .post('/staff/auth/login')
      .send({ email: 'admin@sub.example', password: 'sub-admin-123' });
    expect(login.status).toBe(200);

    // Guest page still loads (no lockout).
    const guest = await request(app).get(`/guest/${qrToken}`);
    expect(guest.status).toBe(200);
    expect(guest.body.restaurant.name).toBe('Sub Dhaba');
  });

  it('addOneMonth clamps month ends', () => {
    expect(addOneMonth('2026-12-29')).toBe('2027-01-29');
    expect(addOneMonth('2027-01-31')).toBe('2027-02-28');
    expect(addOneMonth('2027-01-29')).toBe('2027-02-28');
  });
});
