import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const pub = join(__dirname, '..', 'public');

describe('mobile UI: zoom disabled + navigation guards', () => {
  for (const page of ['index.html', 'guest.html', 'staff.html', 'owner.html']) {
    it(`${page} locks mobile zoom`, () => {
      const html = readFileSync(join(pub, page), 'utf8');
      expect(html).toContain('maximum-scale=1');
      expect(html).toContain('user-scalable=no');
      expect(html).toContain('viewport-fit=cover');
    });
  }

  it('reel redesign: greeting header, category tiles, 2-col cards, pill nav, receipt', () => {
    const index = readFileSync(join(pub, 'index.html'), 'utf8');
    const guest = readFileSync(join(pub, 'guest.html'), 'utf8');
    const guestJs = readFileSync(join(pub, 'js', 'guest.js'), 'utf8');
    const guestCss = readFileSync(join(pub, 'css', 'guest.css'), 'utf8');
    const commonJs = readFileSync(join(pub, 'js', 'common.js'), 'utf8');
    expect(index).toContain('/img/hero-thali.svg');
    expect(index).toContain('preview-grid');
    expect(index).toContain('feature-grid');
    // Reel 1 customer UI (29 Dec 2026): cream, greeting, tiles, pill nav.
    expect(guestCss).toContain('#FAF5EC');
    expect(guest).toContain('g-header');
    expect(guest).toContain('Good food');
    expect(guestJs).toContain('imageUrl');
    expect(guest).toContain('receipt.css');
    expect(guest).toContain('receipt.js');
    expect(commonJs).toContain('dishImg');
    // no hotlinked imagery anywhere in pages
    for (const html of [index, guest]) {
      expect(html).not.toMatch(/<img[^>]+src="https?:\/\//);
    }
  });

  it('css prevents input-focus zoom, horizontal scroll and small tap targets', () => {
    const css = readFileSync(join(pub, 'css', 'app.css'), 'utf8');
    expect(css).toContain('overflow-x:clip');
    expect(css).toContain('touch-action:manipulation');
    expect(css).toMatch(/input,select,textarea\{font-size:16px/);
    expect(css).toContain('min-height:44px');
    expect(css).toContain('env(safe-area-inset-bottom)');
  });
});
