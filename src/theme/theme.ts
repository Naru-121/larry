/**
 * Accent and theme handling. Pure functions, except applyTheme, which writes to the root element.
 * The colour tokens themselves live in src/index.css; this file only computes the values that depend
 * on the accent (its readable text colour and the colour that sits on top of it).
 */

export const DEFAULT_ACCENT = '#a874ff';

export type ThemeName = 'dark' | 'light';
export type ThemeSetting = ThemeName | 'system';

/** --surface-1 per theme, mirrored from index.css so contrast can be computed without reading CSS. */
export const SURFACE_1: Record<ThemeName, string> = { dark: '#1f1829', light: '#ffffff' };

const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;

/** Valid #rgb or #rrggbb becomes lowercase #rrggbb; anything else becomes DEFAULT_ACCENT. */
export function normalizeAccent(v: string): string {
  if (typeof v !== 'string') return DEFAULT_ACCENT;
  const t = v.trim();
  if (!HEX.test(t)) return DEFAULT_ACCENT;
  let h = t.slice(1).toLowerCase();
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  return `#${h}`;
}

function channels(hex: string): [number, number, number] {
  const n = normalizeAccent(hex);
  return [parseInt(n.slice(1, 3), 16), parseInt(n.slice(3, 5), 16), parseInt(n.slice(5, 7), 16)];
}

/** WCAG relative luminance of a colour in sRGB. */
function luminance(hex: string): number {
  const [r, g, b] = channels(hex).map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio between two colours, from 1 to 21. */
export function contrastRatio(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  const [hi, lo] = la > lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}

/** Mix a colour toward white or black by `amount` (0 = unchanged, 1 = pure target). */
function mixToward(hex: string, target: 0 | 255, amount: number): string {
  const out = channels(hex).map((c) => Math.round(c + (target - c) * amount));
  return `#${out.map((c) => c.toString(16).padStart(2, '0')).join('')}`;
}

/**
 * The accent as text on a surface. Dark surfaces mix the accent toward white, light surfaces toward black,
 * in 5% steps, until the text reaches WCAG AA (4.5:1). The accent itself is returned if it already passes.
 */
export function accentTextFor(accent: string, surface: string): string {
  const base = normalizeAccent(accent);
  const target: 0 | 255 = luminance(surface) < 0.179 ? 255 : 0;
  for (let step = 0; step <= 20; step++) {
    const candidate = mixToward(base, target, step * 0.05);
    if (contrastRatio(candidate, surface) >= 4.5) return candidate;
  }
  // 100% of the target always gives the highest contrast available; this is only reached for a surface
  // that neither black nor white can clear, which the two supported themes never are.
  return mixToward(base, target, 1);
}

const ON_ACCENT_DARK = '#ffffff';
const ON_ACCENT_LIGHT = '#12091f';

/** Whichever of white or the deep violet ink contrasts more with the accent. */
export function onAccentFor(accent: string): '#ffffff' | '#12091f' {
  return contrastRatio(accent, ON_ACCENT_DARK) >= contrastRatio(accent, ON_ACCENT_LIGHT) ? ON_ACCENT_DARK : ON_ACCENT_LIGHT;
}

// ---- the accent's press shade, exactly as index.css mixes it: color-mix(in oklab, accent N%, black) ----

const toLinear = (c: number) => { const s = c / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
const fromLinear = (v: number) => {
  const s = v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055;
  return Math.round(Math.min(1, Math.max(0, s)) * 255);
};

/** Mix a colour with black in oklab (black is 0,0,0 there, so this scales L, a and b), like CSS color-mix. */
export function darkenOklab(hex: string, keep: number): string {
  const [r, g, b] = channels(hex).map(toLinear);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b) * keep;
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b) * keep;
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b) * keep;
  const out = [
    4.0767416621 * l ** 3 - 3.3077115913 * m ** 3 + 0.2309699292 * s ** 3,
    -1.2684380046 * l ** 3 + 2.6097574011 * m ** 3 - 0.3413193965 * s ** 3,
    -0.0041960863 * l ** 3 - 0.7034186147 * m ** 3 + 1.7076147010 * s ** 3,
  ].map(fromLinear);
  return `#${out.map((c) => c.toString(16).padStart(2, '0')).join('')}`;
}

/** --accent-press: the accent 80% toward black. Title bars stripe it with a darker line (85% of it). */
export const pressShadeOf = (accent: string) => darkenOklab(accent, 0.8);

/** The two scanline stripes of a title bar drawn from `press`. */
export const titlebarStripes = (press: string) => [press, darkenOklab(press, 0.85)];

/**
 * A title bar's shade and text colour, with the text at 4.5:1 or better on BOTH scanline stripes.
 * Light accents (mint) keep the usual press shade with dark ink. Otherwise the text is white and the
 * shade darkens in 5% steps until white passes, so mid-tone accents (blue, amber) stay readable.
 */
export function titlebarFor(accent: string): { press: string; ink: '#ffffff' | '#12091f' } {
  const worst = (ink: string, press: string) => Math.min(...titlebarStripes(press).map((s) => contrastRatio(ink, s)));
  const press = pressShadeOf(accent);
  if (worst(ON_ACCENT_LIGHT, press) >= 4.5) return { press, ink: ON_ACCENT_LIGHT };
  for (let keep = 0.8; keep > 0.05; keep -= 0.05) {
    const p = darkenOklab(accent, keep);
    if (worst(ON_ACCENT_DARK, p) >= 4.5) return { press: p, ink: ON_ACCENT_DARK };
  }
  return { press: '#000000', ink: ON_ACCENT_DARK };
}

/** Resolve the stored setting; 'system' follows the OS light/dark preference. */
export function resolveTheme(setting: ThemeSetting, systemPrefersLight: boolean): ThemeName {
  if (setting === 'light' || setting === 'dark') return setting;
  return systemPrefersLight ? 'light' : 'dark';
}

/** Whether the OS asks for a light UI. False when matchMedia is unavailable (tests, old webviews). */
export function systemPrefersLight(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-color-scheme: light)').matches;
}

/**
 * Put the theme on the root: data-theme (resolved to dark or light) and the accent tokens as inline
 * custom properties, which override the defaults in index.css.
 */
export function applyTheme(root: HTMLElement, opts: { accent: string; theme: ThemeSetting }): void {
  const accent = normalizeAccent(opts.accent);
  const theme = resolveTheme(opts.theme, systemPrefersLight());
  root.dataset.theme = theme;
  root.style.setProperty('--accent', accent);
  root.style.setProperty('--accent-text', accentTextFor(accent, SURFACE_1[theme]));
  root.style.setProperty('--on-accent', onAccentFor(accent));
  root.style.setProperty('--accent-press', pressShadeOf(accent));
  const bar = titlebarFor(accent);
  root.style.setProperty('--titlebar-press', bar.press);
  root.style.setProperty('--on-accent-strong', bar.ink);
}
