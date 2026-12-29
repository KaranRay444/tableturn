import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(__dirname, '..');

describe('demo menu HD photos', () => {
  const seed = readFileSync(join(root, 'src', 'seed.ts'), 'utf8');
  const urls = [...seed.matchAll(/imageUrl: '(https:\/\/commons\.wikimedia\.org\/wiki\/Special:FilePath\/[^']+\?width=1280)'/g)].map((m) => m[1]);

  it('all 15 demo items use HD photos, not SVG illustrations', () => {
    expect(urls).toHaveLength(15);
    expect(seed).not.toMatch(/imageUrl: '\/img\/[a-z-]+\.svg'/);
  });

  it('every seeded photo is an HD (1280px) Wikimedia original', () => {
    // Binary photos cannot ride the UTF-8 GitHub snapshot push, so demo
    // photos are served as 1280px Wikimedia thumbs of the licensed
    // originals (each URL verified 200 image/jpeg before push).
    for (const url of urls) {
      expect(url).toContain('width=1280');
      expect(url).not.toContain('.svg');
    }
    expect(existsSync(join(root, 'public', 'img', 'menu', 'CREDITS.md'))).toBe(true);
  });

  it('credits file covers every photo with license + source', () => {
    const credits = readFileSync(join(root, 'public', 'img', 'menu', 'CREDITS.md'), 'utf8');
    for (const slug of ['masala-dosa','idli-sambar','paneer-butter-masala','dal-tadka','butter-naan','jeera-rice','veg-biryani','chicken-biryani','chicken-curry','hakka-noodles','cold-coffee','masala-chai','sweet-lassi','gulab-jamun']) {
      expect(credits).toContain(slug + '.jpg');
    }
    expect(credits).toMatch(/CC BY-SA|CC0|Public domain/);
  });

  it('staff photo upload preserves HD (1600px cap)', () => {
    const staff = readFileSync(join(root, 'public', 'js', 'staff.js'), 'utf8');
    expect(staff).toContain('let maxSide = 1600');
    expect(staff).not.toContain('640 / Math.max');
  });

  it('guest cards lazy-load with fixed aspect (no layout shift)', () => {
    const guest = readFileSync(join(root, 'public', 'js', 'guest.js'), 'utf8');
    const css = readFileSync(join(root, 'public', 'css', 'guest.css'), 'utf8');
    expect(guest).toContain('loading="lazy"');
    expect(css).toMatch(/\.dish-thumb \{[^}]*aspect-ratio/);
    expect(css).toContain('object-fit: cover');
  });
});
