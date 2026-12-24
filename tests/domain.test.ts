import { describe, expect, it } from 'vitest';
import { computeBill } from '../src/domain/billing';
import { canTransition, isTerminal } from '../src/domain/orderState';

describe('order state machine', () => {
  it('allows the happy path in order', () => {
    const path = ['placed', 'accepted', 'preparing', 'ready', 'served', 'billed', 'paid'] as const;
    for (let i = 0; i < path.length - 1; i += 1) {
      expect(canTransition(path[i], path[i + 1])).toBe(true);
    }
  });

  it('rejects skipping states', () => {
    expect(canTransition('placed', 'preparing')).toBe(false);
    expect(canTransition('placed', 'served')).toBe(false);
    expect(canTransition('ready', 'billed')).toBe(false);
    expect(canTransition('served', 'paid')).toBe(false);
  });

  it('rejects going backwards', () => {
    expect(canTransition('preparing', 'accepted')).toBe(false);
    expect(canTransition('served', 'ready')).toBe(false);
  });

  it('allows cancellation only before preparation starts', () => {
    expect(canTransition('placed', 'cancelled')).toBe(true);
    expect(canTransition('accepted', 'cancelled')).toBe(true);
    expect(canTransition('preparing', 'cancelled')).toBe(false);
    expect(canTransition('served', 'cancelled')).toBe(false);
  });

  it('paid and cancelled are terminal', () => {
    expect(isTerminal('paid')).toBe(true);
    expect(isTerminal('cancelled')).toBe(true);
    expect(isTerminal('placed')).toBe(false);
  });
});

describe('GST billing', () => {
  it('splits 5% GST into equal CGST and SGST', () => {
    // ₹200.00 subtotal -> ₹5 CGST + ₹5 SGST -> ₹210 total
    const bill = computeBill([{ pricePaise: 20000, quantity: 1 }], 500);
    expect(bill).toEqual({
      subtotalPaise: 20000,
      cgstPaise: 500,
      sgstPaise: 500,
      totalPaise: 21000,
    });
  });

  it('multiplies quantities before taxing', () => {
    const bill = computeBill(
      [
        { pricePaise: 12900, quantity: 2 },
        { pricePaise: 4900, quantity: 1 },
      ],
      500,
    );
    expect(bill.subtotalPaise).toBe(30700);
    expect(bill.cgstPaise).toBe(768); // 2.5% of 30700 = 767.5 -> 768 half-up
    expect(bill.sgstPaise).toBe(768);
    expect(bill.totalPaise).toBe(30700 + 1536);
  });

  it('printed numbers always add up, even with awkward paise', () => {
    for (const subtotal of [1, 99, 101, 333, 9999, 12345, 77777]) {
      const bill = computeBill([{ pricePaise: subtotal, quantity: 1 }], 500);
      expect(bill.subtotalPaise + bill.cgstPaise + bill.sgstPaise).toBe(bill.totalPaise);
      expect(bill.cgstPaise).toBe(bill.sgstPaise);
    }
  });

  it('supports other GST slabs', () => {
    // 18% on ₹1000 -> ₹90 + ₹90
    const bill = computeBill([{ pricePaise: 100000, quantity: 1 }], 1800);
    expect(bill.cgstPaise).toBe(9000);
    expect(bill.totalPaise).toBe(118000);
  });

  it('zero-rated bill has no tax', () => {
    const bill = computeBill([{ pricePaise: 5000, quantity: 3 }], 0);
    expect(bill.totalPaise).toBe(15000);
    expect(bill.cgstPaise).toBe(0);
  });
});
