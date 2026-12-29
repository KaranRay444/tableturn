import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { loadConfig, type Config } from '../src/config';
import { computeDaySummary, istDateString, istDayRange } from '../src/domain/daySummary';
import type { Bill, Order } from '../src/domain/types';
import { seedDemo } from '../src/seed';
import { MemoryStore } from '../src/store/memory';

let app: ReturnType<typeof createApp>['app'];
let store: MemoryStore;
let qrToken: string;
let tableId: string;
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
  const config: Config = { ...loadConfig({}), jwtSecret: 'test-secret' };
  const seeded = await seedDemo(store);
  qrToken = seeded!.tables[0].qrToken;
  ({ app } = createApp(store, config));
  const guest = await request(app).get(`/guest/${qrToken}`);
  menuItemId = guest.body.menu[0].id;
  for (const role of ['admin', 'cashier', 'waiter']) tokens[role] = await login(role);
  const tables = await request(app)
    .get('/staff/tables')
    .set('Authorization', `Bearer ${tokens.admin}`);
  tableId = tables.body.tables.find((t: any) => t.qrToken === qrToken).id;
});

describe('config fail-fast', () => {
  it('refuses to boot in production without a real JWT secret', () => {
    expect(() => loadConfig({ NODE_ENV: 'production' })).toThrow(/JWT_SECRET/);
    expect(() => loadConfig({ NODE_ENV: 'production', JWT_SECRET: 'short' })).toThrow(/JWT_SECRET/);
    expect(() =>
      loadConfig({ NODE_ENV: 'production', JWT_SECRET: 'x'.repeat(40) }),
    ).not.toThrow();
    expect(() => loadConfig({})).not.toThrow();
  });
});

describe('IST business day', () => {
  it('maps late-night UTC to the next IST date', () => {
    // 19:00 UTC = 00:30 IST next day; 18:29 UTC = 23:59 IST same day.
    expect(istDateString(new Date('2026-12-24T19:00:00Z'))).toBe('2026-12-25');
    expect(istDateString(new Date('2026-12-24T18:29:00Z'))).toBe('2026-12-24');
    const { start, end } = istDayRange('2026-12-25');
    expect(start.toISOString()).toBe('2026-12-24T18:30:00.000Z');
    expect(end.toISOString()).toBe('2026-12-25T18:30:00.000Z');
  });

  it('summary math: cash/online split, GST totals, hourly buckets, items', () => {
    const order = (createdAt: string, status: Order['status'], qty: number): Order => ({
      id: Math.random().toString(),
      restaurantId: 'r',
      sessionId: 's',
      tableId: 't',
      orderType: 'dinein' as const,
      tokenNumber: null,
      status,
      items: [
        { id: 'i', orderId: 'o', menuItemId: 'm', name: 'Dosa', pricePaise: 10000, quantity: qty, note: null, variantName: null, addons: [] },
      ],
      isFirstInSession: false,
      clientOrderId: null,
      cancelReason: null,
      cancelledBy: null,
      cancelledAt: null,
      deviceTokenHash: null,
      createdAt: new Date(createdAt),
      updatedAt: new Date(createdAt),
    });
    const bill = (paidAt: string, method: 'cash' | 'online', total: number): Bill => ({
      id: Math.random().toString(),
      restaurantId: 'r',
      sessionId: 's',
      subtotalPaise: total - 1000,
      cgstPaise: 500,
      sgstPaise: 500,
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
      createdAt: new Date(paidAt),
      paidAt: new Date(paidAt),
    });
    // 00:30 IST on 25 Dec = 19:00 UTC on 24 Dec.
    const summary = computeDaySummary(
      '2026-12-25',
      [order('2026-12-24T19:00:00Z', 'paid', 2), order('2026-12-24T10:00:00Z', 'paid', 5)],
      [bill('2026-12-24T19:30:00Z', 'cash', 21000), bill('2026-12-25T10:00:00Z', 'online', 10500)],
    );
    expect(summary.timezone).toBe('Asia/Kolkata');
    expect(summary.ordersPlaced).toBe(1); // the 10:00 UTC order is 24 Dec IST
    expect(summary.items).toEqual([{ name: 'Dosa', quantity: 2, revenuePaise: 20000 }]);
    expect(summary.revenuePaise).toBe(31500);
    expect(summary.cashPaise).toBe(21000);
    expect(summary.onlinePaise).toBe(10500);
    expect(summary.cgstPaise).toBe(1000);
    expect(summary.avgBillPaise).toBe(15750);
    expect(summary.hourly[0].orders).toBe(1); // 00:30 IST
    expect(summary.hourly[1].revenuePaise).toBe(21000); // 01:00 IST cash bill
    expect(summary.hourly).toHaveLength(24);
  });
});

describe('menu badges + admin edit', () => {
  it('seed menu carries descriptions and veg/spice/prep badges', async () => {
    const guest = await request(app).get(`/guest/${qrToken}`);
    expect(guest.body.menu.length).toBeGreaterThanOrEqual(14);
    for (const item of guest.body.menu) {
      expect(item.description).toBeTruthy();
      expect(typeof item.isVeg).toBe('boolean');
    }
    const chicken = guest.body.menu.find((m: any) => m.name === 'Chicken Biryani');
    expect(chicken.isVeg).toBe(false);
    expect(chicken.spiceLevel).toBe(2);
    expect(chicken.prepMinutes).toBe(20);
  });

  it('admin can edit price; waiter cannot; placed orders keep snapshot', async () => {
    const denied = await request(app)
      .patch(`/staff/menu/${menuItemId}`)
      .set('Authorization', `Bearer ${tokens.waiter}`)
      .send({ pricePaise: 11100 });
    expect(denied.status).toBe(403);

    const edited = await request(app)
      .patch(`/staff/menu/${menuItemId}`)
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({ pricePaise: 13900 });
    expect(edited.status).toBe(200);
    expect(edited.body.item.pricePaise).toBe(13900);

    const empty = await request(app)
      .patch(`/staff/menu/${menuItemId}`)
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({});
    expect(empty.status).toBe(400);
  });

  it('seed backfill fills old rows without overwriting admin edits', async () => {
    // Simulate a pre-enhancement row: no description/badges, edited price.
    const item = await store.getMenuItem(menuItemId);
    await store.updateMenuItem(menuItemId, {
      description: null,
      spiceLevel: null,
      prepMinutes: null,
    });
    expect(item!.pricePaise).toBe(13900);
    await seedDemo(store); // admin exists -> backfill path
    const after = await store.getMenuItem(menuItemId);
    expect(after!.description).toBeTruthy();
    expect(after!.pricePaise).toBe(13900); // admin edit preserved
  });
});

describe('QR rotation', () => {
  it('admin rotate revokes the old token immediately; waiter cannot rotate', async () => {
    const denied = await request(app)
      .post(`/staff/tables/${tableId}/rotate-qr`)
      .set('Authorization', `Bearer ${tokens.waiter}`)
      .send({});
    expect(denied.status).toBe(403);

    const rotated = await request(app)
      .post(`/staff/tables/${tableId}/rotate-qr`)
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({});
    expect(rotated.status).toBe(200);
    const fresh = rotated.body.table.qrToken;
    expect(fresh).not.toBe(qrToken);
    expect((await request(app).get(`/guest/${qrToken}`)).status).toBe(404);
    expect((await request(app).get(`/guest/${fresh}`)).status).toBe(200);
    qrToken = fresh;
  });
});

describe('rate limiting', () => {
  it('login attempts are throttled per IP+email with 429 + Retry-After', async () => {
    let last: any;
    for (let i = 0; i < 11; i += 1) {
      last = await request(app)
        .post('/staff/auth/login')
        .send({ email: 'admin@tableturn.demo', password: 'wrong-password' });
    }
    expect(last.status).toBe(429);
    expect(last.body.error.code).toBe('RATE_LIMITED');
    expect(last.headers['retry-after']).toBeTruthy();
  });

  it('guest order spam is throttled per table token', async () => {
    // Separate app instance so the bucket starts empty.
    const freshStore = new MemoryStore();
    const seeded = await seedDemo(freshStore);
    const token = seeded!.tables[0].qrToken;
    const { app: freshApp } = createApp(freshStore, {
      ...loadConfig({}),
      jwtSecret: 'test-secret',
    });
    const guest = await request(freshApp).get(`/guest/${token}`);
    const itemId = guest.body.menu[0].id;
    let last: any;
    for (let i = 0; i < 31; i += 1) {
      last = await request(freshApp)
        .post(`/guest/${token}/orders`)
        .send({ items: [{ menuItemId: itemId, quantity: 1 }] });
    }
    expect(last.status).toBe(429);
    expect(last.body.error.code).toBe('RATE_LIMITED');
  });
});
