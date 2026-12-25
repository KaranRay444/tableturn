import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const pub = join(__dirname, '..', 'public');

describe('mobile UI: zoom disabled + navigation guards', () => {
  for (const page of ['index.html', 'guest.html', 'staff.html']) {
    it(`${page} locks mobile zoom`, () => {
      const html = readFileSync(join(pub, page), 'utf8');
      expect(html).toContain('maximum-scale=1');
      expect(html).toContain('user-scalable=no');
      expect(html).toContain('viewport-fit=cover');
    });
  }

  it('css prevents input-focus zoom, horizontal scroll and small tap targets', () => {
    const css = readFileSync(join(pub, 'css', 'app.css'), 'utf8');
    expect(css).toContain('overflow-x:clip');
    expect(css).toContain('touch-action:manipulation');
    expect(css).toMatch(/input,select,textarea\{font-size:16px/);
    expect(css).toContain('min-height:44px');
    expect(css).toContain('env(safe-area-inset-bottom)');
  });
});
