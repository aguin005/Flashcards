/**
 * Pure helpers behind the liquid glass material: spring easing, the lens
 * displacement map, color math and the rules that pick a glass tone from what
 * sits behind a surface. The DOM side lives in components/glass/runtime.ts.
 */

export type RGB = [number, number, number];
export type RGBA = [number, number, number, number];

/** Regular glass over light or dark content, clear glass (with a dimming layer) over rich media. */
export type GlassTone = 'light' | 'dark' | 'media';

// ---------- Spring easing ----------

/**
 * Samples a damped spring that starts at 0 and settles at 1 within the
 * animation's duration, as a CSS linear() easing. A damping ratio below 1
 * overshoots a little, which reads as elastic and physical.
 */
export function springEasing(dampingRatio: number, points = 40): string {
  const zeta = Math.min(Math.max(dampingRatio, 0.05), 0.999);
  // Pick the natural frequency so the spring is within 0.1% of rest at t = 1.
  const decay = Math.log(1000); // zeta * omega
  const omega = decay / zeta;
  const damped = omega * Math.sqrt(1 - zeta * zeta);
  const values: string[] = [];
  for (let i = 0; i <= points; i++) {
    const t = i / points;
    const envelope = Math.exp(-decay * t);
    const x = i === points ? 1 : 1 - envelope * (Math.cos(damped * t) + (decay / damped) * Math.sin(damped * t));
    values.push(String(Math.round(x * 1000) / 1000));
  }
  return `linear(${values.join(', ')})`;
}

// ---------- Lens ----------

/**
 * Builds the displacement map for a rounded rectangle of glass. Inside a band
 * along the rim (the bezel) each pixel points inward, along the rim's normal,
 * so feDisplacementMap samples the backdrop from further in and content near
 * the edge looks bent and magnified. The interior stays neutral (128, 128).
 * Red carries the x offset and green the y offset; output is RGBA bytes.
 */
export function lensDisplacementMap(width: number, height: number, radius: number, bezel: number): Uint8ClampedArray {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  const r = Math.max(0, Math.min(radius, w / 2, h / 2));
  const band = Math.max(1, bezel);
  const data = new Uint8ClampedArray(w * h * 4);
  const hw = w / 2;
  const hh = h / 2;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const px = x + 0.5 - hw;
      const py = y + 0.5 - hh;
      const qx = Math.abs(px) - (hw - r);
      const qy = Math.abs(py) - (hh - r);
      const outside = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
      const depth = r - outside - Math.min(Math.max(qx, qy), 0); // distance in from the rim
      let dx = 0;
      let dy = 0;
      if (depth >= 0 && depth < band) {
        const t = 1 - depth / band;
        const strength = t * t; // steepest at the rim, easing to nothing at the bezel's inner edge
        let nx = 0;
        let ny = 0;
        if (qx > 0 && qy > 0) {
          const len = Math.hypot(qx, qy) || 1;
          nx = qx / len;
          ny = qy / len;
        } else if (qx > qy) nx = 1;
        else ny = 1;
        dx = -nx * Math.sign(px || 1) * strength;
        dy = -ny * Math.sign(py || 1) * strength;
      }
      const i = (y * w + x) * 4;
      data[i] = Math.round(128 + dx * 127);
      data[i + 1] = Math.round(128 + dy * 127);
      data[i + 2] = 128;
      data[i + 3] = 255;
    }
  }
  return data;
}

// ---------- Color ----------

function channel(c: number): number {
  const s = c / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

/** WCAG relative luminance of an sRGB color (0 to 1). */
export function luminance([r, g, b]: RGB): number {
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/** WCAG contrast ratio between two opaque colors. */
export function contrastRatio(a: RGB, b: RGB): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** Paints a translucent color over an opaque one. */
export function over([r, g, b, a]: RGBA, [br, bg, bb]: RGB): RGB {
  return [r * a + br * (1 - a), g * a + bg * (1 - a), b * a + bb * (1 - a)];
}

/** Parses the rgb()/rgba() forms used for the glass tokens and canvas output. */
export function parseRgb(value: string): RGBA | null {
  const hex = value.trim().match(/^#([0-9a-f]{6})$/i);
  if (hex) {
    const n = parseInt(hex[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 1];
  }
  const m = value.trim().match(/^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)\s*(?:[/,]\s*([\d.]+%?))?\s*\)$/i);
  if (!m) return null;
  let alpha = m[4] === undefined ? 1 : parseFloat(m[4]);
  if (m[4]?.endsWith('%')) alpha /= 100;
  return [parseFloat(m[1]), parseFloat(m[2]), parseFloat(m[3]), alpha];
}

// ---------- Tone ----------

/** What a sample point found behind the glass. */
export interface BackdropSample {
  kind: 'color' | 'gradient' | 'image';
  /** Relative luminance; for gradients, the mean of the stops. */
  luminance: number;
  /** True when text sits right under the sample point. */
  text: boolean;
}

/** Solid colors at or above this luminance get light glass, below it dark glass. */
export const LIGHT_THRESHOLD = 0.35;
/** Gradients and images darker than this count as rich media and get clear glass. */
export const MEDIA_THRESHOLD = 0.3;

export function toneForSample(sample: BackdropSample): GlassTone {
  if (sample.kind === 'image') return 'media';
  if (sample.kind === 'gradient') return sample.luminance < MEDIA_THRESHOLD ? 'media' : 'light';
  return sample.luminance >= LIGHT_THRESHOLD ? 'light' : 'dark';
}

/**
 * Combines the samples across a surface. Clear glass needs most of the surface
 * over media; a surface that straddles media and a light page takes regular
 * light glass, which stays legible over both.
 */
export function pickTone(samples: BackdropSample[], fallback: GlassTone): { tone: GlassTone; busy: boolean } {
  if (samples.length === 0) return { tone: fallback, busy: false };
  const counts: Record<GlassTone, number> = { light: 0, dark: 0, media: 0 };
  let text = 0;
  for (const s of samples) {
    counts[toneForSample(s)]++;
    if (s.text) text++;
  }
  const busy = text / samples.length >= 0.4;
  if (counts.media / samples.length >= 0.6) return { tone: 'media', busy };
  if (counts.media > 0 && counts.light > 0) return { tone: 'light', busy };
  if (counts.light === counts.dark + counts.media && counts.light > 0) return { tone: fallback, busy };
  return { tone: counts.light > counts.dark + counts.media ? 'light' : 'dark', busy };
}
