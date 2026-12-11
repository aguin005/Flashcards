import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  contrastRatio,
  LIGHT_THRESHOLD,
  lensDisplacementMap,
  luminance,
  MEDIA_THRESHOLD,
  over,
  parseRgb,
  pickTone,
  springEasing,
  toneForSample,
  type BackdropSample,
  type RGB,
  type RGBA,
} from '../../src/lib/glass';

// The tone tokens live in index.css; read the real values.
const css = readFileSync(new URL('../../src/index.css', import.meta.url), 'utf8');
function token(name: string): RGBA {
  const m = css.match(new RegExp(`--glass-${name}:\\s*([^;]+);`));
  if (!m) throw new Error(`missing --glass-${name}`);
  const value = parseRgb(m[1]);
  if (!value) throw new Error(`unparsed --glass-${name}: ${m[1]}`);
  return value;
}
const rgb = (c: RGBA): RGB => [c[0], c[1], c[2]];
const gray = (lum: number): RGB => {
  // Inverse sRGB transfer for a neutral gray of the given luminance.
  const s = lum <= 0.0031308 ? lum * 12.92 : 1.055 * lum ** (1 / 2.4) - 0.055;
  const v = Math.round(s * 255);
  return [v, v, v];
};

/** Worst cases for each tone: the backdrops nearest the threshold that picks it, plus real app colors. */
const BACKDROPS = {
  light: [gray(LIGHT_THRESHOLD), gray(MEDIA_THRESHOLD), [255, 255, 255], [248, 250, 252], [226, 232, 240], [238, 241, 255]] as RGB[],
  dark: [gray(LIGHT_THRESHOLD - 0.005), [249, 115, 22], [74, 73, 240], [15, 23, 42], [2, 6, 23]] as RGB[],
  media: [gray(MEDIA_THRESHOLD - 0.005), [74, 73, 240], [61, 57, 212], [51, 48, 171]] as RGB[],
};

/** What a line of text sits on: backdrop, then dimming layer, then tint, then the sheen at full strength. */
function surface(backdrop: RGB, tint: RGBA, sheen: RGBA, dim?: RGBA): RGB {
  const dimmed = dim ? over(dim, backdrop) : backdrop;
  return over(sheen, over(tint, dimmed));
}

describe('glass tone contrast', () => {
  const tones = [
    { tone: 'light', prefix: 'light', tints: ['tint', 'tint-busy'], dim: undefined },
    { tone: 'dark', prefix: 'dark', tints: ['tint', 'tint-busy'], dim: undefined },
    { tone: 'media', prefix: 'clear', tints: ['tint'], dim: 'clear-dim' },
  ] as const;

  for (const { tone, prefix, tints, dim } of tones) {
    it(`${tone} glass keeps text at 4.5:1 over every backdrop that picks it`, () => {
      const sheen = token(`${prefix}-sheen`);
      for (const backdrop of BACKDROPS[tone]) {
        for (const tintName of tints) {
          const base = surface(backdrop, token(`${prefix}-${tintName}`), sheen, dim ? token(dim) : undefined);
          const withDroplet = over(token(`${prefix}-soft`), base);
          for (const text of ['fg', 'muted', 'active']) {
            const color = rgb(token(`${prefix}-${text}`));
            const ratio = contrastRatio(color, base);
            expect(ratio, `${text} on ${tintName} over rgb(${backdrop.join(',')})`).toBeGreaterThanOrEqual(4.5);
          }
          const active = contrastRatio(rgb(token(`${prefix}-active`)), withDroplet);
          expect(active, `active tab over rgb(${backdrop.join(',')})`).toBeGreaterThanOrEqual(4.5);
        }
      }
    });
  }

  it('tinted glass keeps its label at 4.5:1 over white and black pages', () => {
    for (const backdrop of [[255, 255, 255], [0, 0, 0], [248, 250, 252]] as RGB[]) {
      const base = surface(backdrop, token('brand-tint'), token('brand-sheen'));
      expect(contrastRatio(rgb(token('brand-fg')), base)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('solid surfaces for reduced transparency keep text at 7:1', () => {
    for (const prefix of ['light', 'dark', 'clear'] as const) {
      expect(contrastRatio(rgb(token(`${prefix}-fg`)), rgb(token(`${prefix}-solid`)))).toBeGreaterThanOrEqual(7);
    }
    expect(contrastRatio(rgb(token('brand-fg')), rgb(token('brand-solid')))).toBeGreaterThanOrEqual(4.5);
  });
});

describe('glass tone picking', () => {
  const color = (lum: number, text = false): BackdropSample => ({ kind: 'color', luminance: lum, text });
  const gradient = (lum: number): BackdropSample => ({ kind: 'gradient', luminance: lum, text: false });

  it('maps a single backdrop to light, dark or media', () => {
    expect(toneForSample(color(1))).toBe('light');
    expect(toneForSample(color(0.01))).toBe('dark');
    expect(toneForSample(gradient(0.1))).toBe('media');
    expect(toneForSample(gradient(0.8))).toBe('light');
    expect(toneForSample({ kind: 'image', luminance: 0.2, text: false })).toBe('media');
  });

  it('needs most of the surface over media for clear glass', () => {
    expect(pickTone([gradient(0.1), gradient(0.1), gradient(0.1), gradient(0.1), color(1)], 'light').tone).toBe('media');
    expect(pickTone([gradient(0.1), gradient(0.1), color(1), color(1), color(1)], 'light').tone).toBe('light');
  });

  it('flags text-heavy backdrops as busy and falls back when there is nothing to sample', () => {
    expect(pickTone([color(1, true), color(1, true), color(1), color(1), color(1)], 'light').busy).toBe(true);
    expect(pickTone([color(1, true), color(1), color(1), color(1), color(1)], 'light').busy).toBe(false);
    expect(pickTone([], 'dark')).toEqual({ tone: 'dark', busy: false });
  });

  it('keeps the previous tone on an even split', () => {
    expect(pickTone([color(1), color(0)], 'dark').tone).toBe('dark');
    expect(pickTone([color(1), color(0)], 'light').tone).toBe('light');
  });
});

describe('glass lens map', () => {
  const at = (map: Uint8ClampedArray, w: number, x: number, y: number) => [map[(y * w + x) * 4], map[(y * w + x) * 4 + 1]];

  it('is neutral in the middle and points inward along the rim', () => {
    const w = 200;
    const h = 60;
    const map = lensDisplacementMap(w, h, 30, 16);
    expect(at(map, w, 100, 30)).toEqual([128, 128]);
    const [, topY] = at(map, w, 100, 0);
    const [, bottomY] = at(map, w, 100, h - 1);
    expect(topY).toBeGreaterThan(200); // top edge samples from below
    expect(bottomY).toBeLessThan(56); // bottom edge samples from above
    const [leftX] = at(map, w, 2, 30);
    const [rightX] = at(map, w, w - 3, 30);
    expect(leftX).toBeGreaterThan(160);
    expect(rightX).toBeLessThan(96);
    // Every pixel is opaque so the filter reads the channels as written.
    for (let i = 3; i < map.length; i += 4) expect(map[i]).toBe(255);
  });
});

describe('spring easing', () => {
  it('starts at 0, overshoots a little, and settles at 1', () => {
    const values = springEasing(0.72).slice('linear('.length, -1).split(', ').map(Number);
    expect(values[0]).toBe(0);
    expect(values[values.length - 1]).toBe(1);
    const peak = Math.max(...values);
    expect(peak).toBeGreaterThan(1);
    expect(peak).toBeLessThan(1.08);
    expect(Math.max(...springEasing(0.5).slice(7, -1).split(', ').map(Number))).toBeGreaterThan(peak);
  });
});

describe('color helpers', () => {
  it('parses token colors and computes WCAG contrast', () => {
    expect(parseRgb('rgb(255 255 255 / 0.6)')).toEqual([255, 255, 255, 0.6]);
    expect(parseRgb('#0f172a')).toEqual([15, 23, 42, 1]);
    expect(parseRgb('rgba(0, 0, 0, 0)')).toEqual([0, 0, 0, 0]);
    expect(contrastRatio([0, 0, 0], [255, 255, 255])).toBeCloseTo(21, 5);
    expect(luminance(gray(0.35))).toBeCloseTo(0.35, 2);
  });
});
