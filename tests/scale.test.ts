import { describe, expect, it } from 'vitest';
import { applyScale, normalizeScale, UI_SCALES, UI_SCALE_MAX, UI_SCALE_MIN } from '../src/theme/scale';
import { statusLabel } from '../src/components/StatusBar';

describe('normalizeScale', () => {
  it('keeps a value inside the range as it is', () => {
    expect(normalizeScale(1)).toBe(1);
    expect(normalizeScale(1.15)).toBe(1.15);
    expect(normalizeScale(0.8)).toBe(0.8);
    expect(normalizeScale(1.5)).toBe(1.5);
  });

  it('clamps below and above the range', () => {
    expect(normalizeScale(0.5)).toBe(UI_SCALE_MIN);
    expect(normalizeScale(-3)).toBe(UI_SCALE_MIN);
    expect(normalizeScale(2)).toBe(UI_SCALE_MAX);
    expect(normalizeScale(Number.POSITIVE_INFINITY)).toBe(UI_SCALE_MAX);
  });

  it('treats NaN as 1 (the default)', () => {
    expect(normalizeScale(Number.NaN)).toBe(1);
    expect(normalizeScale(Number('not a number'))).toBe(1);
  });
});

describe('UI_SCALES', () => {
  it('has the four presets, each inside [0.8, 1.5]', () => {
    expect(UI_SCALES.map((s) => s.label)).toEqual(['Small', 'Medium', 'Large', 'XL']);
    for (const s of UI_SCALES) {
      expect(s.value).toBeGreaterThanOrEqual(0.8);
      expect(s.value).toBeLessThanOrEqual(1.5);
    }
  });

  it('is strictly increasing', () => {
    const values = UI_SCALES.map((s) => s.value);
    for (let i = 1; i < values.length; i++) expect(values[i]).toBeGreaterThan(values[i - 1]);
  });
});

describe('applyScale', () => {
  it('writes the normalized value to --ui-scale on the root', () => {
    const props: Record<string, string> = {};
    const root = { style: { setProperty: (k: string, v: string) => { props[k] = v; } } } as unknown as HTMLElement;
    expect(applyScale(root, 9)).toBe(UI_SCALE_MAX);
    expect(props['--ui-scale']).toBe('1.5');
    applyScale(root, Number.NaN);
    expect(props['--ui-scale']).toBe('1');
  });
});

describe('statusLabel', () => {
  it('shows READY with no file open', () => {
    expect(statusLabel(undefined)).toBe('READY');
  });

  it('shows READING TEXT while the text is pending or not yet started', () => {
    expect(statusLabel({ markdown: null, textState: 'pending' })).toBe('READING TEXT');
    expect(statusLabel({ markdown: null })).toBe('READING TEXT');
  });

  it('shows READY once the text exists or is ready', () => {
    expect(statusLabel({ markdown: '# Chapter one\n\nSome words here.', textState: 'ready' })).toBe('READY');
    expect(statusLabel({ markdown: 'text', textState: undefined })).toBe('READY');
  });

  it('shows NO TEXT for a PDF with almost no text', () => {
    expect(statusLabel({ markdown: '', textState: 'empty' })).toBe('NO TEXT');
  });

  it('shows TEXT ERROR when the conversion failed', () => {
    expect(statusLabel({ markdown: null, textState: 'failed' })).toBe('TEXT ERROR');
  });
});

describe('AI panel text size', () => {
  it('keeps 11..22 px, rounds, and falls back to 14 for invalid values', async () => {
    const { normalizeChatFont } = await import('../src/theme/scale');
    expect(normalizeChatFont(18)).toBe(18);
    expect(normalizeChatFont(17.6)).toBe(18);
    expect(normalizeChatFont(5)).toBe(11);
    expect(normalizeChatFont(40)).toBe(22);
    expect(normalizeChatFont(0)).toBe(14);
    expect(normalizeChatFont(Number.NaN)).toBe(14);
  });

  it('writes --chat-font in px on the root', async () => {
    const { applyChatFont } = await import('../src/theme/scale');
    const props: Record<string, string> = {};
    const root = { style: { setProperty: (k: string, v: string) => { props[k] = v; } } } as unknown as HTMLElement;
    expect(applyChatFont(root, 19)).toBe(19);
    expect(props['--chat-font']).toBe('19px');
  });
});
