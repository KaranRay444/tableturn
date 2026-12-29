import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(__dirname, '..');
const pub = join(root, 'public');
const read = (p: string) => readFileSync(join(root, p), 'utf8');

describe('Batch C: final UI + navigation polish', () => {
  it('guest hash routing: refresh keeps view, back walks views, sheet is a history entry', () => {
    const guest = read('public/js/guest.js');
    expect(guest).toContain('viewFromHash');
    expect(guest).toContain("history.pushState({ ttView: view }");
    expect(guest).toContain("history.pushState({ ttSheet: itemId }");
    expect(guest).toContain("window.addEventListener('popstate'");
    expect(guest).toContain("btn.setAttribute('aria-current', 'page')");
    // nav disabled until first load, hidden on fatal (no dead taps)
    expect(read('public/guest.html')).toContain('data-nav="menu" aria-label="Menu" aria-current="page" disabled');
    expect(guest).toContain('showFatal');
    expect(guest).toContain('fatal-retry');
  });

  it('guest empty states have a next step (bag, orders, search)', () => {
    const guest = read('public/js/guest.js');
    expect(guest).toContain('id="bag-to-menu"');
    expect(guest).toContain('id="orders-to-menu"');
    expect(guest).toContain('id="clear-search"');
  });

  it('every dish photo falls back to the local illustration', () => {
    const guest = read('public/js/guest.js');
    expect(guest).toContain('function imgFallback');
    // category tile, sheet hero, pairing chip, bag thumb, pack animation
    expect(guest.match(/imgFallback\(/g)?.length).toBeGreaterThanOrEqual(6);
  });

  it('sheet/modal scroll lock + backdrop/Esc close on every surface', () => {
    expect(read('public/js/guest.js')).toContain("classList.add('tt-scroll-lock')");
    expect(read('public/js/staff.js')).toContain("classList.add('tt-scroll-lock')");
    expect(read('public/js/owner.js')).toContain("classList.add('tt-scroll-lock')");
    expect(read('public/js/staff.js')).toContain("e.key === 'Escape'");
    expect(read('public/js/owner.js')).toContain("e.key === 'Escape'");
    expect(read('public/js/receipt.js')).toContain("classList.contains('ttr-scroll')");
    expect(read('public/css/guest.css')).toContain('tt-scroll-lock');
    expect(read('public/css/app.css')).toContain('tt-scroll-lock');
    expect(read('public/css/owner.css')).toContain('tt-scroll-lock');
  });

  it('staff deep links for every tab + wrong-role friendly landing', () => {
    const app = read('src/app.ts');
    for (const v of ['kitchen', 'floor', 'summary', 'admin']) {
      expect(app).toContain(`/staff/${v}`);
    }
    const staff = read('public/js/staff.js');
    expect(staff).toContain('setStaffView');
    expect(staff).toContain('history.pushState({ ttStaffView: next }');
    expect(staff).toContain('aapke role ke liye nahi hai');
  });

  it('44px tap targets: language, heart, steppers, close, owner/staff buttons', () => {
    expect(read('public/js/i18n.js')).toContain('min-height:44px;min-width:44px');
    const guestCss = read('public/css/guest.css');
    expect(guestCss).toContain('width: 44px; height: 44px; min-height: 44px; margin: -6px');
    expect(guestCss).toContain('.g-stepper button {\n  width: 44px; height: 44px; min-height: 44px;');
    expect(read('public/css/owner.css')).toContain('.o-btn.small { min-height: 44px;');
    expect(read('public/css/owner.css')).toContain('.o-icon-btn { width: 44px; height: 44px;');
    expect(read('public/css/app.css')).toContain('.price-edit input { min-height: 44px; }');
    expect(read('public/css/receipt.css')).toContain('.ttr-seg button { min-height: 44px; }');
  });

  it('owner header wraps — logout can never be pushed off-screen', () => {
    const ownerCss = read('public/css/owner.css');
    expect(ownerCss).toContain('.o-top { flex-wrap: wrap;');
    expect(ownerCss).toContain('#o-logout { order: 4; }');
    expect(ownerCss).toContain('.o-owner-tag { display: none; }');
  });

  it('cream/black header consistency + focus states', () => {
    const appCss = read('public/css/app.css');
    expect(appCss).toContain('body { background: #FAF5EC; }');
    expect(appCss).toContain('.topbar { background: #141210;');
    expect(appCss).toContain('button:focus-visible');
    expect(read('public/css/guest.css')).toContain('.g-search:focus-within');
    expect(read('public/css/owner.css')).toContain('button:focus-visible');
  });

  it('toasts: capped, de-duplicated, tap to dismiss', () => {
    const common = read('public/js/common.js');
    expect(common).toContain('box.children.length >= 3');
    expect(common).toContain('const dupe');
    expect(common).toContain("el.addEventListener('click', () => el.remove())");
    expect(read('public/js/owner.js')).toContain('box.children.length >= 3');
  });

  it('no fake ratings anywhere', () => {
    expect(read('public/index.html')).not.toMatch(/★ 4\./);
    expect(read('public/js/common.js')).not.toContain('dishRating');
  });

  it('friendly 404 has a way home and to staff login', () => {
    const app = read('src/app.ts');
    expect(app).toContain('href="/"');
    expect(app).toContain('href="/staff"');
    expect(app).toContain('Ye page nahi mila');
  });

  it('poll refresh does not rebuild an unchanged menu grid', () => {
    const guest = read('public/js/guest.js');
    expect(guest).toContain('menuSignature');
    expect(guest).toContain('catSignature');
  });
});
