import { describe, expect, it } from 'vitest';
import { buildContext, estimateTokens } from '../src/ai/context';

const pages = [
  '<!-- page 1 -->\nOpening remarks about the purpose of the handbook.',
  '<!-- page 2 -->\nA discussion of testimony, trust and calibration.',
  '<!-- page 3 -->\nNotes on measurement and the limits of instruments.',
  '<!-- page 4 -->\nA short digression about typography.',
  '<!-- page 5 -->\nPhotosynthesis converts light energy into chemical energy inside chloroplasts.',
  '<!-- page 6 -->\nClosing remarks and acknowledgements.',
];
const markdown = pages.join('\n\n');

describe('AI context builder', () => {
  it('always includes the current page and its neighbours', () => {
    const context = buildContext(markdown, 3, 'What does the text say?');
    expect(context.pages).toContain(2);
    expect(context.pages).toContain(3);
    expect(context.pages).toContain(4);
    expect(context.text).toContain('measurement');
  });

  it('retrieves a distant page that matches the question', () => {
    const context = buildContext(markdown, 1, 'How does photosynthesis work?');
    expect(context.pages).toContain(5);
    expect(context.text.toLowerCase()).toContain('chloroplasts');
  });

  it('does not duplicate pages already included as context', () => {
    const context = buildContext(markdown, 5, 'photosynthesis chloroplasts', { pageWindow: 1 });
    expect(new Set(context.pages).size).toBe(context.pages.length);
  });

  it('respects a tiny context budget while keeping the current page', () => {
    const context = buildContext(markdown, 2, 'photosynthesis', { contextLimit: 60 });
    expect(context.text).toContain('testimony');
    expect(context.text.length).toBeLessThanOrEqual(60 * 4 + 200);
    expect(context.tokens).toBeGreaterThan(0);
  });

  it('handles an empty document', () => {
    const context = buildContext('', 4, 'anything');
    expect(context.pages).toEqual([4]);
    expect(context.text).toContain('CURRENT PAGE: 4');
  });

  it('estimates tokens from characters', () => {
    expect(estimateTokens('12345678')).toBe(2);
  });
});
