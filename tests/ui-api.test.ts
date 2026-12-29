import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { loadConfig, type Config } from '../src/config';
import { seedDemo } from '../src/seed';
import { MemoryStore } from '../src/store/memory';

/**
 * Endpoints added for the frontend increment: floor state on the table
 * list, menu availability toggle, table QR SVG, guest payment order, and
 * the browser page routes.
 */

let app: ReturnType<typeof createApp>['app'];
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
  const store = new MemoryStore();
  const config: Config = {
    ...loadConfig({}),
    jwtSecret: 'test-secret',
    razorpay: { keyId: null, keySecret: null, webhookSecret: null },
  };
  const seeded = await seedDemo(store);
  qrToken = seeded!.tables[0].qrToken;
  ({ app } = createApp(store, config));

  const guest = await request(app).get(`/guest/${qrToken}`);
  menuItemId = guest.body.menu[0].id;
  for (const role of ['admin', 'waiter', 'kitchen', 'cashier']) {
    tokens[role] = await login(role);
  }
  const tables = await request(app)
    .get('/staff/tables')
    .set('Authorization', `Bearer ${tokens.admin}`);
  tableId = tables.body.tables.find((t: any) => t.qrToken === qrToken).id;
});

describe('browser pages', () => {
  it('serves landing, guest and staff pages', async () => {
    const landing = await request(app).get('/');
    expect(landing.status).toBe(200);
    expect(landing.text).toContain('Paper KOTs, <span class="grad">retired.</span>');

    const guest = await request(app).get(`/t/${qrToken}`);
    expect(guest.status).toBe(200);
    expect(guest.text).toContain('/js/guest.js');

    for (const path of ['/staff', '/staff/kitchen', '/staff/floor', '/staff/admin']) {
      const staff = await request(app).get(path);
      expect(staff.status).toBe(200);
      expect(staff.text).toContain('/js/staff.js');
    }
  });

  it('guest payload reports paymentsEnabled=false without Razorpay keys', async () => {
    const guest = await request(app).get(`/guest/${qrToken}`);
    expect(guest.body.paymentsEnabled).toBe(false);
  });
});

describe('floor state on GET /staff/tables', () => {
  it('shows free tables with no session, then the live session after ordering', async () => {
    const before = await request(app)
      .get('/staff/tables')
      .set('Authorization', `Bearer ${tokens.waiter}`);
    const free = before.body.tables.find((t: any) => t.id === tableId);
    expect(free.session).toBeNull();
    expect(free.orders).toEqual([]);
    expect(free.bill).toBeNull();
    expect(free.runningTotalPaise).toBe(0);

    const placed = await request(app)
      .post(`/guest/${qrToken}/orders`)
      .send({ items: [{ menuItemId, quantity: 2 }] });
    expect(placed.status).toBe(201);

    const after = await request(app)
      .get('/staff/tables')
      .set('Authorization', `Bearer ${tokens.waiter}`);
    const occupied = after.body.tables.find((t: any) => t.id === tableId);
    expect(occupied.session.id).toBe(placed.body.session.id);
    expect(occupied.session.status).toBe('open');
    expect(occupied.orders).toHaveLength(1);
    expect(occupied.orders[0].status).toBe('placed');
    expect(occupied.runningTotalPaise).toBe(
      placed.body.order.items[0].pricePaise * 2,
    );
  });
});

describe('menu availability toggle', () => {
  it('waiter/kitchen/malik sold-out toggle kar sakte hain, guest ko sold-out dikhta hai (P0)', async () => {
    const cashierTries = await request(app)
      .patch(`/staff/menu/${menuItemId}/availability`)
      .set('Authorization', `Bearer ${tokens.cashier}`)
      .send({ isAvailable: false });
    expect(cashierTries.status).toBe(403);

    const off = await request(app)
      .patch(`/staff/menu/${menuItemId}/availability`)
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({ isAvailable: false });
    expect(off.status).toBe(200);
    expect(off.body.item.isAvailable).toBe(false);

    const guest = await request(app).get(`/guest/${qrToken}`);
    const soldOut = guest.body.menu.find((m: any) => m.id === menuItemId);
    expect(soldOut).toBeTruthy();
    expect(soldOut.isAvailable).toBe(false);

    const orderHidden = await request(app)
      .post(`/guest/${qrToken}/orders`)
      .send({ items: [{ menuItemId, quantity: 1 }] });
    expect(orderHidden.status).toBe(409);

    const on = await request(app)
      .patch(`/staff/menu/${menuItemId}/availability`)
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({ isAvailable: true });
    expect(on.body.item.isAvailable).toBe(true);
  });

  it('404s on an unknown item', async () => {
    const res = await request(app)
      .patch('/staff/menu/does-not-exist/availability')
      .set('Authorization', `Bearer ${tokens.admin}`)
      .send({ isAvailable: false });
    expect(res.status).toBe(404);
  });
});

describe('table QR code', () => {
  it('returns an SVG for staff and requires auth', async () => {
    const noAuth = await request(app).get(`/staff/tables/${tableId}/qr.svg`);
    expect(noAuth.status).toBe(401);

    const res = await request(app)
      .get(`/staff/tables/${tableId}/qr.svg`)
      .set('Authorization', `Bearer ${tokens.admin}`);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('image/svg+xml');
    // supertest hands image responses back as a Buffer, not text.
    const svg = res.text || Buffer.from(res.body).toString('utf8');
    expect(svg).toContain('<svg');
  });

  it('404s on an unknown table', async () => {
    const res = await request(app)
      .get('/staff/tables/does-not-exist/qr.svg')
      .set('Authorization', `Bearer ${tokens.admin}`);
    expect(res.status).toBe(404);
  });
});

describe('guest payment order', () => {
  it('404s when the table has no bill yet', async () => {
    const tables = await request(app)
      .get('/staff/tables')
      .set('Authorization', `Bearer ${tokens.admin}`);
    const other = tables.body.tables.find((t: any) => t.id !== tableId);
    const res = await request(app).post(`/guest/${other.qrToken}/bill/payment-order`).send({});
    expect(res.status).toBe(404);
  });

  it('returns a clean 503 when payments are not configured, once billed', async () => {
    // Drive the seeded table's order to served, then bill it.
    const tables = await request(app)
      .get('/staff/tables')
      .set('Authorization', `Bearer ${tokens.admin}`);
    const table = tables.body.tables.find((t: any) => t.id === tableId);
    const orderId = table.orders[0].id;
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
    const bill = await request(app)
      .post(`/staff/sessions/${table.session.id}/bill`)
      .set('Authorization', `Bearer ${tokens.cashier}`)
      .send({});
    expect(bill.status).toBe(201);

    const res = await request(app).post(`/guest/${qrToken}/bill/payment-order`).send({});
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('PAYMENTS_NOT_CONFIGURED');

    // Regression: a billed-but-unpaid table must reject new orders with
    // 409 in the memory store too, not silently open a parallel session
    // (PgStore already did this; MemoryStore diverged).
    const blocked = await request(app)
      .post(`/guest/${qrToken}/orders`)
      .send({ items: [{ menuItemId, quantity: 1 }] });
    expect(blocked.status).toBe(409);

    // Cash path still closes the loop for the guest view.
    const cash = await request(app)
      .post(`/staff/bills/${bill.body.bill.id}/pay-cash`)
      .set('Authorization', `Bearer ${tokens.cashier}`)
      .send({});
    expect(cash.status).toBe(200);
    // Printed table QR is PERMANENT: paying closes the session but must
    // NOT rotate the token, or the sticker on the table goes stale.
    // Rotation is manual-only via admin Rotate QR.
    const tablesAfter = await request(app)
      .get('/staff/tables')
      .set('Authorization', `Bearer ${tokens.admin}`);
    const tokenAfter = tablesAfter.body.tables.find((t: any) => t.id === tableId).qrToken;
    expect(tokenAfter).toBe(qrToken);
    const guest = await request(app).get(`/guest/${qrToken}`);
    expect(guest.status).toBe(200);
    expect(guest.body.session).toBeNull();
    expect(guest.body.bill).toBeNull();
  });
});
