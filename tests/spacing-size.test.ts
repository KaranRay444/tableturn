import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

describe('spacing + size system (Karan 29 Dec 2026)', () => {
  it('spacing.css tokens loaded last on every surface', () => {
    for (const page of ['public/index.html', 'public/guest.html', 'public/staff.html', 'public/owner.html']) {
      const html = read(page);
      expect(html).toContain('/css/spacing.css');
      expect(html.lastIndexOf('spacing.css')).toBeGreaterThan(html.lastIndexOf('settings.css') >= 0 ? html.lastIndexOf('settings.css') : 0);
    }
  });
  it('one size per job: primary 52, secondary 48, small 44, input 52', () => {
    const css = read('public/css/spacing.css');
    expect(css).toContain('--btn-h-primary: 52px');
    expect(css).toContain('--btn-h: 48px');
    expect(css).toContain('--btn-h-small: 44px');
    expect(css).toContain('--input-h: 52px');
    expect(css).toContain('--sp-gap: 12px');
    expect(css).toContain('--fs-caption: 12px');
  });
  it('buttons/chips/tabs have real gaps, brand never truncated', () => {
    const css = read('public/css/spacing.css');
    expect(css).toContain('.tabs, #tabs { gap: var(--sp-gap-sm);');
    expect(css).toContain('.g-header-actions { gap: var(--sp-gap-sm); }');
    expect(css).toContain('.g-pay-methods { gap: var(--sp-gap);');
    expect(css).toContain('white-space: nowrap; font-size: 19px;');
    expect(css).toContain('.topbar .brand .dot { color: #f06428 !important; }');
  });
});
