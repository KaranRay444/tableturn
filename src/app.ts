import express from 'express';
import { createServer, type Server } from 'http';
import { join } from 'path';
import type { Config } from './config';
import { errorHandler } from './errors';
import { attachRealtime, type Realtime } from './realtime/socket';
import { guestRouter } from './routes/guest';
import { ownerRouter } from './routes/owner';
import { staffRouter } from './routes/staff';
import { webhookRouter } from './routes/webhooks';
import type { Store } from './store/store';

export interface AppHandle {
  app: express.Express;
  server: Server;
  realtime: Realtime;
}

export function createApp(store: Store, config: Config): AppHandle {
  const app = express();
  // Behind Render's proxy: req.ip must be the real client for rate limits.
  app.set('trust proxy', 1);
  const server = createServer(app);
  const realtime = attachRealtime(server, config, store);

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', service: 'tableturn' });
  });

  // Webhooks need the raw body for signature verification, so they are
  // mounted before the JSON parser.
  app.use('/webhooks', webhookRouter(store, config, realtime));
  // 1mb so staff can upload a compressed menu photo (data URL) in JSON.
  app.use(express.json({ limit: '1mb' }));

  // Browser pages (vanilla JS in public/, no build step). Declared before
  // the API routers so /staff serves the staff app while /staff/* API paths
  // still reach the router.
  const page = (file: string) => (_req: express.Request, res: express.Response) =>
    res.sendFile(join(__dirname, '..', 'public', file));
  app.get('/t/:qrToken', page('guest.html'));
  app.get(['/staff', '/staff/kitchen', '/staff/floor', '/staff/admin'], page('staff.html'));
  app.get('/owner', page('owner.html'));

  app.use('/guest', guestRouter(store, config, realtime));
  app.use('/staff', staffRouter(store, config, realtime));
  app.use('/owner/api', ownerRouter(store, config));

  app.use(express.static(join(__dirname, '..', 'public')));
  app.use(errorHandler);

  return { app, server, realtime };
}
