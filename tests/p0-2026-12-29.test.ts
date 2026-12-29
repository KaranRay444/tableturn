import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { loadConfig, type Config } from '../src/config';
import { seedDemo } from '../src/seed';
import { MemoryStore } from '../src/store/memory';

/**
 * P0 final completeness round (29 Dec 2026): variants/add-ons, sold-out,
 * note chips data, guest calls, diet, takeaway token, table transfer,
 * GST/FSSAI/gap-free bill/void, discount approval, partial/equal split,
 * round-off, service charge (CCPA), Z report, audit, PIN login,
 * reports, CSV import.
 */

const config: Config = { ...loadConfig({}), jwtSecret: 'test-secret' };
const istToday = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());

async function makeApp() {
  const store = new MemoryStore();
  const seeded = await seedDemo(store);
  const { app } = createApp(store, config);
  const restaurantId = (await store.getStaffByEmail('admin@tableturn.demo'))!.restaurantId;
  const tokens: Record<string, string> = {};
  for (const role of ['admin', 'waiter', 'kitchen', 'cashier']) {
    const res = await request(app)
      .post('/staff/auth/login')
      .send({ email: `${role}@tableturn.demo`, password: 'demo1234' });
    tokens[role] = res.body.token;
  }
  const auth = (role: string) => ({ Authorization: `Bearer ${tokens[role]}` });
  let n = 0;
  const freshTable = async () => store.createTable(restaurantId, `P0-${(n += 1)}`);
  const menu = await store.listMenu(restaurantId);
  const plainItem = menu.find((m) => m.isAvailable && !m.variants.length)!;

  async function orderAndBill(qrToken: string, device: string, items?: any[]) {
    const placed = await request(app)
      .post(`/guest/${qrToken}/orders`)
      .send({ items: items ?? [{ menuItemId: plainItem.id, quantity: 1 }], deviceToken: device });
    expect(placed.status).toBe(201);
    const sessionId = placed.body.session.id;
    for (const o of await store.listOrdersBySession(sessionId)) {
      await store.updateOrderStatus(o.id, 'served');
    }
    const billRes = await request(app)
      .post(`/staff/sessions/${sessionId}/bill`).set(auth('cashier')).send({});
    expect([200, 201]).toContain(billRes.status);
    return { placed, sessionId, bill: billRes.body.bill };
  }
  return { app, store, restaurantId, tokens, auth, freshTable, menu, plainItem, orderAndBill, seeded };
}

describe('variants + add-ons + diet + note', () => {
  let ctx: Awaited<ReturnType<typeof makeApp>>;
  beforeAll(async () => { ctx = await makeApp(); });

  it('half/full + extra ka price bill/KOT data par sahi, note save hota hai', async () => {
    const item = await ctx.store.createMenuItem(ctx.restaurantId, {
      name: 'P0 Paneer Test', description: null, pricePaise: 24900,
      category: 'Main', dietType: 'veg', isVeg: true,
      variants: [
        { id: 'half', name: 'Half', pricePaise: 14900 },
        { id: 'full', name: 'Full', pricePaise: 24900 },
      ],
      addons: [
        { id: 'extra-paneer', name: 'Extra paneer', pricePaise: 6000 },
        { id: 'butter', name: 'Extra butter', pricePaise: 2000, required: true },
      ],
    });
    const table = await ctx.freshTable();
    // Required add-on missing → validation error.
    const missing = await request(ctx.app)
      .post(`/guest/${table.qrToken}/orders`)
      .send({
        items: [{ menuItemId: item.id, quantity: 1, variantId: 'half' }],
        deviceToken: 'device-variant-1',
      });
    expect(missing.status).toBe(400);
    // Unknown variant → error.
    const badVariant = await request(ctx.app)
      .post(`/guest/${table.qrToken}/orders`)
      .send({
        items: [{ menuItemId: item.id, quantity: 1, variantId: 'jumbo', addonIds: ['butter'] }],
        deviceToken: 'device-variant-1',
      });
    expect(badVariant.status).toBe(400);

    const { placed, bill } = await ctx.orderAndBill(table.qrToken, 'device-variant-1', [
      {
        menuItemId: item.id, quantity: 2, variantId: 'half',
        addonIds: ['extra-paneer', 'butter'], note: 'Kam mirchi, Jain (no onion-garlic)',
      },
    ]);
    const line = placed.body.order.items[0];
    expect(line.variantName).toBe('Half');
    expect(line.addons.map((a: any) => a.name)).toContain('Extra paneer');
    expect(line.pricePaise).toBe(14900 + 6000 + 2000);
    expect(line.note).toContain('Kam mirchi');
    expect(bill.subtotalPaise).toBe(line.pricePaise * 2);
    expect(bill.billNumber).toMatch(/^B-\d{6}$/);
  });

  it('egg diet mark data me aata hai, veg filter ke liye dietType alag hai', async () => {
    const egg = ctx.menu.find((m) => m.dietType === 'egg');
    expect(egg).toBeTruthy();
    expect(egg!.isVeg).toBe(false);
    const table = await ctx.freshTable();
    const view = await request(ctx.app).get(`/guest/${table.qrToken}`);
    const eggView = view.body.menu.find((m: any) => m.id === egg!.id);
    expect(eggView.dietType).toBe('egg');
  });
});

describe('guest calls waiter/paani/bill', () => {
  it('call banti hai, double-tap dedupe, staff done karta hai, kitchen nahi', async () => {
    const ctx = await makeApp();
    const table = await ctx.freshTable();
    await request(ctx.app).post(`/guest/${table.qrToken}/orders`)
      .send({ items: [{ menuItemId: ctx.plainItem.id, quantity: 1 }], deviceToken: 'device-call-1' });
    for (const type of ['waiter', 'water', 'bill']) {
      const res = await request(ctx.app)
        .post(`/guest/${table.qrToken}/call`)
        .set('x-device-token', 'device-call-1').send({ type });
      expect([200, 201]).toContain(res.status);
    }
    const dupe = await request(ctx.app)
      .post(`/guest/${table.qrToken}/call`)
      .set('x-device-token', 'device-call-1').send({ type: 'water' });
    expect([200, 201]).toContain(dupe.status);
    const list = await request(ctx.app).get('/staff/guest-calls').set(ctx.auth('waiter'));
    const mine = list.body.calls.filter((c: any) => c.tableId === table.id);
    expect(mine).toHaveLength(3);
    const kitchenList = await request(ctx.app).get('/staff/guest-calls').set(ctx.auth('kitchen'));
    expect(kitchenList.status).toBe(403);
    const done = await request(ctx.app)
      .post(`/staff/guest-calls/${mine[0].id}/done`).set(ctx.auth('waiter')).send({});
    expect(done.status).toBe(200);
  });
});

describe('takeaway token + packaging + table transfer', () => {
  it('token sequence, packaging charge bill par, transfer occupied par conflict', async () => {
    const ctx = await makeApp();
    await request(ctx.app).patch('/staff/settings/billing').set(ctx.auth('admin'))
      .send({ packagingChargePaise: 2000 });
    const t1 = await request(ctx.app).post('/staff/takeaway/orders').set(ctx.auth('waiter'))
      .send({
        orderType: 'takeaway', guestName: 'Test Guest',
        items: [{ menuItemId: ctx.plainItem.id, quantity: 1 }],
      });
    expect(t1.status).toBe(201);
    const token1 = t1.body.session.tokenNumber ?? t1.body.order.tokenNumber;
    expect(token1).toBeGreaterThan(0);
    const t2 = await request(ctx.app).post('/staff/takeaway/orders').set(ctx.auth('cashier'))
      .send({
        orderType: 'counter',
        items: [{ menuItemId: ctx.plainItem.id, quantity: 1 }],
      });
    expect(t2.body.session.tokenNumber).toBe(token1 + 1);

    const sessionId = t1.body.session.id;
    for (const o of await ctx.store.listOrdersBySession(sessionId)) {
      await ctx.store.updateOrderStatus(o.id, 'served');
    }
    const billRes = await request(ctx.app)
      .post(`/staff/sessions/${sessionId}/bill`).set(ctx.auth('cashier')).send({});
    expect(billRes.body.bill.packagingPaise).toBe(2000);

    // Table transfer.
    const a = await ctx.freshTable();
    const b = await ctx.freshTable();
    const placed = await request(ctx.app).post(`/guest/${a.qrToken}/orders`)
      .send({ items: [{ menuItemId: ctx.plainItem.id, quantity: 1 }], deviceToken: 'device-transfer-1' });
    const moved = await request(ctx.app)
      .post(`/staff/sessions/${placed.body.session.id}/transfer`)
      .set(ctx.auth('waiter')).send({ toTableId: b.id });
    expect(moved.status).toBe(200);
    const order = await ctx.store.getOrder(placed.body.order.id);
    expect(order!.tableId).toBe(b.id);
    // Occupied target par dusra transfer conflict.
    const c = await ctx.freshTable();
    const placed2 = await request(ctx.app).post(`/guest/${c.qrToken}/orders`)
      .send({ items: [{ menuItemId: ctx.plainItem.id, quantity: 1 }], deviceToken: 'device-transfer-2' });
    const conflictRes = await request(ctx.app)
      .post(`/staff/sessions/${placed2.body.session.id}/transfer`)
      .set(ctx.auth('waiter')).send({ toTableId: b.id });
    expect(conflictRes.status).toBe(409);
  });
});

describe('discount approval / void / NC / partial / equal split / round-off', () => {
  it('limit ke andar bina PIN, upar malik PIN, reason mandatory, GST recompute', async () => {
    const ctx = await makeApp();
    const table = await ctx.freshTable();
    const { bill } = await ctx.orderAndBill(table.qrToken, 'device-disc-1', [
      { menuItemId: ctx.plainItem.id, quantity: 4 },
    ]);
    const noReason = await request(ctx.app)
      .post(`/staff/bills/${bill.id}/discount`).set(ctx.auth('waiter'))
      .send({ percent: 5 });
    expect(noReason.status).toBe(400);
    const small = await request(ctx.app)
      .post(`/staff/bills/${bill.id}/discount`).set(ctx.auth('waiter'))
      .send({ percent: 5, reason: 'Regular customer' });
    expect(small.status).toBe(200);
    expect(small.body.bill.discountPaise).toBeGreaterThan(0);
    const taxable = small.body.bill.subtotalPaise - small.body.bill.discountPaise;
    expect(small.body.bill.cgstPaise + small.body.bill.sgstPaise)
      .toBeLessThanOrEqual(Math.round(taxable * 0.05) + 2);

    const bigNoPin = await request(ctx.app)
      .post(`/staff/bills/${bill.id}/discount`).set(ctx.auth('waiter'))
      .send({ percent: 30, reason: 'Bada discount' });
    expect([400, 403, 409]).toContain(bigNoPin.status);
    const bigWrongPin = await request(ctx.app)
      .post(`/staff/bills/${bill.id}/discount`).set(ctx.auth('waiter'))
      .send({ percent: 30, reason: 'Bada discount', approverPin: '9999' });
    expect([400, 403]).toContain(bigWrongPin.status);
    const bigOk = await request(ctx.app)
      .post(`/staff/bills/${bill.id}/discount`).set(ctx.auth('waiter'))
      .send({ percent: 30, reason: 'Malik ne bola', approverPin: '1234' });
    expect(bigOk.status).toBe(200);
  });

  it('partial cash+UPI, overpayment block, equal split 3 hisse exact sum', async () => {
    const ctx = await makeApp();
    const table = await ctx.freshTable();
    const { bill } = await ctx.orderAndBill(table.qrToken, 'device-partial-1');
    const over = await request(ctx.app)
      .post(`/staff/bills/${bill.id}/payments`).set(ctx.auth('cashier'))
      .send({ amountPaise: bill.totalPaise + 100, method: 'cash' });
    expect([400, 409]).toContain(over.status);
    const half = Math.floor(bill.totalPaise / 2);
    const p1 = await request(ctx.app)
      .post(`/staff/bills/${bill.id}/payments`).set(ctx.auth('cashier'))
      .send({ amountPaise: half, method: 'cash' });
    expect(p1.status).toBe(201);
    expect(p1.body.remainingPaise).toBe(bill.totalPaise - half);
    // Partial ke baad split nahi.
    const splitTry = await request(ctx.app)
      .post(`/staff/bills/${bill.id}/split-equal`).set(ctx.auth('cashier'))
      .send({ parts: 3 });
    expect(splitTry.status).toBe(409);
    const p2 = await request(ctx.app)
      .post(`/staff/bills/${bill.id}/payments`).set(ctx.auth('cashier'))
      .send({ amountPaise: bill.totalPaise - half, method: 'upi' });
    expect(p2.body.billPaid).toBe(true);

    const table2 = await ctx.freshTable();
    const second = await ctx.orderAndBill(table2.qrToken, 'device-split-1');
    const split = await request(ctx.app)
      .post(`/staff/bills/${second.bill.id}/split-equal`).set(ctx.auth('waiter'))
      .send({ parts: 3 });
    expect(split.status).toBe(201);
    const splits = split.body.splits;
    expect(splits).toHaveLength(3);
    expect(splits.reduce((s: number, x: any) => s + x.amountPaise, 0))
      .toBe(second.bill.totalPaise);
  });

  it('void bill delete nahi hota, number sequence gap-free, NC total zero', async () => {
    const ctx = await makeApp();
    const t1 = await ctx.freshTable();
    const first = await ctx.orderAndBill(t1.qrToken, 'device-void-1');
    const voidNoPin = await request(ctx.app)
      .post(`/staff/bills/${first.bill.id}/void`).set(ctx.auth('cashier'))
      .send({ reason: 'Galat bill' });
    expect([400, 403]).toContain(voidNoPin.status);
    const voided = await request(ctx.app)
      .post(`/staff/bills/${first.bill.id}/void`).set(ctx.auth('cashier'))
      .send({ reason: 'Galat bill ban gaya', approverPin: '1234' });
    expect(voided.status).toBe(200);
    expect(voided.body.bill.status).toBe('void');
    const stillThere = await ctx.store.getBill(first.bill.id);
    expect(stillThere!.status).toBe('void');
    expect(stillThere!.billNumber).toBe(first.bill.billNumber);

    const t2 = await ctx.freshTable();
    const second = await ctx.orderAndBill(t2.qrToken, 'device-nc-1');
    const seq = (n: string) => Number(n.replace('B-', ''));
    expect(seq(second.bill.billNumber)).toBe(seq(first.bill.billNumber) + 1);
    const nc = await request(ctx.app)
      .post(`/staff/bills/${second.bill.id}/nc`).set(ctx.auth('cashier'))
      .send({ reason: 'Staff khana', approverPin: '1234' });
    expect(nc.status).toBe(200);
    expect(nc.body.bill.totalPaise).toBe(0);
    expect(nc.body.bill.isNc).toBe(true);
  });

  it('round-off setting bill total nearest rupee karta hai', async () => {
    const ctx = await makeApp();
    await request(ctx.app).patch('/staff/settings/billing').set(ctx.auth('admin'))
      .send({ roundOffEnabled: true });
    const table = await ctx.freshTable();
    const { bill } = await ctx.orderAndBill(table.qrToken, 'device-round-1');
    expect(bill.totalPaise % 100).toBe(0);
  });
});

describe('service charge CCPA: default off, guest choose kare tabhi', () => {
  it('malik enable kare to bhi auto nahi lagta', async () => {
    const ctx = await makeApp();
    const table = await ctx.freshTable();
    const { bill } = await ctx.orderAndBill(table.qrToken, 'device-service-1');
    expect(bill.serviceChargePaise).toBe(0);
    const blocked = await request(ctx.app)
      .post(`/guest/${table.qrToken}/bill/service-charge`)
      .set('x-device-token', 'device-service-1').send({ percent: 10 });
    expect([400, 403, 409]).toContain(blocked.status);

    await request(ctx.app).patch('/staff/settings/billing').set(ctx.auth('admin'))
      .send({ serviceChargeEnabled: true });
    const stillZero = await ctx.store.getBill(bill.id);
    expect(stillZero!.serviceChargePaise).toBe(0);

    const chosen = await request(ctx.app)
      .post(`/guest/${table.qrToken}/bill/service-charge`)
      .set('x-device-token', 'device-service-1').send({ percent: 10 });
    expect(chosen.status).toBe(200);
    expect(chosen.body.bill.serviceChargePaise).toBeGreaterThan(0);
    expect(chosen.body.bill.totalPaise).toBe(bill.totalPaise + chosen.body.bill.serviceChargePaise);
  });
});

describe('billing settings FSSAI + CSV import + reports + audit', () => {
  it('FSSAI 14-digit validation, CSV preview/import/errors, reports totals', async () => {
    const ctx = await makeApp();
    const badFssai = await request(ctx.app)
      .patch('/staff/settings/billing').set(ctx.auth('admin')).send({ fssai: '123' });
    expect(badFssai.status).toBe(400);
    const goodFssai = await request(ctx.app)
      .patch('/staff/settings/billing').set(ctx.auth('admin'))
      .send({ fssai: '12345678901234' });
    expect(goodFssai.status).toBe(200);
    expect(goodFssai.body.billing.fssai).toBe('12345678901234');
    const waiterSettings = await request(ctx.app)
      .get('/staff/settings/billing').set(ctx.auth('waiter'));
    expect(waiterSettings.status).toBe(403);

    const template = await request(ctx.app)
      .get('/staff/menu/import/template').set(ctx.auth('admin'));
    expect(template.status).toBe(200);
    expect(template.text).toContain('name,category,price,diet');

    const csv = [
      'name,category,price,diet,description',
      'CSV Dosa,Breakfast,120,veg,"Crispy, tasty"',
      'CSV Egg Roll,Snacks,90,egg,',
      'Bad Row,Snacks,abc,veg,',
      ',Snacks,50,veg,',
    ].join('\n');
    const preview = await request(ctx.app)
      .post('/staff/menu/import').set(ctx.auth('admin'))
      .send({ csv, preview: true });
    expect(preview.status).toBe(200);
    expect(preview.body.rows).toHaveLength(2);
    expect(preview.body.errors.length).toBeGreaterThanOrEqual(2);
    const imported = await request(ctx.app)
      .post('/staff/menu/import').set(ctx.auth('admin'))
      .send({ csv, preview: false });
    expect(imported.body.created).toBe(2);
    const again = await request(ctx.app)
      .post('/staff/menu/import').set(ctx.auth('admin'))
      .send({ csv: 'name,category,price,diet,description\nCSV Dosa,Breakfast,130,veg,', preview: false });
    expect(again.body.updated).toBe(1);

    const table = await ctx.freshTable();
    const { bill } = await ctx.orderAndBill(table.qrToken, 'device-report-1');
    await request(ctx.app).post(`/staff/bills/${bill.id}/pay`)
      .set(ctx.auth('cashier')).send({ method: 'cash' });
    const report = await request(ctx.app)
      .get(`/staff/reports/full?from=${istToday()}&to=${istToday()}`)
      .set(ctx.auth('cashier'));
    expect(report.status).toBe(200);
    expect(report.body.totals.revenuePaise).toBeGreaterThan(0);
    expect(report.body.items.length).toBeGreaterThan(0);
    expect(report.body.categories.length).toBeGreaterThan(0);
    expect(report.body.payments.cash.amountPaise).toBeGreaterThan(0);
    const waiterReport = await request(ctx.app)
      .get(`/staff/reports/full?from=${istToday()}&to=${istToday()}`)
      .set(ctx.auth('waiter'));
    expect(waiterReport.status).toBe(403);

    const audit = await request(ctx.app).get('/staff/audit-log').set(ctx.auth('admin'));
    expect(audit.body.entries.some((e: any) => e.action === 'menu_csv_import')).toBe(true);
    const waiterAudit = await request(ctx.app).get('/staff/audit-log').set(ctx.auth('waiter'));
    expect(waiterAudit.status).toBe(403);
  });
});

describe('staff PIN login + switch', () => {
  it('malik PIN set kare, PIN login chale, galat PIN fail, switch list', async () => {
    const ctx = await makeApp();
    const members = await request(ctx.app).get('/staff/members').set(ctx.auth('admin'));
    const waiter = members.body.members.find((m: any) => m.role === 'waiter');
    const set = await request(ctx.app)
      .patch(`/staff/members/${waiter.id}/pin`).set(ctx.auth('admin'))
      .send({ pin: '4321', displayName: 'Ramesh' });
    expect(set.status).toBe(200);
    const login = await request(ctx.app).post('/staff/auth/pin-login')
      .send({ staffId: waiter.id, pin: '4321' });
    expect(login.status).toBe(200);
    expect(login.body.staff.displayName).toBe('Ramesh');
    const wrong = await request(ctx.app).post('/staff/auth/pin-login')
      .send({ staffId: waiter.id, pin: '0000' });
    expect(wrong.status).toBe(401);
    const list = await request(ctx.app).get('/staff/pin-switch-list').set(ctx.auth('waiter'));
    expect(list.status).toBe(200);
    expect(list.body.staff.some((s: any) => s.name === 'Ramesh' && s.hasPin)).toBe(true);
    // Waiter dusre ka PIN nahi badal sakta.
    const cashier = members.body.members.find((m: any) => m.role === 'cashier');
    const forbidden = await request(ctx.app)
      .patch(`/staff/members/${cashier.id}/pin`).set(ctx.auth('waiter'))
      .send({ pin: '1111' });
    expect(forbidden.status).toBe(403);
  });
});

describe('day-close Z report', () => {
  it('expected cash, variance, exceptions, din lock, duplicate close block', async () => {
    const ctx = await makeApp();
    const table = await ctx.freshTable();
    const { bill } = await ctx.orderAndBill(table.qrToken, 'device-z-1');
    await request(ctx.app).post(`/staff/bills/${bill.id}/discount`)
      .set(ctx.auth('waiter')).send({ percent: 5, reason: 'Z test discount' });
    const afterDiscount = await ctx.store.getBill(bill.id);
    await request(ctx.app).post(`/staff/bills/${bill.id}/pay`)
      .set(ctx.auth('cashier')).send({ method: 'cash' });

    const z = await request(ctx.app)
      .get(`/staff/reports/z?date=${istToday()}`).set(ctx.auth('cashier'));
    expect(z.status).toBe(200);
    expect(z.body.expectedCashPaise).toBe(afterDiscount!.totalPaise);
    expect(z.body.exceptions.some((e: any) => e.kind === 'discount')).toBe(true);

    const waiterClose = await request(ctx.app).post('/staff/day-close')
      .set(ctx.auth('waiter')).send({ countedCashPaise: afterDiscount!.totalPaise });
    expect(waiterClose.status).toBe(403);

    const counted = afterDiscount!.totalPaise - 5000;
    const closed = await request(ctx.app).post('/staff/day-close')
      .set(ctx.auth('admin')).send({ countedCashPaise: counted });
    expect(closed.status).toBe(201);
    expect(closed.body.close.variancePaise).toBe(-5000);

    const duplicate = await request(ctx.app).post('/staff/day-close')
      .set(ctx.auth('admin')).send({ countedCashPaise: counted });
    expect(duplicate.status).toBe(409);

    // Band din ke bill par discount edit nahi hoga.
    const table2 = await ctx.freshTable();
    const second = await ctx.orderAndBill(table2.qrToken, 'device-z-2');
    const editTry = await request(ctx.app)
      .post(`/staff/bills/${second.bill.id}/discount`).set(ctx.auth('admin'))
      .send({ percent: 5, reason: 'Band din edit try' });
    expect(editTry.status).toBe(409);
  });
});
