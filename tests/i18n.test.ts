import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// i18n.js is a browser script with a CommonJS export for tests.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const i18n = require('../public/js/i18n.js');

const pub = join(__dirname, '..', 'public');

describe('i18n: English default, Hindi, Hinglish on every surface', () => {
  it('dictionary is complete: every key has en + hi + hinglish', () => {
    expect(i18n.DICT.length).toBeGreaterThan(400);
    const seen = new Set<string>();
    for (const row of i18n.DICT) {
      expect(row).toHaveLength(4);
      for (const cell of row) {
        expect(typeof cell).toBe('string');
        expect(cell.trim().length).toBeGreaterThan(0);
      }
      const key = row[0].replace(/\s+/g, ' ').trim();
      expect(seen.has(key)).toBe(false);
      seen.add(key);
    }
  });

  it('Hindi column is Devanagari except pure terms (GST/UTR/UPI…)', () => {
    const termOnly = /^(GST|CGST|SGST|UTR|UPI|UPI QR|UTR:|\+ UTR|GST \(Rs\)|UPI \(Rs\)|· OFF|· ON|· GST)$/;
    for (const row of i18n.DICT) {
      if (termOnly.test(row[0].trim())) continue;
      expect(row[2], row[0]).toMatch(/[\u0900-\u097F]/);
    }
  });

  it('default language is English and choice persists per device', () => {
    const src = readFileSync(join(pub, 'js', 'i18n.js'), 'utf8');
    expect(src).toContain("let lang = 'en'");
    expect(src).toContain('tableturn.lang');
    expect(src).toContain('localStorage.setItem(STORAGE_KEY, lang)');
    expect(i18n.LANGS).toEqual(['en', 'hi', 'hinglish']);
  });

  it('switcher is loaded on guest, staff, owner and landing pages', () => {
    for (const page of ['guest.html', 'staff.html', 'owner.html', 'index.html']) {
      const html = readFileSync(join(pub, page), 'utf8');
      expect(html, page).toContain('/js/i18n.js');
      expect(html, page).toContain('maximum-scale=1'); // zoom stays disabled
    }
    const src = readFileSync(join(pub, 'js', 'i18n.js'), 'utf8');
    expect(src).toContain('tt-lang-switch');
    expect(src).toContain('MutationObserver');
  });

  it('key flows translate in all three languages', () => {
    const cases: Array<[string, string, string]> = [
      // [source, english contains, hindi contains]
      ['Bill maango / Pay karo 💸', 'Pay', 'बिल'],
      ['Payment method chuno', 'payment method', 'भुगतान'],
      ['Customer ne mana kiya', 'customer', 'ग्राहक'],
      ['Staff confirm kar raha hai…', 'confirming', 'पुष्टि'],
      ['Your bag', 'Your bag', 'बैग'],
      ['Generate bill', 'Generate bill', 'बिल'],
      ['Owner login', 'Owner login', 'मालिक'],
      ['Print receipt', 'Print receipt', 'रसीद'],
      ['Served', 'Served', 'परोस'],
      ['Cancelled', 'Cancelled', 'कैंसिल'],
    ];
    for (const [source, en, hi] of cases) {
      expect(i18n.translate(source, 'en').toLowerCase()).toContain(en.toLowerCase());
      expect(i18n.translate(source, 'hi')).toContain(hi);
      expect(i18n.translate(source, 'hinglish').length).toBeGreaterThan(0);
    }
  });

  it('dynamic strings (table, amount) translate via patterns', () => {
    const s = 'Table T3 ne bill manga — ₹270.90 collect karo 💸';
    expect(i18n.translate(s, 'en')).toContain('asked for the bill');
    expect(i18n.translate(s, 'en')).toContain('₹270.90');
    expect(i18n.translate(s, 'hi')).toContain('बिल मांगा');
    expect(i18n.translate('Table T3', 'hi')).toBe('टेबल T3');
    expect(i18n.translate('New order — Table T3', 'hinglish')).toContain('Naya order');
  });

  it('menu data and amounts are never mangled', () => {
    expect(i18n.translate('₹270.90', 'hi')).toBe('₹270.90');
    expect(i18n.translate('512345678901', 'hi')).toBe('512345678901');
    const src = readFileSync(join(pub, 'js', 'i18n.js'), 'utf8');
    expect(src).toContain('.g-card-name');
    expect(src).toContain('#restaurant-name');
  });
});
