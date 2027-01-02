import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { loadConfig, type Config } from '../src/config';
import { seedDemo } from '../src/seed';
import { MemoryStore } from '../src/store/memory';

const pub = join(__dirname, '..', 'public');
const read = (f: string) => readFileSync(join(pub, f), 'utf8');

describe('discoverability: login, UPI setting, customer receipt (Karan 29 Dec)', () => {
  it('landing has clear entry cards and no public demo instructions', () => {
    const html = read('index.html');
    expect(html).toContain('Guests scan the table QR');
    expect(html).not.toContain('Customer Demo');
    expect(html).toContain('Restaurant Login (Malik / Staff)');
    expect(html).toContain('Owner Dashboard');
    expect(html).not.toContain('href="/demo"');
    expect(html).toContain('href="/privacy"');
    expect(html).toContain('href="/terms"');
    expect(html).toContain('href="/staff"');
    expect(html).toContain('href="/owner"');
    expect(html).not.toContain('demo1234');
  });

  it('staff login page says Restaurant Login and explains malik + roles', () => {
    const html = read('staff.html');
    expect(html).toContain('<h1>Restaurant Login</h1>');
    expect(html).toContain('malik (admin), waiter, kitchen aur cashier');
    expect(html).toContain('UPI QR setting Admin tab me sabse upar');
    // no public demo instructions or credentials (Karan 2 Jan 2027)
    expect(html).not.toContain('demo-logins');
    expect(html).not.toContain('demo1234');
    expect(read('js/staff.js')).not.toContain('demo1234');
  });

  it('admin: Payment/UPI first, setup checklist, section chips', () => {
    const js = read('js/staff.js');
    expect(js).toContain('setup-checklist');
    expect(js).toContain('Setup baki hai');
    expect(js).toContain('admin-chips');
    for (const id of ['admin-payment', 'admin-menu', 'admin-tables', 'admin-staff',
      'admin-sms', 'admin-subscription', 'admin-restaurant']) {
      expect(js, id).toContain(`id="${id}"`);
      expect(js, id).toContain(`data-admin-jump="${id}"`);
    }
    // Payment card renders before open/closed + PIN cards in admin
    const adminAt = js.indexOf("dashHead('Admin — Restaurant Malik'");
    const payAt = js.indexOf('id="admin-payment"', adminAt);
    const openAt = js.indexOf('id="admin-restaurant"', adminAt);
    expect(payAt).toBeGreaterThan(adminAt);
    expect(payAt).toBeLessThan(openAt);
  });

  it('customer receipt: no print, download + tear + sound; staff keeps print', () => {
    const receipt = read('js/receipt.js');
    expect(receipt).toContain("options.audience === 'customer'");
    expect(receipt).toContain('if (!customer) inner.appendChild(tools)');
    expect(receipt).toContain('Download receipt');
    expect(receipt).toContain('Receipt dekho');
    expect(receipt).toContain('playPrinter');
    expect(receipt).toContain('playTear');
    expect(receipt).toContain('playDing');
    expect(receipt).toContain('tableturn.receiptSound');
    expect(read('js/guest.js')).toContain("{ audience: 'customer' }");
    expect(read('js/staff.js')).toContain("audience: 'staff'");
    // customer bill screen itself has no print button
    expect(read('js/guest.js')).not.toMatch(/print/i);
  });

  describe('public pages after demo-instruction removal', () => {
    let app: ReturnType<typeof createApp>['app'];
    beforeAll(async () => {
      const store = new MemoryStore();
      await seedDemo(store);
      const config: Config = { ...loadConfig({}), jwtSecret: 'test-secret' };
      ({ app } = createApp(store, config));
    });
    it('no public /demo entry; demo account itself still logs in', async () => {
      const res = await request(app).get('/demo');
      expect(res.status).toBe(404);
      const login = await request(app).post('/staff/auth/login')
        .send({ email: 'admin@tableturn.demo', password: 'demo1234' });
      expect(login.status).toBe(200);
    });
    it('privacy and terms pages serve', async () => {
      for (const path of ['/privacy', '/terms']) {
        const res = await request(app).get(path);
        expect(res.status, path).toBe(200);
        expect(res.text).toContain('TableTurn');
      }
    });
  });
});
