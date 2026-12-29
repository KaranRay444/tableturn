import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { loadConfig, type Config } from '../src/config';
import { parseCreditSms, redactSmsBody } from '../src/domain/smsParser';
import { MemoryStore } from '../src/store/memory';

/**
 * Karan, 29 Dec 2026:
 * 1. "payment verification kaise karenge" — manual UTR claim flow:
 *    guest claims (optional 12-digit UTR) -> staff verify in their own
 *    UPI app -> confirm/reject. Duplicate UTR can never clear two bills.
 * 2. "Ise thoda automate kar" — FREE bank-SMS forwarding auto-verification:
 *    unique amount/UTR match auto-confirms, ambiguous SMS is evidence only.
 * All SMS fixtures below are invented test data.
 */

describe('bank credit SMS parser (invented fixtures)', () => {
  it('parses common Indian bank/UPI credit formats', () => {
    expect(
      parseCreditSms('VM-HDFCBK', 'Rs.261.46 credited to your A/c XX1234 via UPI. UTR 512345678901 -HDFC Bank'),
    ).toEqual({ amountPaise: 26146, utr: '512345678901', bank: 'HDFC Bank' });
    expect(
      parseCreditSms('AD-SBIINB', 'Dear Customer, INR 1,250.00 credited to your account by UPI Ref No 601234567890. -SBI'),
    ).toEqual({ amountPaise: 125000, utr: '601234567890', bank: 'SBI' });
    expect(
      parseCreditSms('VM-ICICIB', 'ICICI Bank Acct XX999 credited with Rs 500.00 on 29-Dec. UPI:512300011122. Bal Rs 10,000'),
    ).toMatchObject({ amountPaise: 50000, bank: 'ICICI Bank' });
    expect(
      parseCreditSms('PAYTM', 'You have received Rs.750 via UPI in your Paytm wallet. Ref: 712345678901'),
    ).toMatchObject({ amountPaise: 75000, utr: '712345678901', bank: 'Paytm' });
    expect(parseCreditSms('VM-AXISBK', 'INR 99.50 received in your Axis Bank account via UPI.')).toMatchObject({
      amountPaise: 9950,
      utr: null,
      bank: 'Axis Bank',
    });
    expect(parseCreditSms('', '₹2,000 credited to your Kotak account. RRN 812345678901')).toMatchObject({
      amountPaise: 200000,
      utr: '812345678901',
      bank: 'Kotak',
    });
  });

  it('ignores debits, OTPs, promos and balance messages', () => {
    expect(parseCreditSms('VM-HDFCBK', 'Rs.500 debited from your A/c XX1234 via UPI. UTR 512345678901')).toBeNull();
    expect(parseCreditSms('VM-SBIINB', 'Your OTP is 123456. Do not share. Rs.1000 credited offer inside')).toBeNull();
    expect(parseCreditSms('VM-PAYTM', 'Get Rs.100 cashback offer! Apply now and earn more')).toBeNull();
    expect(parseCreditSms('VM-HDFCBK', 'Available balance in your A/c XX1234 is Rs.10,500.00')).toBeNull();
    expect(parseCreditSms('VM-HDFCBK', 'Rs.2,000 spent on your card at STORE')).toBeNull();
    expect(parseCreditSms('', 'hello')).toBeNull();
  });

  it('redacts account numbers before storing evidence', () => {
    const redacted = redactSmsBody('Rs.261.46 credited to A/c 12345678901234 via UPI UTR 512345678901');
    expect(redacted).not.toContain('12345678901234');
    expect(redacted).not.toContain('512345678901');
    expect(redacted).toContain('••1234');
  });
});

let app: ReturnType<typeof createApp>['app'];
let restaurantId: string;
let adminToken: string;
let cashierToken: string;
let waiterToken: string;
let kitchenToken: string;
let smsToken: string;
let qrTokens: string[] = [];
let menuItemId: string;
const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

async function login(email: string, password: string): Promise<string> {
  const res = await request(app).post('/staff/auth/login').send({ email, password });
  expect(res.status).toBe(200);
  return res.body.token;
}

let orderSeq = 0;
async function makeBill(tableIdx: number, device: string) {
  orderSeq += 1;
  const qrToken = qrTokens[tableIdx];
  const order = await request(app)
    .post(`/guest/${qrToken}/orders`)
    .send({
      items: [{ menuItemId, quantity: 1 }],
      deviceToken: device,
      clientOrderId: `verify-order-${orderSeq}`,
    });
  expect(order.status).toBe(201);
  const orderId = order.body.order.id;
  const sessionId = order.body.session.id;
  for (const status of ['accepted', 'preparing', 'ready']) {
    await request(app).patch(`/staff/orders/${orderId}/status`).set(auth(adminToken)).send({ status });
  }
  await request(app)
    .patch(`/staff/orders/${orderId}/status`)
    .set(auth(waiterToken))
    .send({ status: 'served' });
  const bill = await request(app)
    .post(`/staff/sessions/${sessionId}/bill`)
    .set(auth(cashierToken))
    .send({});
  expect(bill.status).toBe(201);
  return { qrToken, billId: bill.body.bill.id as string, totalPaise: bill.body.bill.totalPaise as number };
}

const claim = (qrToken: string, device: string, body: Record<string, unknown>) =>
  request(app)
    .post(`/guest/${qrToken}/bill/payment-claim`)
    .set('x-device-token', device)
    .send({ deviceToken: device, ...body });

const smsWebhook = (token: string, body: Record<string, unknown>) =>
  request(app)
    .post(`/webhooks/payment-sms/${restaurantId}`)
    .set('x-tableturn-token', token)
    .send(body);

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
  const created = await request(app)
    .post('/owner/api/restaurants')
    .set(auth(owner.body.token))
    .send({
      name: 'Verify Dhaba',
      gstRateBps: 500,
      tableCount: 4,
      adminEmail: 'admin@verify.example',
      adminPassword: 'test-admin-123',
      planStatus: 'trial',
    });
  expect(created.status).toBe(201);
  restaurantId = created.body.restaurant.id;
  qrTokens = created.body.tables.map((t: { qrToken: string }) => t.qrToken);

  for (const role of ['cashier', 'waiter', 'kitchen']) {
    await request(app)
      .post(`/owner/api/restaurants/${restaurantId}/staff`)
      .set(auth(owner.body.token))
      .send({ email: `${role}@verify.example`, password: `${role}-pass-123`, role });
  }
  adminToken = await login('admin@verify.example', 'test-admin-123');
  cashierToken = await login('cashier@verify.example', 'cashier-pass-123');
  waiterToken = await login('waiter@verify.example', 'waiter-pass-123');
  kitchenToken = await login('kitchen@verify.example', 'kitchen-pass-123');

  const item = await request(app)
    .post('/staff/menu')
    .set(auth(adminToken))
    .send({ name: 'Dal Fry', pricePaise: 24900, category: 'Main' });
  menuItemId = item.body.item.id;

  const pay = await request(app)
    .patch('/staff/settings/payment')
    .set(auth(adminToken))
    .send({ upiId: 'verifydhaba@okhdfcbank', acceptUpi: true });
  expect(pay.status).toBe(200);
});

describe('manual UTR claim flow', () => {
  const DEVICE = 'device-verify-1';
  let billId: string;
  let totalPaise: number;

  it('guest claims with UTR; tampered amount is ignored; stranger cannot claim', async () => {
    const made = await makeBill(0, DEVICE);
    billId = made.billId;
    totalPaise = made.totalPaise;

    const stranger = await claim(made.qrToken, 'device-stranger-1', { utr: '512345678901' });
    expect(stranger.status).toBe(403);

    const badUtr = await claim(made.qrToken, DEVICE, { utr: '12345' });
    expect(badUtr.status).toBe(400);

    const res = await claim(made.qrToken, DEVICE, {
      utr: '5123 4567 8901',
      amountPaise: 1, // tamper attempt — server must use the bill total
    });
    expect(res.status).toBe(200);
    expect(res.body.claim.status).toBe('pending');
    expect(res.body.claim.amountPaise).toBe(totalPaise);
    expect(res.body.claim.utr).toBe('512345678901');
    expect(res.body.bill.paymentClaimStatus).toBe('pending');

    // Guest sees the waiting state on refetch.
    const guest = await request(app).get(`/guest/${made.qrToken}`).set('x-device-token', DEVICE);
    expect(guest.body.bill.paymentClaimStatus).toBe('pending');
    expect(guest.body.bill.paymentUtr).toBe('512345678901');
  });

  it('staff claims list is waiter/cashier/admin; reject sends guest back to retry', async () => {
    const waiterList = await request(app).get('/staff/payment-claims').set(auth(waiterToken));
    expect(waiterList.status).toBe(200);

    const list = await request(app).get('/staff/payment-claims').set(auth(cashierToken));
    expect(list.status).toBe(200);
    expect(list.body.claims).toHaveLength(1);
    expect(list.body.claims[0]).toMatchObject({
      billId,
      amountPaise: totalPaise,
      utr: '512345678901',
      tableLabel: 'T1',
    });

    const kitchenReject = await request(app)
      .post(`/staff/bills/${billId}/payment-claim/reject`)
      .set(auth(kitchenToken))
      .send({ reason: 'not_received' });
    expect(kitchenReject.status).toBe(403);

    const reject = await request(app)
      .post(`/staff/bills/${billId}/payment-claim/reject`)
      .set(auth(cashierToken))
      .send({ reason: 'not_received' });
    expect(reject.status).toBe(200);
    expect(reject.body.bill.status).toBe('unpaid');
    expect(reject.body.bill.paymentClaimStatus).toBe('rejected');
    expect(reject.body.bill.paymentRejectedCount).toBe(1);
    expect(reject.body.bill.lastPaymentRejectReason).toBe('not_received');
    expect(reject.body.bill.paymentUtr).toBeNull();
  });

  it('re-claim without UTR, staff confirms with UTR typed at counter; audit recorded', async () => {
    const res = await claim(qrTokens[0], DEVICE, { utr: null });
    expect(res.status).toBe(200);
    expect(res.body.claim.utr).toBeNull();

    const pay = await request(app)
      .post(`/staff/bills/${billId}/pay`)
      .set(auth(cashierToken))
      .send({ method: 'upi', utr: '512345678901' });
    expect(pay.status).toBe(200);
    expect(pay.body.bill.status).toBe('paid');
    expect(pay.body.bill.paymentMethod).toBe('upi');
    expect(pay.body.bill.paymentUtr).toBe('512345678901');
    expect(pay.body.bill.verifiedAt).toBeTruthy();
    expect(pay.body.bill.verifiedByStaffId).toBeTruthy();
    expect(pay.body.bill.paymentClaimStatus).toBe('none');
  });

  it('same UTR cannot claim or confirm a second bill', async () => {
    const made = await makeBill(1, 'device-verify-2');
    const dupClaim = await claim(made.qrToken, 'device-verify-2', { utr: '512345678901' });
    expect(dupClaim.status).toBe(409);
    expect(dupClaim.body.error.code).toBe('DUPLICATE_UTR');

    const okClaim = await claim(made.qrToken, 'device-verify-2', { utr: null });
    expect(okClaim.status).toBe(200);

    const dupPay = await request(app)
      .post(`/staff/bills/${made.billId}/pay`)
      .set(auth(cashierToken))
      .send({ method: 'upi', utr: '512345678901' });
    expect(dupPay.status).toBe(409);
    expect(dupPay.body.error.code).toBe('DUPLICATE_UTR');

    // Cash still works as the simple fallback.
    const cash = await request(app)
      .post(`/staff/bills/${made.billId}/pay`)
      .set(auth(cashierToken))
      .send({ method: 'cash' });
    expect(cash.status).toBe(200);
    expect(cash.body.bill.paymentMethod).toBe('cash');
  });
});

describe('SMS auto-verification', () => {
  it('token is admin-only; parser test confirms nothing', async () => {
    for (const token of [cashierToken, waiterToken]) {
      const res = await request(app).get('/staff/settings/payment-sms').set(auth(token));
      expect(res.status).toBe(403);
    }
    const view = await request(app).get('/staff/settings/payment-sms').set(auth(adminToken));
    expect(view.status).toBe(200);
    expect(view.body.sms.webhookPath).toBe(`/webhooks/payment-sms/${restaurantId}`);
    expect(view.body.sms.token).toBeTruthy();
    smsToken = view.body.sms.token;

    const parse = await request(app)
      .post('/staff/settings/payment-sms/parse-test')
      .set(auth(adminToken))
      .send({ sender: 'VM-HDFCBK', body: 'Rs.261.46 credited via UPI. UTR 512345678902' });
    expect(parse.status).toBe(200);
    expect(parse.body.parsed).toMatchObject({ amountPaise: 26146, utr: '512345678902' });
  });

  it('wrong token 401; debit SMS ignored', async () => {
    const wrong = await smsWebhook('wrong-token', {
      sender: 'VM-HDFCBK',
      body: 'Rs.261.46 credited via UPI. UTR 512345678903',
    });
    expect(wrong.status).toBe(401);

    const debit = await smsWebhook(smsToken, {
      sender: 'VM-HDFCBK',
      body: 'Rs.261.46 debited from your A/c via UPI. UTR 512345678903',
    });
    expect(debit.status).toBe(200);
    expect(debit.body.ignored).toBe(true);
  });

  it('unique pending claim auto-confirms from bank SMS; duplicate SMS idempotent', async () => {
    const made = await makeBill(2, 'device-verify-3');
    const amount = (made.totalPaise / 100).toFixed(2);
    const res = await claim(made.qrToken, 'device-verify-3', { utr: '612345678901' });
    expect(res.status).toBe(200);

    const smsBody = `Rs.${amount} credited to your A/c XX1234 via UPI. UTR 612345678901 -HDFC Bank`;
    const hook = await smsWebhook(smsToken, { sender: 'VM-HDFCBK', body: smsBody });
    expect(hook.status).toBe(200);
    expect(hook.body.status).toBe('auto_matched');
    expect(hook.body.tableLabel).toBe('T3');

    const guest = await request(app)
      .get(`/guest/${made.qrToken}`)
      .set('x-device-token', 'device-verify-3');
    expect(guest.body.lastPaidBill?.id).toBe(made.billId);
    expect(guest.body.lastPaidBill?.paymentMethod).toBe('upi');
    expect(guest.body.lastPaidBill?.verifiedByStaffId).toBe('sms-auto');
    expect(guest.body.lastPaidBill?.paymentUtr).toBe('612345678901');

    const again = await smsWebhook(smsToken, { sender: 'VM-HDFCBK', body: smsBody });
    expect(again.status).toBe(200);
    expect(again.body.duplicate).toBe(true);
  });

  it('ambiguous same-amount claims do NOT auto-confirm; SMS becomes evidence', async () => {
    // Two tables, same menu item => same bill amount, both claim without UTR.
    const a = await makeBill(3, 'device-verify-4');
    await claim(a.qrToken, 'device-verify-4', { utr: null });
    // Reuse table 1 (now free) for the second same-amount bill.
    const b = await makeBill(0, 'device-verify-5');
    await claim(b.qrToken, 'device-verify-5', { utr: null });
    expect(a.totalPaise).toBe(b.totalPaise);
    const amount = (a.totalPaise / 100).toFixed(2);

    const hook = await smsWebhook(smsToken, {
      sender: 'AD-SBIINB',
      body: `INR ${amount} credited to your account by UPI. -SBI`,
    });
    expect(hook.status).toBe(200);
    expect(hook.body.status).toBe('evidence');
    expect(hook.body.candidateCount).toBe(2);

    const list = await request(app).get('/staff/payment-claims').set(auth(cashierToken));
    expect(list.body.claims).toHaveLength(2);
    const evidence = list.body.smsEvidence.find(
      (e: { amountPaise: number }) => e.amountPaise === a.totalPaise,
    );
    expect(evidence).toBeTruthy();
    expect(evidence.possibleBills).toHaveLength(2);

    // Staff one-tap confirms the right table from the evidence.
    const pay = await request(app)
      .post(`/staff/bills/${a.billId}/pay`)
      .set(auth(cashierToken))
      .send({ method: 'upi', utr: '712345678901' });
    expect(pay.status).toBe(200);

    // Now the remaining claim is unique: a fresh SMS with its UTR auto-matches.
    const claimB = await claim(b.qrToken, 'device-verify-5', { utr: '812345678901' });
    expect(claimB.status).toBe(200);
    const hook2 = await smsWebhook(smsToken, {
      sender: 'VM-HDFCBK',
      body: `Rs.${amount} credited via UPI. UTR 812345678901 -HDFC Bank`,
    });
    expect(hook2.body.status).toBe('auto_matched');
  });
});
