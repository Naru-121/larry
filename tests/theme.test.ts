import { afterEach, describe, expect, it, vi } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  accentTextFor, applyTheme, contrastRatio, darkenOklab, DEFAULT_ACCENT, normalizeAccent, onAccentFor,
  pressShadeOf, resolveTheme, SURFACE_1, titlebarFor, titlebarStripes,
} from '../src/theme/theme';

const ACCENTS = ['#a874ff', '#f5a623', '#ffff00', '#222222'];
const THEMES = ['dark', 'light'] as const;

describe('normalizeAccent', () => {
  it('lowercases a full hex colour', () => {
    expect(normalizeAccent('#A874FF')).toBe('#a874ff');
    expect(normalizeAccent('  #F5A623 ')).toBe('#f5a623');
  });

  it('expands #rgb to #rrggbb', () => {
    expect(normalizeAccent('#ABC')).toBe('#aabbcc');
  });

  it('falls back to the default for anything that is not a hex colour', () => {
    for (const bad of ['', 'red', '#12345', '#1234567', 'a874ff', 'rgb(1,2,3)', '#gggggg']) {
      expect(normalizeAccent(bad)).toBe(DEFAULT_ACCENT);
    }
    expect(DEFAULT_ACCENT).toBe('#a874ff');
  });
});

describe('contrastRatio', () => {
  it('gives the WCAG extremes', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrastRatio('#ffffff', '#000000')).toBeCloseTo(21, 5);
    expect(contrastRatio('#808080', '#808080')).toBeCloseTo(1, 5);
  });

  it('matches a known mid-grey value', () => {
    // #777777 against white is 4.48:1 (the classic "just fails AA" grey).
    expect(contrastRatio('#777777', '#ffffff')).toBeCloseTo(4.48, 1);
  });
});

describe('accentTextFor', () => {
  for (const accent of ACCENTS) {
    for (const theme of THEMES) {
      it(`reaches 4.5:1 for ${accent} on ${theme} surface-1`, () => {
        const surface = SURFACE_1[theme];
        const text = accentTextFor(accent, surface);
        expect(text).toMatch(/^#[0-9a-f]{6}$/);
        expect(contrastRatio(text, surface)).toBeGreaterThanOrEqual(4.5);
      });
    }
  }

  it('keeps an accent that already reads well on the dark surface', () => {
    expect(accentTextFor('#a874ff', SURFACE_1.dark)).toBe('#a874ff');
  });

  it('darkens the accent on the light surface', () => {
    const text = accentTextFor('#a874ff', SURFACE_1.light);
    expect(contrastRatio(text, '#ffffff')).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(text, '#ffffff')).toBeGreaterThan(contrastRatio('#a874ff', '#ffffff'));
  });
});

describe('onAccentFor', () => {
  it('picks whichever ink contrasts more', () => {
    expect(onAccentFor('#000000')).toBe('#ffffff');
    expect(onAccentFor('#ffffff')).toBe('#12091f');
    expect(onAccentFor('#a874ff')).toBe('#12091f');
    expect(onAccentFor('#222222')).toBe('#ffffff');
  });
});

describe('title bars (text on the press shade)', () => {
  // every swatch offered in Settings, plus extremes a hand-typed accent could be
  const SWATCHES = ['#a874ff', '#ff5fa2', '#5ee7c6', '#7aa2ff', '#f5a623', '#ffff00', '#ffffff', '#222222'];

  it('matches CSS color-mix(in oklab, x 80%, black) for known values', () => {
    expect(darkenOklab('#000000', 0.8)).toBe('#000000');
    expect(darkenOklab('#ffffff', 1)).toBe('#ffffff');
    // white at 80% in oklab is L=0.8 grey, which is about #bebebe in sRGB
    expect(parseInt(darkenOklab('#ffffff', 0.8).slice(1, 3), 16)).toBeGreaterThanOrEqual(0xbc);
    expect(parseInt(darkenOklab('#ffffff', 0.8).slice(1, 3), 16)).toBeLessThanOrEqual(0xc0);
  });

  it.each(SWATCHES)('title text on %s keeps at least 4.5:1 on both stripes', (accent) => {
    const { press, ink } = titlebarFor(accent);
    for (const stripe of titlebarStripes(press)) {
      expect(contrastRatio(ink, stripe)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('mint gets dark ink on the usual shade; violet keeps white; amber darkens for white', () => {
    expect(titlebarFor('#5ee7c6')).toEqual({ press: pressShadeOf('#5ee7c6'), ink: '#12091f' });
    expect(titlebarFor('#a874ff').ink).toBe('#ffffff');
    expect(titlebarFor('#f5a623').ink).toBe('#ffffff');
  });
});

describe('resolveTheme', () => {
  it('uses the OS preference only for system', () => {
    expect(resolveTheme('dark', true)).toBe('dark');
    expect(resolveTheme('light', false)).toBe('light');
    expect(resolveTheme('system', true)).toBe('light');
    expect(resolveTheme('system', false)).toBe('dark');
  });
});

describe('applyTheme', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  function fakeRoot() {
    const props: Record<string, string> = {};
    const root = {
      dataset: {} as Record<string, string>,
      style: { setProperty: (k: string, v: string) => { props[k] = v; } },
    };
    return { root: root as unknown as HTMLElement, props, dataset: root.dataset };
  }

  it('sets the theme, the accent and the derived tokens', () => {
    const { root, props, dataset } = fakeRoot();
    applyTheme(root, { accent: '#F5A623', theme: 'light' });
    expect(dataset.theme).toBe('light');
    expect(props['--accent']).toBe('#f5a623');
    expect(contrastRatio(props['--accent-text'], SURFACE_1.light)).toBeGreaterThanOrEqual(4.5);
    expect(props['--on-accent']).toBe(onAccentFor('#f5a623'));
    expect(props['--accent-press']).toBe(pressShadeOf('#f5a623'));
    expect(props['--titlebar-press']).toBe(titlebarFor('#f5a623').press);
    expect(props['--on-accent-strong']).toBe(titlebarFor('#f5a623').ink);
  });

  it('resolves system from matchMedia', () => {
    vi.stubGlobal('window', { matchMedia: () => ({ matches: true }) });
    const { root, dataset } = fakeRoot();
    applyTheme(root, { accent: DEFAULT_ACCENT, theme: 'system' });
    expect(dataset.theme).toBe('light');
  });

  it('falls back to dark when matchMedia is unavailable', () => {
    const { root, dataset } = fakeRoot();
    applyTheme(root, { accent: 'nonsense', theme: 'system' });
    expect(dataset.theme).toBe('dark');
  });
});

// ---- guards: colours belong in tokens, not in components or rules ----

const HEX_OR_RGBA = /#[0-9a-fA-F]{3,8}\b|rgba?\(/g;
const srcDir = fileURLToPath(new URL('../src/', import.meta.url));

describe('colour guard', () => {
  it('no component hardcodes a colour outside the SettingsModal swatches', () => {
    const dir = `${srcDir}components/`;
    const files = readdirSync(dir).filter((f) => f.endsWith('.tsx'));
    expect(files.length).toBeGreaterThan(10);
    const offenders: string[] = [];
    for (const file of files) {
      let text = readFileSync(dir + file, 'utf8');
      if (file === 'SettingsModal.tsx') {
        // the accent picker's highlight swatches are the one allowed set of literals
        text = text.replace(/'#(a874ff|ff5fa2|5ee7c6|7aa2ff|f5a623)'/gi, '');
      }
      const hits = text.match(HEX_OR_RGBA) ?? [];
      if (hits.length) offenders.push(`${file}: ${hits.join(', ')}`);
    }
    expect(offenders).toEqual([]);
  });

  it('components use theme tokens, not Tailwind palette colours (text-slate-400, bg-gray-900, ...)', () => {
    const dir = `${srcDir}components/`;
    const PALETTE = /\b(?:text|bg|border|ring|fill|stroke|from|to|via|outline|placeholder|divide|decoration)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}\b/g;
    const offenders: string[] = [];
    for (const file of readdirSync(dir).filter((f) => f.endsWith('.tsx'))) {
      const hits = readFileSync(dir + file, 'utf8').match(PALETTE) ?? [];
      if (hits.length) offenders.push(`${file}: ${hits.join(', ')}`);
    }
    expect(offenders).toEqual([]);
  });

  it('index.css uses colours only inside the token blocks, @theme and @keyframes', () => {
    const css = readFileSync(`${srcDir}index.css`, 'utf8');
    const outside = outsideTokenBlocks(css);
    expect(outside.match(HEX_OR_RGBA) ?? []).toEqual([]);
  });
});

/**
 * The CSS with comments removed and every top-level block that may hold colours cut out:
 * :root, [data-theme="light"], @theme and @keyframes. Everything else (rules, @import) is kept.
 */
function outsideTokenBlocks(css: string): string {
  const src = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const allowed = /^(:root|\[data-theme="light"\]|@theme\b[^{]*|@keyframes\b[^{]*)$/;
  let out = '';
  let header = '';
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (ch === '{') {
      let depth = 1;
      let j = i + 1;
      while (j < src.length && depth > 0) {
        if (src[j] === '{') depth++;
        else if (src[j] === '}') depth--;
        j++;
      }
      if (!allowed.test(header.trim())) out += `${header}${src.slice(i, j)}`;
      header = '';
      i = j;
      continue;
    }
    if (ch === ';') {
      out += `${header};`;
      header = '';
      i++;
      continue;
    }
    header += ch;
    i++;
  }
  return out + header;
}
