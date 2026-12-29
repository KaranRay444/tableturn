import type { Bill, DaySummary, Order } from './types';

/**
 * Business-day math in Asia/Kolkata. IST is a fixed UTC+5:30 offset with
 * no daylight saving, so shifting the epoch is exact — no tz database
 * needed. Orders placed at 00:30 IST belong to that IST date even though
 * they are still "yesterday" in UTC.
 */
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

/** YYYY-MM-DD of an instant in IST. */
export function istDateString(at: Date): string {
  return new Date(at.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

/** Hour of day (0-23) of an instant in IST. */
export function istHour(at: Date): number {
  return new Date(at.getTime() + IST_OFFSET_MS).getUTCHours();
}

/** UTC instants bounding one IST business date: [start, end). */
export function istDayRange(date: string): { start: Date; end: Date } {
  const startUtcMs = Date.parse(`${date}T00:00:00.000Z`) - IST_OFFSET_MS;
  return { start: new Date(startUtcMs), end: new Date(startUtcMs + 24 * 60 * 60 * 1000) };
}

/**
 * Pure day-summary computation shared by both stores. Callers pass the
 * orders placed and bills paid inside the IST day; filtering here too
 * keeps the function correct even if a caller over-fetches.
 */
export function computeDaySummary(
  date: string,
  orders: Order[],
  bills: Bill[],
  printLogs: Array<{ kind: 'bill' | 'kot'; printNumber: number; reason: string | null; createdAt: Date }> = [],
): DaySummary {
  const dayOrders = orders.filter((o) => istDateString(o.createdAt) === date);
  const paidBills = bills.filter(
    (b) => b.status === 'paid' && b.paidAt !== null && istDateString(b.paidAt) === date,
  );

  const ordersByStatus: Record<string, number> = {};
  for (const o of dayOrders) ordersByStatus[o.status] = (ordersByStatus[o.status] ?? 0) + 1;

  const itemTotals = new Map<string, { name: string; quantity: number; revenuePaise: number }>();
  for (const o of dayOrders) {
    if (o.status === 'cancelled') continue;
    for (const item of o.items) {
      const entry = itemTotals.get(item.name) ?? { name: item.name, quantity: 0, revenuePaise: 0 };
      entry.quantity += item.quantity;
      entry.revenuePaise += item.pricePaise * item.quantity;
      itemTotals.set(item.name, entry);
    }
  }
  const items = [...itemTotals.values()].sort(
    (a, b) => b.quantity - a.quantity || b.revenuePaise - a.revenuePaise,
  );

  const hourly = Array.from({ length: 24 }, (_, hour) => ({ hour, orders: 0, revenuePaise: 0 }));
  for (const o of dayOrders) hourly[istHour(o.createdAt)].orders += 1;
  for (const b of paidBills) hourly[istHour(b.paidAt!)].revenuePaise += b.totalPaise;

  const sum = (fn: (b: Bill) => number) => paidBills.reduce((s, b) => s + fn(b), 0);
  const cash = paidBills.filter((b) => b.paymentMethod === 'cash');
  const online = paidBills.filter((b) => b.paymentMethod === 'online');
  const upi = paidBills.filter((b) => b.paymentMethod === 'upi');
  const card = paidBills.filter((b) => b.paymentMethod === 'card');
  const revenuePaise = sum((b) => b.totalPaise);

  return {
    date,
    timezone: 'Asia/Kolkata',
    ordersPlaced: dayOrders.length,
    ordersByStatus,
    billsPaid: paidBills.length,
    revenuePaise,
    subtotalPaise: sum((b) => b.subtotalPaise),
    cgstPaise: sum((b) => b.cgstPaise),
    sgstPaise: sum((b) => b.sgstPaise),
    cashBills: cash.length,
    cashPaise: cash.reduce((s, b) => s + b.totalPaise, 0),
    onlineBills: online.length,
    onlinePaise: online.reduce((s, b) => s + b.totalPaise, 0),
    upiBills: upi.length,
    upiPaise: upi.reduce((s, b) => s + b.totalPaise, 0),
    cardBills: card.length,
    cardPaise: card.reduce((s, b) => s + b.totalPaise, 0),
    avgBillPaise: paidBills.length ? Math.round(revenuePaise / paidBills.length) : 0,
    items,
    topItems: items.slice(0, 5),
    hourly,
    cancelledOrders: dayOrders
      .filter((o) => o.status === 'cancelled')
      .map((o) => ({
        id: o.id,
        tableId: o.tableId,
        reason: o.cancelReason ?? null,
        cancelledBy: o.cancelledBy ?? null,
        cancelledAt: o.cancelledAt ?? null,
        itemsLabel: o.items.map((i) => `${i.quantity}× ${i.name}`).join(', '),
        totalPaise: o.items.reduce((s, i) => s + i.pricePaise * i.quantity, 0),
      })),
    reprints: (() => {
      const day = printLogs.filter(
        (l) => l.printNumber > 1 && istDateString(l.createdAt) === date,
      );
      const byReason = new Map<string, number>();
      for (const l of day) {
        const key = l.reason || 'Reason nahi diya';
        byReason.set(key, (byReason.get(key) ?? 0) + 1);
      }
      return {
        count: day.length,
        billCount: day.filter((l) => l.kind === 'bill').length,
        kotCount: day.filter((l) => l.kind === 'kot').length,
        reasons: [...byReason.entries()]
          .map(([reason, count]) => ({ reason, count }))
          .sort((a, b) => b.count - a.count),
      };
    })(),
  };
}
