import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { seedDemo } from '../src/seed';
import { PgStore } from '../src/store/pg';

/**
 * Postgres integration tests. Skipped cleanly unless DATABASE_URL is set
 * (point it at a throwaway Neon/Postgres database to run them).
 */
const databaseUrl = process.env.DATABASE_URL;

describe.skipIf(!databaseUrl)('PgStore', () => {
  let store: PgStore;

  beforeAll(async () => {
    store = new PgStore(databaseUrl!);
    await store.init();
  });

  afterAll(async () => {
    await store.close();
  });

  it('seeds and places a guest order end to end', async () => {
    const seeded = await seedDemo(store);
    const tables = seeded
      ? seeded.tables
      : (await store.listTables((await store.getStaffByEmail('admin@tableturn.demo'))!.restaurantId)).map(
          (t) => ({ label: t.label, qrToken: t.qrToken }),
        );
    const table = await store.getTableByQrToken(tables[0].qrToken);
    expect(table).not.toBeNull();

    const menu = await store.listMenu(table!.restaurantId);
    const placedOrder = await store.placeGuestOrder(table!, [
      {
        menuItemId: menu[0].id,
        name: menu[0].name,
        pricePaise: menu[0].pricePaise,
        quantity: 1,
        note: null,
      },
    ]);
  if (placedOrder.kind !== 'order') throw new Error('expected direct order');
  const { session, order } = placedOrder;
    expect(order.status).toBe('placed');
    expect(order.sessionId).toBe(session.id);
  });

  it('webhook event ids dedupe at the database level', async () => {
    const eventId = `evt_pg_test_${Date.now()}`;
    expect(await store.recordWebhookEvent(eventId, 'payment.captured')).toBe(true);
    expect(await store.recordWebhookEvent(eventId, 'payment.captured')).toBe(false);
  });
});
