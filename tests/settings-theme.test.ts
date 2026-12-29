import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { loadConfig, type Config } from '../src/config';
import { MemoryStore } from '../src/store/memory';

// settings.js / i18n.js are browser scripts with CommonJS exports for tests.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const settings = require('../public/js/settings.js');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const i18n = require('../public/js/i18n.js');

const pub = join(__dirname, '..', 'public');

/**
 * Settings + Themes (Karan, 29 Dec 2026): light/dark + accent + sound/
 * vibration/text-size per device, and admin-only restaurant branding
 * (logo, receipt footer, GSTIN) exposed to guests.
 */

describe('settings: theme persistence logic', () => {
  it('defaults are light cream, black accent, normal text, sound+vibration on', () => {
    expect(settings.normalizeSettings({})).toEqual({
      theme: 'light',
      accent: 'black',
      textSize: 'normal',
      receiptSound: true,
      alertSound: true,
      vibration: true,
    });
    expect(settings.normalizeSettings(null)).toEqual(settings.DEFAULTS);
  });

  it('saved choices round-trip through storage keys', () => {
    const store = new Map<string, string>([
      ['tableturn.theme', 'dark'],
      ['tableturn.accent', 'orange'],
      ['tableturn.textSize', 'large'],
      ['tableturn.receiptSound', 'off'],
      ['tableturn.alertSound', 'off'],
      ['tableturn.vibration', 'off'],
    ]);
    const read = settings.readSettings({ getItem: (k: string) => store.get(k) ?? null });
    expect(read).toEqual({
      theme: 'dark',
      accent: 'orange',
      textSize: 'large',
      receiptSound: false,
      alertSound: false,
      vibration: false,
    });
    expect(settings.settingsAttrs(read)).toEqual({
      theme: 'dark',
      accent: 'orange',
      textSize: 'large',
    });
  });

  it('garbage saved values fall back to defaults, never break the page', () => {
    const read = settings.readSettings({
      getItem: () => 'banana',
    });
    expect(read).toEqual(settings.DEFAULTS);
    const throwing = settings.readSettings({
      getItem: () => { throw new Error('private mode'); },
    });
    expect(throwing).toEqual(settings.DEFAULTS);
  });

  it('receipt sound key matches receipt.js (on unless explicitly off)', () => {
    expect(settings.KEYS.receiptSound).toBe('tableturn.receiptSound');
    const receiptSrc = readFileSync(join(pub, 'js', 'receipt.js'), 'utf8');
    expect(receiptSrc).toContain("localStorage.getItem('tableturn.receiptSound') !== 'off'");
    expect(settings.normalizeSettings({ receiptSound: 'on' }).receiptSound).toBe(true);
    expect(settings.normalizeSettings({ receiptSound: null }).receiptSound).toBe(true);
  });

  it('GSTIN + logo validation mirrors the server', () => {
    expect(settings.isValidGstin('24ABCDE1234F1Z5')).toBe(true);
    expect(settings.isValidGstin('24abcde1234f1z5')).toBe(true);
    expect(settings.isValidGstin('ABCDE1234F')).toBe(false);
    expect(settings.isValidGstin('')).toBe(false);
    expect(settings.logoDataUrlOk('data:image/jpeg;base64,/9j/abc=')).toBe(true);
    expect(settings.logoDataUrlOk('data:text/html;base64,PHNjcmlwdD4=')).toBe(false);
    expect(settings.logoDataUrlOk(`data:image/png;base64,${'A'.repeat(400_001)}`)).toBe(false);
  });

  it('settings load on guest/staff/owner, zoom stays disabled, dark+accent CSS exists', () => {
    for (const page of ['guest.html', 'staff.html', 'owner.html']) {
      const html = readFileSync(join(pub, page), 'utf8');
      expect(html, page).toContain('/css/settings.css');
      expect(html, page).toContain('/js/settings.js');
      expect(html, page).toContain('tt-settings-slot');
      expect(html, page).toContain('maximum-scale=1');
    }
    const css = readFileSync(join(pub, 'css', 'settings.css'), 'utf8');
    expect(css).toContain('html[data-theme="dark"]');
    for (const accent of ['orange', 'green', 'blue']) {
      expect(css).toContain(`html[data-accent="${accent}"]`);
    }
    expect(css).toContain('html[data-text-size="large"]');
    // 44px tap targets on the injected controls.
    expect(css).toContain('min-height: 44px');
  });

  it('every settings string translates in EN / Hindi / Hinglish', () => {
    const keys = [
      'Settings', 'Language', 'Theme', 'Accent colour', 'Sound & vibration',
      'Receipt sound', 'Alert sound', 'Vibration', 'Text size', 'Install app',
      'Restaurant branding', 'Save branding', 'Help', 'About', 'Privacy', 'Terms',
    ];
    for (const key of keys) {
      expect(i18n.translate(key, 'en').length, key).toBeGreaterThan(0);
      expect(i18n.translate(key, 'hi'), key).toMatch(/[\u0900-\u097F]/);
      expect(i18n.translate(key, 'hinglish').length, key).toBeGreaterThan(0);
    }
  });
});

describe('branding endpoint: admin-only, validated, guest-visible', () => {
  let app: ReturnType<typeof createApp>['app'];
  let adminToken: string;
  let waiterToken: string;
  let qrToken: string;
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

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
        name: 'Branding Dhaba',
        gstRateBps: 500,
        tableCount: 1,
        adminEmail: 'admin@brand.example',
        adminPassword: 'test-admin-123',
        planStatus: 'trial',
      });
    expect(created.status).toBe(201);
    qrToken = created.body.tables[0].qrToken;
    await request(app)
      .post(`/owner/api/restaurants/${created.body.restaurant.id}/staff`)
      .set(auth(owner.body.token))
      .send({ email: 'waiter@brand.example', password: 'waiter-pass-123', role: 'waiter' });
    const login = async (email: string, password: string) =>
      (await request(app).post('/staff/auth/login').send({ email, password })).body.token;
    adminToken = await login('admin@brand.example', 'test-admin-123');
    waiterToken = await login('waiter@brand.example', 'waiter-pass-123');
  });

  it('waiter can neither view nor edit branding (403); no login is 401', async () => {
    expect((await request(app).get('/staff/settings/branding').set(auth(waiterToken))).status).toBe(403);
    expect(
      (await request(app)
        .patch('/staff/settings/branding')
        .set(auth(waiterToken))
        .send({ gstin: '24ABCDE1234F1Z5' })).status,
    ).toBe(403);
    expect((await request(app).get('/staff/settings/branding')).status).toBe(401);
  });

  it('admin starts with empty branding and can save logo + footer + GSTIN', async () => {
    const before = await request(app).get('/staff/settings/branding').set(auth(adminToken));
    expect(before.status).toBe(200);
    expect(before.body.branding).toEqual({ logoUrl: null, receiptFooter: null, gstin: null, fssai: null });

    const logo = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';
    const saved = await request(app)
      .patch('/staff/settings/branding')
      .set(auth(adminToken))
      .send({ logoUrl: logo, receiptFooter: 'Dhanyavaad! Phir aaiye 🙏', gstin: '24abcde1234f1z5' });
    expect(saved.status).toBe(200);
    expect(saved.body.branding).toEqual({
      logoUrl: logo,
      receiptFooter: 'Dhanyavaad! Phir aaiye 🙏',
      gstin: '24ABCDE1234F1Z5', // normalised to uppercase
      fssai: null,
    });
  });

  it('guest state exposes logo/footer/GSTIN for header + receipt', async () => {
    const guest = await request(app).get(`/guest/${qrToken}`);
    expect(guest.status).toBe(200);
    expect(guest.body.restaurant.logoUrl).toContain('data:image/jpeg');
    expect(guest.body.restaurant.receiptFooter).toContain('Dhanyavaad');
    expect(guest.body.restaurant.gstin).toBe('24ABCDE1234F1Z5');
  });

  it('validation: bad GSTIN, overlong footer, oversized/non-image logo rejected', async () => {
    const bad = async (body: Record<string, unknown>) =>
      (await request(app).patch('/staff/settings/branding').set(auth(adminToken)).send(body)).status;
    expect(await bad({ gstin: 'NOT-A-GSTIN' })).toBe(400);
    expect(await bad({ gstin: '24ABCDE1234F1Z' })).toBe(400); // 14 chars
    expect(await bad({ receiptFooter: 'x'.repeat(121) })).toBe(400);
    expect(await bad({ logoUrl: 'data:text/html;base64,PHNjcmlwdD4=' })).toBe(400);
    expect(await bad({ logoUrl: `data:image/png;base64,${'A'.repeat(400_001)}` })).toBe(400);
    expect(await bad({})).toBe(400);
  });

  it('empty strings clear fields back to defaults', async () => {
    const cleared = await request(app)
      .patch('/staff/settings/branding')
      .set(auth(adminToken))
      .send({ logoUrl: '', receiptFooter: '', gstin: '' });
    expect(cleared.status).toBe(200);
    expect(cleared.body.branding).toEqual({ logoUrl: null, receiptFooter: null, gstin: null, fssai: null });
  });
});
