import 'dotenv/config';
import { createApp } from './app';
import { loadConfig } from './config';
import { seedDemo } from './seed';
import { MemoryStore } from './store/memory';
import { PgStore } from './store/pg';
import type { Store } from './store/store';

async function main() {
  const config = loadConfig();
  const store: Store = config.databaseUrl
    ? new PgStore(config.databaseUrl)
    : new MemoryStore();

  await store.init();
  console.log(
    config.databaseUrl
      ? 'TableTurn: using PostgreSQL store'
      : 'TableTurn: DATABASE_URL not set, using in-memory demo store (data resets on restart)',
  );

  if (config.seedDemo) {
    const seeded = await seedDemo(store);
    if (seeded) {
      console.log('Demo restaurant seeded. Table QR tokens:');
      for (const table of seeded.tables) {
        console.log(`  ${table.label}: /t/${table.qrToken}`);
      }
      console.log('Demo staff logins: admin/waiter/kitchen/cashier@tableturn.demo / demo1234');
    }
  }

  const { server } = createApp(store, config);
  server.listen(config.port, () => {
    console.log(`TableTurn listening on http://localhost:${config.port}`);
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
