import { describe, expect, it, vi } from 'vitest';
import type { Command } from '../src/keys/types';
import {
  applyOverrides,
  createKeyHandler,
  formatKeys,
  fuzzyScore,
  normalizeCombo,
  normalizeEvent,
} from '../src/keys/keymap';

const ev = (key: string, mods: Partial<Record<'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey', boolean>> = {}) => ({
  key,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  metaKey: false,
  ...mods,
});

const cmd = (id: string, keys: string[], run = vi.fn(), extra: Partial<Command> = {}): Command => ({
  id,
  label: id,
  group: 'Test',
  keys,
  run,
  ...extra,
});

describe('normalizeEvent', () => {
  it('lowercases letters and digits', () => {
    expect(normalizeEvent(ev('k'))).toBe('k');
    expect(normalizeEvent(ev('1'))).toBe('1');
  });

  it('adds shift+ for a shifted letter', () => {
    expect(normalizeEvent(ev('G', { shiftKey: true }))).toBe('shift+g');
  });

  it('treats Caps Lock uppercase without shift as a plain letter', () => {
    expect(normalizeEvent(ev('G'))).toBe('g');
  });

  it('does not add shift+ to a printable symbol', () => {
    expect(normalizeEvent(ev('?', { shiftKey: true }))).toBe('?');
    expect(normalizeEvent(ev('?'))).toBe('?');
  });

  it('maps space, arrows and named keys', () => {
    expect(normalizeEvent(ev(' '))).toBe('space');
    expect(normalizeEvent(ev('ArrowLeft'))).toBe('arrowleft');
    expect(normalizeEvent(ev('ArrowDown', { altKey: true }))).toBe('alt+arrowdown');
    expect(normalizeEvent(ev('PageDown'))).toBe('pagedown');
    expect(normalizeEvent(ev('Escape'))).toBe('escape');
    expect(normalizeEvent(ev('F3'))).toBe('f3');
  });

  it('orders modifiers ctrl, alt, shift, meta', () => {
    expect(normalizeEvent(ev('T', { shiftKey: true, ctrlKey: true }))).toBe('ctrl+shift+t');
    expect(normalizeEvent(ev('k', { metaKey: true, altKey: true, ctrlKey: true }))).toBe('ctrl+alt+meta+k');
  });

  it('returns empty string for modifier-only presses', () => {
    expect(normalizeEvent(ev('Control', { ctrlKey: true }))).toBe('');
    expect(normalizeEvent(ev('Shift', { shiftKey: true }))).toBe('');
    expect(normalizeEvent(ev('Alt', { altKey: true }))).toBe('');
    expect(normalizeEvent(ev('Meta', { metaKey: true }))).toBe('');
  });
});

describe('normalizeCombo', () => {
  it('normalises case and modifier order', () => {
    expect(normalizeCombo('Ctrl+Shift+T')).toBe('ctrl+shift+t');
    expect(normalizeCombo('Shift+Ctrl+T')).toBe('ctrl+shift+t');
  });

  it('accepts aliases', () => {
    expect(normalizeCombo('Alt+Left')).toBe('alt+arrowleft');
    expect(normalizeCombo('right')).toBe('arrowright');
    expect(normalizeCombo('up')).toBe('arrowup');
    expect(normalizeCombo('down')).toBe('arrowdown');
    expect(normalizeCombo('Esc')).toBe('escape');
    expect(normalizeCombo('Del')).toBe('delete');
    expect(normalizeCombo('PgDn')).toBe('pagedown');
    expect(normalizeCombo('pgup')).toBe('pageup');
    expect(normalizeCombo('Control+K')).toBe('ctrl+k');
  });

  it('keeps sequences space-separated', () => {
    expect(normalizeCombo('G G')).toBe('g g');
    expect(normalizeCombo('  g   g  ')).toBe('g g');
  });

  it('normalises Space', () => {
    expect(normalizeCombo('Space')).toBe('space');
  });

  it('handles the plus key', () => {
    expect(normalizeCombo('+')).toBe('+');
    expect(normalizeCombo('Ctrl++')).toBe('ctrl++');
  });
});

describe('formatKeys', () => {
  it('formats a combo', () => {
    expect(formatKeys(['ctrl+k'])).toBe('Ctrl+K');
    expect(formatKeys(['ctrl+shift+t'])).toBe('Ctrl+Shift+T');
  });

  it('joins several bindings with a middle dot and formats sequences', () => {
    expect(formatKeys(['g g', 'home'])).toBe('G G · Home');
  });

  it('uses arrow glyphs and short names', () => {
    expect(formatKeys(['arrowleft'])).toBe('←');
    expect(formatKeys(['arrowright'])).toBe('→');
    expect(formatKeys(['arrowup'])).toBe('↑');
    expect(formatKeys(['arrowdown'])).toBe('↓');
    expect(formatKeys(['space'])).toBe('Space');
    expect(formatKeys(['pagedown'])).toBe('PgDn');
    expect(formatKeys(['pageup'])).toBe('PgUp');
    expect(formatKeys(['escape'])).toBe('Esc');
  });

  it('formats symbols and function keys', () => {
    expect(formatKeys(['?'])).toBe('?');
    expect(formatKeys(['f11'])).toBe('F11');
  });
});

describe('applyOverrides', () => {
  const base = [cmd('next', ['arrowright']), cmd('prev', ['arrowleft']), cmd('find', ['ctrl+f'])];

  it('replaces keys for listed ids, normalising them', () => {
    const out = applyOverrides(base, JSON.stringify({ next: ['Ctrl+J', 'pagedown'] }));
    expect(out.find((c) => c.id === 'next')?.keys).toEqual(['ctrl+j', 'pagedown']);
    expect(out.find((c) => c.id === 'prev')?.keys).toEqual(['arrowleft']);
  });

  it('unbinds a command with an empty array', () => {
    const out = applyOverrides(base, '{"find": []}');
    expect(out.find((c) => c.id === 'find')?.keys).toEqual([]);
  });

  it('ignores unknown ids', () => {
    const out = applyOverrides(base, '{"nope": ["x"]}');
    expect(out.map((c) => c.keys)).toEqual(base.map((c) => c.keys));
  });

  it('returns the commands unchanged for invalid JSON', () => {
    expect(applyOverrides(base, '{not json')).toBe(base);
  });
});

describe('createKeyHandler', () => {
  const editable = { tagName: 'INPUT' };

  it('runs a single-key command and prevents default', () => {
    const run = vi.fn();
    const preventDefault = vi.fn();
    const handle = createKeyHandler(() => [cmd('help', ['?'], run)]);
    expect(handle({ ...ev('?', { shiftKey: true }), preventDefault })).toBe(true);
    expect(run).toHaveBeenCalledOnce();
    expect(preventDefault).toHaveBeenCalledOnce();
  });

  it('returns false and does nothing for unbound keys', () => {
    const run = vi.fn();
    const handle = createKeyHandler(() => [cmd('a', ['x'], run)]);
    expect(handle(ev('y'))).toBe(false);
    expect(run).not.toHaveBeenCalled();
  });

  it('runs a ctrl combo even when the target is an input', () => {
    const run = vi.fn();
    const handle = createKeyHandler(() => [cmd('palette', ['ctrl+k'], run)]);
    expect(handle({ ...ev('k', { ctrlKey: true }), target: editable })).toBe(true);
    expect(run).toHaveBeenCalledOnce();
  });

  it('ignores a plain key when the target is an input', () => {
    const run = vi.fn();
    const handle = createKeyHandler(() => [cmd('next', ['j'], run)]);
    expect(handle({ ...ev('j'), target: editable })).toBe(false);
    expect(run).not.toHaveBeenCalled();
  });

  it('ignores a plain key in a contenteditable target', () => {
    const run = vi.fn();
    const handle = createKeyHandler(() => [cmd('next', ['j'], run)]);
    expect(handle({ ...ev('j'), target: { isContentEditable: true } })).toBe(false);
    expect(run).not.toHaveBeenCalled();
  });

  it('runs a g g sequence within 800 ms and not after it', () => {
    const run = vi.fn();
    let t = 1000;
    const handle = createKeyHandler(() => [cmd('top', ['g g'], run)], { now: () => t });

    expect(handle(ev('g'))).toBe(false);
    t += 300;
    expect(handle(ev('g'))).toBe(true);
    expect(run).toHaveBeenCalledTimes(1);

    run.mockClear();
    expect(handle(ev('g'))).toBe(false);
    t += 900;
    expect(handle(ev('g'))).toBe(false);
    expect(run).not.toHaveBeenCalled();
  });

  it('does not run a sequence when the second key arrives late', () => {
    const run = vi.fn();
    let t = 0;
    const handle = createKeyHandler(() => [cmd('top', ['g g'], run)], { now: () => t, sequenceMs: 800 });
    handle(ev('g'));
    t = 801;
    expect(handle(ev('g'))).toBe(false);
    expect(run).not.toHaveBeenCalled();
  });

  it('skips commands whose when() is false', () => {
    const run = vi.fn();
    const handle = createKeyHandler(() => [cmd('zoom', ['z'], run, { when: () => false })]);
    expect(handle(ev('z'))).toBe(false);
    expect(run).not.toHaveBeenCalled();
  });

  it('calls preventDefault on match only', () => {
    const preventDefault = vi.fn();
    const handle = createKeyHandler(() => [cmd('a', ['a'])]);
    handle({ ...ev('b'), preventDefault });
    expect(preventDefault).not.toHaveBeenCalled();
    handle({ ...ev('a'), preventDefault });
    expect(preventDefault).toHaveBeenCalledOnce();
  });
});

describe('fuzzyScore', () => {
  it('returns -1 when the query is not a subsequence', () => {
    expect(fuzzyScore('xyz', 'next page')).toBe(-1);
    expect(fuzzyScore('pgz', 'page')).toBe(-1);
  });

  it('returns 0 for an empty query', () => {
    expect(fuzzyScore('', 'anything')).toBe(0);
  });

  it('is case-insensitive', () => {
    expect(fuzzyScore('NEXT', 'next page')).toBeGreaterThan(0);
  });

  it('ranks an exact prefix above a middle match', () => {
    expect(fuzzyScore('zoom', 'zoom in')).toBeGreaterThan(fuzzyScore('zoom', 'fit zoom in'));
  });
});
