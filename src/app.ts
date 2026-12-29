import express from 'express';
import { createServer, type Server } from 'http';
import { join } from 'path';
import type { Config } from './config';
import { errorHandler } from './errors';
import { attachRealtime, type Realtime } from './realtime/socket';
import { iconPng } from './pwa/icon';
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

  // PWA icons (Batch A): PNGs drawn in code — see src/pwa/icon.ts for why
  // they are not binary files in the repo. Long cache; content is fixed.
  const sendIcon = (size: number, maskable = false) =>
    (_req: express.Request, res: express.Response) => {
      res
        .type('image/png')
        .set('Cache-Control', 'public, max-age=604800, immutable')
        .send(iconPng(size, maskable));
    };
  app.get('/icons/icon-192.png', sendIcon(192));
  app.get('/icons/icon-512.png', sendIcon(512));
  app.get('/icons/icon-maskable-512.png', sendIcon(512, true));
  app.get('/apple-touch-icon.png', sendIcon(192));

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
  app.get(['/staff', '/staff/kitchen', '/staff/floor', '/staff/summary', '/staff/admin'], page('staff.html'));
  app.get('/owner', page('owner.html'));
  // Customer demo entry (landing card): seedha demo table ke guest page par.
  app.get('/demo', async (_req, res, next) => {
    try {
      const demo = (await store.listRestaurants()).find((r) => r.name === 'Demo Restaurant');
      const tables = demo ? await store.listTables(demo.id) : [];
      if (tables.length) return res.redirect(`/t/${tables[0].qrToken}`);
      return res.redirect('/');
    } catch (err) { return next(err); }
  });

  app.use('/guest', guestRouter(store, config, realtime));
  app.use('/staff', staffRouter(store, config, realtime));
  app.use('/owner/api', ownerRouter(store, config));

  app.use(express.static(join(__dirname, '..', 'public')));
  // Friendly 404 for browsers (audit fix, 29 Dec 2026); API paths keep JSON.
  app.use((req, res, next) => {
    if (req.path.startsWith('/guest') || req.path.startsWith('/staff/')
      || req.path.startsWith('/owner/api') || req.path.startsWith('/webhooks')) {
      return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Ye cheez nahi mili — page refresh karke dobara try karo.' } });
    }
    if (req.method !== 'GET') return next();
    res.status(404).type('html').send(`<!doctype html><html lang="hi"><head><meta charset="utf-8">
      <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no">
      <title>Page nahi mila — TableTurn</title></head>
      <body style="font-family:system-ui;background:#FAF5EC;color:#141414;display:grid;place-items:center;min-height:100vh;margin:0;padding:20px;text-align:center">
      <div><div style="font-size:52px">🍽️</div><h1>Ye page nahi mila</h1>
      <p>Link galat ho sakta hai. Table ka QR dobara scan karo, ya staff se bolo.</p>
      <p style="margin-top:22px;display:flex;gap:10px;justify-content:center;flex-wrap:wrap">
      <a href="/" style="background:#141210;color:#fff;text-decoration:none;font-weight:700;padding:14px 24px;border-radius:999px;min-height:48px;display:inline-flex;align-items:center">Home par jao</a>
      <a href="/staff" style="background:#fff;color:#141210;text-decoration:none;font-weight:700;padding:14px 24px;border-radius:999px;min-height:48px;display:inline-flex;align-items:center;border:1.5px solid #e5d9c6">Restaurant Login</a>
      </p></div></body></html>`);
  });
  app.use(errorHandler);

  return { app, server, realtime };
}
