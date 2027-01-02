import {
  lensDisplacementMap,
  luminance,
  parseRgb,
  pickTone,
  springEasing,
  type BackdropSample,
  type GlassTone,
  type RGBA,
} from '../../lib/glass';

/**
 * One shared runtime drives every glass surface on the page:
 * - Lensing: Chromium can run an SVG displacement filter inside
 *   backdrop-filter, so each surface gets a map sized to its shape. Other
 *   browsers keep the blur and highlights.
 * - Adaptive tone: samples what sits behind adaptive surfaces and sets
 *   data-tone (light, dark, media) and data-busy (text-heavy).
 * - Light: moves the sheen and rim highlight with scroll, pointer and tilt.
 * - Touch: marks the pressed surface and where it was touched.
 */

export interface GlassOptions {
  /** Sample the backdrop and switch tone to match it. */
  adaptive?: boolean;
  /** Bend the backdrop near the rim (Chromium only). */
  lens?: boolean;
}

interface Entry {
  el: HTMLElement;
  adaptive: boolean;
  lens: boolean;
  filter?: SVGFilterElement;
  lensKey?: string;
  lensTimer?: number;
  light?: string;
}

const entries = new Map<HTMLElement, Entry>();
const light = { tiltX: 0, tiltY: 0, pointer: null as { x: number; y: number } | null };
let installed = false;
let lensSupported = false;
let reducedMotion = false;
let frame = 0;
let sampleTimer = 0;
let sampleAgain = false;
let lastSample = 0;
let filterCount = 0;
let defs: SVGDefsElement | null = null;
let resizeObserver: ResizeObserver | null = null;
const SVG_NS = 'http://www.w3.org/2000/svg';

// ---------- Setup ----------

function isChromium(): boolean {
  const uaData = (navigator as Navigator & { userAgentData?: { brands?: { brand: string }[] } }).userAgentData;
  // Only Chromium-family browsers implement userAgentData; match any of their brand names.
  return Boolean(uaData?.brands?.some((b) => /Chromium|Chrome|Edge|Opera|Brave/i.test(b.brand)));
}

function wantsSolid(): boolean {
  return (
    document.documentElement.dataset.glass === 'solid' ||
    window.matchMedia('(prefers-reduced-transparency: reduce)').matches ||
    window.matchMedia('(prefers-contrast: more)').matches
  );
}

export function installGlass(): void {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  const root = document.documentElement;
  lensSupported = isChromium();

  if (window.CSS?.supports?.('transition-timing-function', 'linear(0, 1)')) {
    root.style.setProperty('--ease-spring', springEasing(0.72));
    root.style.setProperty('--ease-spring-bouncy', springEasing(0.5));
  }

  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  reducedMotion = motion.matches;
  motion.addEventListener('change', () => {
    reducedMotion = motion.matches;
    requestFrame();
  });

  window.addEventListener('scroll', onScroll, { passive: true, capture: true }); // also a screen that scrolls by itself
  window.addEventListener('resize', onScroll, { passive: true });
  window.addEventListener('hashchange', () => scheduleSample(true));
  window.addEventListener('pointermove', onPointerMove, { passive: true });
  document.documentElement.addEventListener('pointerleave', () => {
    light.pointer = null;
    requestFrame();
  });
  window.addEventListener('deviceorientation', onTilt, { passive: true });
  document.addEventListener('pointerdown', onPointerDown, { passive: true });

  // Content loads and changes without scrolling; check the backdrop now and then.
  window.setInterval(() => {
    if (!document.hidden) scheduleSample(true);
  }, 1000);

  const refresh = () => {
    refreshLenses();
    scheduleSample(true);
    requestFrame();
  };
  new MutationObserver(refresh).observe(root, { attributes: true, attributeFilter: ['class', 'data-glass'] });
  for (const query of ['(prefers-reduced-transparency: reduce)', '(prefers-contrast: more)']) {
    window.matchMedia(query).addEventListener('change', refresh);
  }
}

export function registerGlass(el: HTMLElement, { adaptive = false, lens = true }: GlassOptions): () => void {
  installGlass();
  const entry: Entry = { el, adaptive, lens };
  entries.set(el, entry);
  if (lens && lensSupported) {
    resizeObserver ??= new ResizeObserver(onResize);
    resizeObserver.observe(el);
  }
  requestFrame();
  if (adaptive) scheduleSample(true);
  return () => {
    entries.delete(el);
    resizeObserver?.unobserve(el);
    window.clearTimeout(entry.lensTimer);
    entry.filter?.remove();
  };
}

// ---------- Events ----------

function requestFrame() {
  if (frame) return;
  frame = requestAnimationFrame(() => {
    frame = 0;
    updateLight();
  });
}

function onScroll() {
  requestFrame();
  scheduleSample(false);
}

function onPointerMove(e: PointerEvent) {
  if (e.pointerType !== 'mouse') return;
  light.pointer = { x: e.clientX, y: e.clientY };
  requestFrame();
}

function onTilt(e: DeviceOrientationEvent) {
  if (e.gamma == null || e.beta == null) return;
  light.tiltX = Math.max(-1, Math.min(1, e.gamma / 45));
  light.tiltY = Math.max(-1, Math.min(1, (e.beta - 45) / 45));
  requestFrame();
}

function onPointerDown(e: PointerEvent) {
  const glass = (e.target as Element | null)?.closest?.<HTMLElement>('.glass');
  if (!glass) return;
  const r = glass.getBoundingClientRect();
  glass.style.setProperty('--glass-tx', `${Math.round(e.clientX - r.left)}px`);
  glass.style.setProperty('--glass-ty', `${Math.round(e.clientY - r.top)}px`);
  glass.setAttribute('data-pressed', '');
  const release = () => {
    glass.removeAttribute('data-pressed');
    window.removeEventListener('pointerup', release);
    window.removeEventListener('pointercancel', release);
  };
  window.addEventListener('pointerup', release);
  window.addEventListener('pointercancel', release);
}

// ---------- Light ----------

function updateLight() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  // The light sits above the screen. Scrolling sweeps it gently side to side; tilting moves it.
  const phase = reducedMotion ? 0 : window.scrollY / 500;
  const tiltX = reducedMotion ? 0 : light.tiltX;
  const tiltY = reducedMotion ? 0 : light.tiltY;
  const baseX = w * (0.35 + 0.25 * Math.sin(phase) + 0.4 * tiltX);
  const baseY = -h * 0.3 + tiltY * h * 0.5;
  const pointer = reducedMotion ? null : light.pointer;

  for (const entry of entries.values()) {
    const r = entry.el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    let lx = baseX;
    let ly = baseY;
    if (pointer && pointer.x > r.left - 80 && pointer.x < r.right + 80 && pointer.y > r.top - 80 && pointer.y < r.bottom + 80) {
      lx = pointer.x;
      ly = pointer.y;
    }
    const px = clamp(((lx - r.left) / r.width) * 100, -40, 140);
    const py = clamp(((ly - r.top) / r.height) * 100, -60, 160);
    const dx = lx - (r.left + r.width / 2);
    const dy = ly - (r.top + r.height / 2);
    // The rim gradient runs away from the light, so the edge facing it is brightest.
    const angle = (Math.atan2(-dx, dy) * 180) / Math.PI;
    const key = `${px.toFixed(1)}|${py.toFixed(1)}|${angle.toFixed(0)}`;
    if (key === entry.light) continue;
    entry.light = key;
    entry.el.style.setProperty('--glass-lx', `${px.toFixed(1)}%`);
    entry.el.style.setProperty('--glass-ly', `${py.toFixed(1)}%`);
    entry.el.style.setProperty('--glass-angle', `${angle.toFixed(0)}deg`);
  }
}

function clamp(n: number, lo: number, hi: number) {
  return Math.min(hi, Math.max(lo, n));
}

// ---------- Adaptive tone ----------

function scheduleSample(now: boolean) {
  const wait = now ? 0 : Math.max(0, 120 - (performance.now() - lastSample));
  if (sampleTimer) {
    if (!now) {
      // Keep a trailing sample so the tone matches where scrolling stopped.
      sampleAgain = true;
      return;
    }
    window.clearTimeout(sampleTimer);
  }
  sampleTimer = window.setTimeout(() => {
    sampleTimer = 0;
    lastSample = performance.now();
    for (const entry of entries.values()) if (entry.adaptive) sampleEntry(entry);
    if (sampleAgain) {
      sampleAgain = false;
      scheduleSample(false);
    }
  }, wait);
}

let colorCtx: CanvasRenderingContext2D | null = null;
const colorCache = new Map<string, RGBA | null>();

/** Normalises any CSS color (oklch, color-mix results, ...) to RGBA through a 1px canvas. */
function toRgba(value: string): RGBA | null {
  if (!value || value === 'transparent') return [0, 0, 0, 0];
  const direct = parseRgb(value);
  if (direct) return direct;
  if (colorCache.has(value)) return colorCache.get(value)!;
  colorCtx ??= document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  let result: RGBA | null = null;
  if (colorCtx) {
    colorCtx.clearRect(0, 0, 1, 1);
    colorCtx.fillStyle = '#000';
    colorCtx.fillStyle = value;
    colorCtx.fillRect(0, 0, 1, 1);
    const d = colorCtx.getImageData(0, 0, 1, 1).data;
    result = [d[0], d[1], d[2], d[3] / 255];
  }
  colorCache.set(value, result);
  return result;
}

const COLOR_TOKEN = /(?:rgba?|hsla?|hwb|oklch|oklab|lab|lch|color)\([^()]*\)|#[0-9a-f]{3,8}\b/gi;

function gradientLuminance(image: string): number | null {
  const stops = (image.match(COLOR_TOKEN) ?? []).map(toRgba).filter((c): c is RGBA => c !== null && c[3] > 0.3);
  if (stops.length === 0) return null;
  return stops.reduce((sum, c) => sum + luminance([c[0], c[1], c[2]]), 0) / stops.length;
}

function hasDirectText(el: Element): boolean {
  for (const node of el.childNodes) {
    if (node.nodeType === Node.TEXT_NODE && (node.textContent ?? '').trim().length > 1) return true;
  }
  return false;
}

function sampleAt(x: number, y: number): BackdropSample | null {
  let text: boolean | null = null;
  for (const el of document.elementsFromPoint(x, y)) {
    // Skip glass and the transparent chrome that holds it.
    if (el.closest('.glass, [data-chrome]')) continue;
    if (text === null) text = hasDirectText(el);
    const style = getComputedStyle(el);
    const image = style.backgroundImage;
    if (image && image !== 'none') {
      if (image.includes('url(')) return { kind: 'image', luminance: 0.2, text };
      const lum = gradientLuminance(image);
      if (lum !== null) return { kind: 'gradient', luminance: lum, text };
    }
    const color = toRgba(style.backgroundColor);
    if (color && color[3] >= 0.5) return { kind: 'color', luminance: luminance([color[0], color[1], color[2]]), text };
  }
  return null;
}

function sampleEntry(entry: Entry) {
  const { el } = entry;
  const r = el.getBoundingClientRect();
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  if (r.width < 1 || r.bottom <= 0 || r.top >= vh) return;
  const rows = r.height > 160 ? [0.2, 0.5, 0.8] : [0.5];
  const samples: BackdropSample[] = [];
  for (const fy of rows) {
    for (const fx of [0.12, 0.31, 0.5, 0.69, 0.88]) {
      const x = clamp(r.left + r.width * fx, 1, vw - 1);
      const y = clamp(r.top + r.height * fy, 1, vh - 1);
      const s = sampleAt(x, y);
      if (s) samples.push(s);
    }
  }
  const theme: GlassTone = document.documentElement.classList.contains('dark') ? 'dark' : 'light';
  const previous = (el.dataset.tone as GlassTone | undefined) ?? theme;
  const { tone, busy } = pickTone(samples, previous);
  if (el.dataset.tone !== tone) el.dataset.tone = tone;
  if (busy !== el.hasAttribute('data-busy')) el.toggleAttribute('data-busy', busy);
}

// ---------- Lens ----------

function onResize(records: ResizeObserverEntry[]) {
  for (const record of records) {
    const entry = entries.get(record.target as HTMLElement);
    if (!entry) continue;
    // While a surface is changing size (a tab bar collapsing), drop the lens and
    // rebuild it once the size settles, so the map always matches the shape.
    const first = entry.lensKey === undefined;
    if (!first) entry.el.style.removeProperty('--glass-lens');
    window.clearTimeout(entry.lensTimer);
    entry.lensTimer = window.setTimeout(() => buildLens(entry), first ? 30 : 160);
  }
}

function refreshLenses() {
  for (const entry of entries.values()) {
    if (!entry.lens || !lensSupported) continue;
    if (wantsSolid()) entry.el.style.removeProperty('--glass-lens');
    else buildLens(entry);
  }
}

function ensureDefs(): SVGDefsElement {
  if (defs?.isConnected) return defs;
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  svg.setAttribute('width', '0');
  svg.setAttribute('height', '0');
  svg.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;pointer-events:none';
  defs = document.createElementNS(SVG_NS, 'defs');
  svg.appendChild(defs);
  document.body.appendChild(svg);
  return defs;
}

function buildLens(entry: Entry) {
  const { el } = entry;
  if (!entries.has(el) || !lensSupported || wantsSolid()) return;
  const w = Math.round(el.offsetWidth);
  const h = Math.round(el.offsetHeight);
  if (w < 16 || h < 16) return;
  const radius = Math.min(parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0, w / 2, h / 2);
  const bezel = Math.max(8, Math.min(22, radius * 0.75, h / 2, w / 2));
  const key = `${w}x${h}r${radius.toFixed(1)}`;
  if (key !== entry.lensKey || !entry.filter?.isConnected) {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const pixels = new ImageData(w, h);
    pixels.data.set(lensDisplacementMap(w, h, radius, bezel));
    ctx.putImageData(pixels, 0, 0);
    const href = canvas.toDataURL('image/png');

    const filter = entry.filter ?? document.createElementNS(SVG_NS, 'filter');
    if (!entry.filter) filter.id = `glass-lens-${++filterCount}`;
    for (const [k, v] of Object.entries({
      x: '0',
      y: '0',
      width: String(w),
      height: String(h),
      filterUnits: 'userSpaceOnUse',
      primitiveUnits: 'userSpaceOnUse',
      'color-interpolation-filters': 'sRGB',
    })) {
      filter.setAttribute(k, v);
    }
    // At most half the scale is the furthest a pixel moves, so the bend stays within the bezel.
    filter.innerHTML =
      `<feImage href="${href}" x="0" y="0" width="${w}" height="${h}" preserveAspectRatio="none" result="map"/>` +
      `<feDisplacementMap in="SourceGraphic" in2="map" scale="${Math.round(bezel * 1.2)}" xChannelSelector="R" yChannelSelector="G"/>`;
    if (!filter.isConnected) ensureDefs().appendChild(filter);
    entry.filter = filter;
    entry.lensKey = key;
  }
  el.style.setProperty('--glass-lens', `url(#${entry.filter!.id})`);
}
