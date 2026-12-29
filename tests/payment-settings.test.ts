import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { loadConfig, type Config } from '../src/config';
import { buildUpiUri, guestPaymentView, isValidUpiId } from '../src/domain/payments';
import type { Restaurant } from '../src/domain/types';
import { MemoryStore } from '../src/store/memory';

/**
 * Karan, 29 Dec 2026:
 * 1. Order complete / bill ready -> customer sees payment methods + UPI QR
 *    with the exact amount (never a fake QR without a configured UPI ID).
 * 2. Restaurant admin changes payment methods / UPI QR from their own
 *    admin login; regular staff cannot; guest sees changes immediately.
 */

let app: ReturnType<typeof createApp>['app'];
let ownerToken: string;
let restaurantId: string;
let adminToken: string;
let cashierToken: string;
let waiterToken: string;
let qrToken: string;
let menuItemId: string;
let billId: string;
let billTotalPaise: number;
const DEVICE = 'device-token-payment-1';
const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

async function login(email: string, password: string): Promise<string> {
  const res = await request(app).post('/staff/auth/login').send({ email, password });
  expect(res.status).toBe(200);
  return res.body.token;
}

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
      name: 'Test Dhaba',
      gstRateBps: 500,
      tableCount: 2,
      adminEmail: 'admin@test.example',
      adminPassword: 'test-admin-123',
      planStatus: 'trial',
    });
  expect(created.status).toBe(201);
  restaurantId = created.body.restaurant.id;
  qrToken = created.body.tables[0].qrToken;
  // Fresh restaurant: no UPI ID, UPI off, cash+card on.
  expect(created.body.restaurant.upiId).toBeNull();
  expect(created.body.restaurant.acceptUpi).toBe(false);
  expect(created.body.restaurant.acceptCash).toBe(true);
  expect(created.body.restaurant.acceptCard).toBe(true);

  for (const role of ['cashier', 'waiter']) {
    await request(app)
      .post(`/owner/api/restaurants/${restaurantId}/staff`)
      .set(auth(ownerToken))
      .send({ email: `${role}@test.example`, password: `${role}-pass-123`, role });
  }
  adminToken = await login('admin@test.example', 'test-admin-123');
  cashierToken = await login('cashier@test.example', 'cashier-pass-123');
  waiterToken = await login('waiter@test.example', 'waiter-pass-123');

  const item = await request(app)
    .post('/staff/menu')
    .set(auth(adminToken))
    .send({ name: 'Paneer Tikka', pricePaise: 24900, category: 'Starters' });
  expect(item.status).toBe(201);
  menuItemId = item.body.item.id;
});

describe('UPI domain', () => {
  it('validates UPI IDs and builds exact-amount URI', () => {
    expect(isValidUpiId('testdhaba@okhdfcbank')).toBe(true);
    expect(isValidUpiId('98765@paytm')).toBe(true);
    expect(isValidUpiId('not a upi')).toBe(false);
    expect(isValidUpiId('@okaxis')).toBe(false);
    const uri = buildUpiUri({
      upiId: 'testdhaba@okhdfcbank',
      payeeName: 'Test Dhaba',
      amountPaise: 26145,
      note: 'Table T1 bill',
    });
    expect(uri).toContain('upi://pay?');
    expect(uri).toContain('pa=testdhaba%40okhdfcbank');
    expect(uri).toContain('am=261.45');
    expect(uri).toContain('cu=INR');
  });

  it('never produces a QR without a configured UPI ID', async () => {
    const base: Restaurant = {
      id: 'r1',
      name: 'X',
      gstRateBps: 500,
      pinModeEnabled: false,
      sessionConfirmMode: 'confirm',
      isActive: true,
      planStatus: 'trial',
      upiId: null,
      acceptUpi: true, // toggled on but no ID -> still no QR
      acceptCash: true,
      acceptCard: false,
      subscriptionAmountPaise: null,
      subscriptionStatus: 'trial',
      subscriptionStartDate: null,
      subscriptionRenewalDate: null,
      subscriptionLastPaidDate: null,
      subscriptionLastPaidMethod: null,
      isOpen: true,
      openingHoursNote: null,
      logoUrl: null,
      receiptFooter: null,
      gstin: null,
      smsWebhookToken: null,
      printPaperSize: '80', printAutoBill: false, printAutoKot: false, printCopies: 1,
      receiptHeader: null, printShowLogo: true, printShowGstin: true,
      printShowTableOrder: true, printDuplicateWatermark: true, maxBillPrints: 3,
      maxQtyPerItem: 20, maxItemsPerOrder: 20, maxQtyPerOrder: 60,
      maxActiveOrdersPerTable: 10, minOrderAmountPaise: null,
      lastSmsAt: null,
      lastSmsStatus: null,
      fssai: null, packagingChargePaise: 0, roundOffEnabled: false,
      discountStaffLimitPercent: 10, serviceChargeEnabled: false,
      nextBillSeq: 1, tokenSeqDate: null, tokenSeq: 0,
      createdAt: new Date(),
    };
    const view = await guestPaymentView(base, 10000, 'T1');
    expect(view.methods).toEqual(['cash']);
    expect(view.upi).toBeNull();
  });
});

describe('payment settings role gate', () => {
  it('regular staff cannot view or edit payment settings', async () => {
    for (const token of [cashierToken, waiterToken]) {
      const get = await request(app).get('/staff/settings/payment').set(auth(token));
      expect(get.status).toBe(403);
      const patch = await request(app)
        .patch('/staff/settings/payment')
        .set(auth(token))
        .send({ upiId: 'hacker@okaxis', acceptUpi: true });
      expect(patch.status).toBe(403);
    }
    const noAuth = await request(app).get('/staff/settings/payment');
    expect(noAuth.status).toBe(401);
  });

  it('admin sees defaults; invalid combos are refused', async () => {
    const get = await request(app).get('/staff/settings/payment').set(auth(adminToken));
    expect(get.status).toBe(200);
    expect(get.body.payment).toEqual({
      upiId: null,
      acceptUpi: false,
      acceptCash: true,
      acceptCard: true,
    });

    const badId = await request(app)
      .patch('/staff/settings/payment')
      .set(auth(adminToken))
      .send({ upiId: 'not a upi id', acceptUpi: true });
    expect(badId.status).toBe(400);

    const upiNoId = await request(app)
      .patch('/staff/settings/payment')
      .set(auth(adminToken))
      .send({ acceptUpi: true });
    expect(upiNoId.status).toBe(400);

    const allOff = await request(app)
      .patch('/staff/settings/payment')
      .set(auth(adminToken))
      .send({ acceptCash: false, acceptCard: false });
    expect(allOff.status).toBe(400);
  });
});

describe('customer bill screen payment methods + QR', () => {
  it('order -> served -> bill: counter methods only until UPI configured', async () => {
    const order = await request(app)
      .post(`/guest/${qrToken}/orders`)
      .send({
        items: [{ menuItemId, quantity: 1 }],
        deviceToken: DEVICE,
        clientOrderId: 'pay-test-order-1',
      });
    expect(order.status).toBe(201);
    const orderId = order.body.order.id;
    const sessionId = order.body.session.id;

    for (const status of ['accepted', 'preparing', 'ready']) {
      const res = await request(app)
        .patch(`/staff/orders/${orderId}/status`)
        .set(auth(adminToken))
        .send({ status });
      expect(res.status).toBe(200);
    }
    const served = await request(app)
      .patch(`/staff/orders/${orderId}/status`)
      .set(auth(waiterToken))
      .send({ status: 'served' });
    expect(served.status).toBe(200);

    const bill = await request(app)
      .post(`/staff/sessions/${sessionId}/bill`)
      .set(auth(cashierToken))
      .send({});
    expect(bill.status).toBe(201);
    billId = bill.body.bill.id;
    billTotalPaise = bill.body.bill.totalPaise;
    expect(billTotalPaise).toBe(26146); // 24900 + CGST 623 + SGST 623 (5% GST, per-head rounding)

    const guest = await request(app)
      .get(`/guest/${qrToken}`)
      .set('x-device-token', DEVICE);
    expect(guest.status).toBe(200);
    expect(guest.body.payment.methods).toEqual(['cash', 'card']);
    expect(guest.body.payment.upi).toBeNull();
  });

  it('admin sets UPI ID -> guest immediately sees QR with exact amount', async () => {
    const patch = await request(app)
      .patch('/staff/settings/payment')
      .set(auth(adminToken))
      .send({ upiId: 'testdhaba@okhdfcbank', acceptUpi: true });
    expect(patch.status).toBe(200);
    expect(patch.body.payment.upiId).toBe('testdhaba@okhdfcbank');

    const guest = await request(app)
      .get(`/guest/${qrToken}`)
      .set('x-device-token', DEVICE);
    expect(guest.body.payment.methods).toEqual(['upi', 'cash', 'card']);
    expect(guest.body.payment.upi.amountPaise).toBe(billTotalPaise);
    expect(guest.body.payment.upi.uri).toContain('pa=testdhaba%40okhdfcbank');
    expect(guest.body.payment.upi.uri).toContain(
      `am=${(billTotalPaise / 100).toFixed(2)}`,
    );
    expect(guest.body.payment.upi.qrSvg).toContain('<svg');

    // A different phone (not bound to the session) never sees the QR/bill.
    const stranger = await request(app)
      .get(`/guest/${qrToken}`)
      .set('x-device-token', 'device-token-stranger-9');
    expect(stranger.body.payment).toBeNull();
    expect(stranger.body.bill).toBeNull();
  });

  it('admin disables card -> guest methods update; staff cannot confirm card', async () => {
    const patch = await request(app)
      .patch('/staff/settings/payment')
      .set(auth(adminToken))
      .send({ acceptCard: false });
    expect(patch.status).toBe(200);

    const guest = await request(app)
      .get(`/guest/${qrToken}`)
      .set('x-device-token', DEVICE);
    expect(guest.body.payment.methods).toEqual(['upi', 'cash']);

    const cardPay = await request(app)
      .post(`/staff/bills/${billId}/pay`)
      .set(auth(cashierToken))
      .send({ method: 'card' });
    expect(cardPay.status).toBe(409);
  });

  it('staff confirms UPI payment; method recorded on bill + summary + receipt', async () => {
    const pay = await request(app)
      .post(`/staff/bills/${billId}/pay`)
      .set(auth(cashierToken))
      .send({ method: 'upi' });
    expect(pay.status).toBe(200);
    expect(pay.body.bill.status).toBe('paid');
    expect(pay.body.bill.paymentMethod).toBe('upi');
    expect(pay.body.receipt.restaurantName).toBe('Test Dhaba');

    // Idempotent: confirming again changes nothing.
    const again = await request(app)
      .post(`/staff/bills/${billId}/pay`)
      .set(auth(cashierToken))
      .send({ method: 'cash' });
    expect(again.status).toBe(200);
    expect(again.body.alreadyPaid).toBe(true);
    expect(again.body.bill.paymentMethod).toBe('upi');

    const summary = await request(app)
      .get('/staff/reports/day-summary')
      .set(auth(adminToken));
    expect(summary.status).toBe(200);
    expect(summary.body.summary.upiBills).toBe(1);
    expect(summary.body.summary.upiPaise).toBe(billTotalPaise);
    expect(summary.body.summary.cashPaise).toBe(0);

    const ownerList = await request(app)
      .get('/owner/api/restaurants')
      .set(auth(ownerToken));
    const mine = ownerList.body.restaurants.find(
      (r: { id: string }) => r.id === restaurantId,
    );
    expect(mine.today.upiPaise).toBe(billTotalPaise);
    expect(mine.upiId).toBe('testdhaba@okhdfcbank');
  });

  it('owner can also edit payment settings; invalid UPI refused', async () => {
    const bad = await request(app)
      .patch(`/owner/api/restaurants/${restaurantId}`)
      .set(auth(ownerToken))
      .send({ upiId: 'bad id' });
    expect(bad.status).toBe(400);

    const ok = await request(app)
      .patch(`/owner/api/restaurants/${restaurantId}`)
      .set(auth(ownerToken))
      .send({ acceptCard: true });
    expect(ok.status).toBe(200);
    expect(ok.body.restaurant.acceptCard).toBe(true);
  });
});
