import type { Command } from './types';

/** The fields of a keyboard event that the keymap needs. */
export interface KeyEventLike {
  key: string;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  metaKey: boolean;
  target?: unknown;
  preventDefault?: () => void;
}

type Mods = Pick<KeyEventLike, 'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey'>;

const MOD_ORDER = ['ctrl', 'alt', 'shift', 'meta'] as const;

const MODIFIER_KEYS = new Set([
  'Control',
  'Shift',
  'Alt',
  'Meta',
  'AltGraph',
  'OS',
  'Super',
  'Hyper',
  'CapsLock',
  'Fn',
  'FnLock',
  'Unidentified',
  'Dead',
]);

/** Browser key names that map to our lowercase names. */
const EVENT_NAMES: Record<string, string> = {
  ' ': 'space',
  Spacebar: 'space',
  ArrowLeft: 'arrowleft',
  ArrowRight: 'arrowright',
  ArrowUp: 'arrowup',
  ArrowDown: 'arrowdown',
  PageDown: 'pagedown',
  PageUp: 'pageup',
  Escape: 'escape',
  Esc: 'escape',
  Enter: 'enter',
  Tab: 'tab',
  Backspace: 'backspace',
  Delete: 'delete',
};

/** User-written key names (in bindings) that map to our lowercase names. */
const KEY_ALIASES: Record<string, string> = {
  left: 'arrowleft',
  right: 'arrowright',
  up: 'arrowup',
  down: 'arrowdown',
  esc: 'escape',
  del: 'delete',
  pgdn: 'pagedown',
  pgup: 'pageup',
  spacebar: 'space',
  return: 'enter',
};

/** User-written modifier names that map to ctrl/alt/shift/meta. */
const MOD_ALIASES: Record<string, string> = {
  ctrl: 'ctrl',
  control: 'ctrl',
  alt: 'alt',
  option: 'alt',
  opt: 'alt',
  shift: 'shift',
  meta: 'meta',
  cmd: 'meta',
  command: 'meta',
  win: 'meta',
  super: 'meta',
};

const DISPLAY_KEYS: Record<string, string> = {
  arrowleft: '←',
  arrowright: '→',
  arrowup: '↑',
  arrowdown: '↓',
  space: 'Space',
  pagedown: 'PgDn',
  pageup: 'PgUp',
  escape: 'Esc',
  enter: 'Enter',
  tab: 'Tab',
  home: 'Home',
  end: 'End',
  backspace: 'Backspace',
  delete: 'Delete',
};

const DISPLAY_MODS: Record<string, string> = {
  ctrl: 'Ctrl',
  alt: 'Alt',
  shift: 'Shift',
  meta: 'Meta',
};

function isSymbol(k: string): boolean {
  return k.length === 1 && !/[a-z0-9]/i.test(k);
}

function buildCombo(mods: Set<string>, key: string): string {
  const prefix = MOD_ORDER.filter((m) => mods.has(m))
    .map((m) => `${m}+`)
    .join('');
  return prefix + key;
}

/**
 * Turns a keyboard event into a combo string such as "ctrl+shift+t", "g", "?" or "arrowleft".
 * Returns "" for modifier-only presses.
 */
export function normalizeEvent(e: Mods & { key: string }): string {
  const k = e.key;
  if (!k || MODIFIER_KEYS.has(k)) return '';

  const mods = new Set<string>();
  if (e.ctrlKey) mods.add('ctrl');
  if (e.altKey) mods.add('alt');
  if (e.metaKey) mods.add('meta');

  let name: string;
  if (k !== ' ' && k.length === 1 && isSymbol(k)) {
    // Printable symbols ("?", "/", "+") already encode Shift; never add shift+.
    name = k;
  } else if (k.length === 1 && k !== ' ') {
    // Letters and digits: the case of "key" depends on Caps Lock, so use shiftKey.
    name = k.toLowerCase();
    if (e.shiftKey) mods.add('shift');
  } else {
    name = EVENT_NAMES[k] ?? k.toLowerCase();
    if (e.shiftKey) mods.add('shift');
  }
  return buildCombo(mods, name);
}

/** Parses one combo ("ctrl+k", "Alt+Left", "+") into modifiers and a key name. */
function parseCombo(raw: string): { mods: Set<string>; key: string } {
  let rest = raw;
  const mods = new Set<string>();
  for (;;) {
    const m = /^([a-z]+)\+(.+)$/i.exec(rest);
    if (!m) break;
    const mod = MOD_ALIASES[m[1].toLowerCase()];
    if (!mod) break;
    mods.add(mod);
    rest = m[2];
  }
  const lower = rest.toLowerCase();
  const key = KEY_ALIASES[lower] ?? lower;
  if (isSymbol(key)) mods.delete('shift'); // "shift+/" can never match a symbol event
  return { mods, key };
}

/** Normalises a user-written binding: "Ctrl+Shift+T" -> "ctrl+shift+t", "G G" -> "g g". */
export function normalizeCombo(s: string): string {
  return s
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => {
      const { mods, key } = parseCombo(part);
      return buildCombo(mods, key);
    })
    .join(' ');
}

function displayKey(k: string): string {
  if (DISPLAY_KEYS[k]) return DISPLAY_KEYS[k];
  if (/^f\d+$/.test(k)) return k.toUpperCase();
  if (k.length === 1) return k.toUpperCase();
  return k.charAt(0).toUpperCase() + k.slice(1);
}

function displayCombo(combo: string): string {
  const { mods, key } = parseCombo(combo);
  const parts = MOD_ORDER.filter((m) => mods.has(m)).map((m) => DISPLAY_MODS[m]);
  parts.push(displayKey(key));
  return parts.join('+');
}

/** Display form of bindings, e.g. ["ctrl+k"] -> "Ctrl+K", ["g g", "home"] -> "G G · Home". */
export function formatKeys(keys: string[]): string {
  return keys
    .filter((k) => k.trim() !== '')
    .map((binding) => binding.trim().split(/\s+/).map(displayCombo).join(' '))
    .join(' · ');
}

/**
 * Returns commands with keys replaced for the ids listed in an overrides JSON object
 * such as {"nextPage": ["ctrl+j"]}. An empty array unbinds the command. Unknown ids
 * and invalid JSON leave the commands unchanged.
 */
export function applyOverrides(commands: Command[], overridesJson: string): Command[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(overridesJson);
  } catch {
    return commands;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return commands;
  const map = parsed as Record<string, unknown>;

  return commands.map((cmd) => {
    if (!Object.prototype.hasOwnProperty.call(map, cmd.id)) return cmd;
    const value = map[cmd.id];
    if (!Array.isArray(value)) return cmd;
    const keys = value
      .filter((k): k is string => typeof k === 'string')
      .map(normalizeCombo)
      .filter((k) => k !== '');
    return { ...cmd, keys };
  });
}

function isEditableTarget(target: unknown): boolean {
  if (!target || typeof target !== 'object') return false;
  const t = target as { tagName?: unknown; isContentEditable?: unknown };
  if (t.isContentEditable === true) return true;
  return typeof t.tagName === 'string' && ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName.toUpperCase());
}

/** Bindings that still work while typing in a field: anything with ctrl/alt/meta, or Escape. */
function allowedInField(binding: string): boolean {
  return binding === 'escape' || /(ctrl|alt|meta)\+/.test(binding);
}

/**
 * Creates a keydown handler. It returns true (and calls preventDefault and run) when an
 * event matches a command, and false otherwise. Two-key sequences such as "g g" must
 * be pressed within `sequenceMs` (default 800).
 */
export function createKeyHandler(
  getCommands: () => Command[],
  opts: { sequenceMs?: number; now?: () => number } = {},
): (e: KeyEventLike) => boolean {
  const sequenceMs = opts.sequenceMs ?? 800;
  const now = opts.now ?? (() => Date.now());
  let pending: string | null = null;
  let pendingAt = 0;

  return (e) => {
    const combo = normalizeEvent(e);
    if (!combo) return false; // modifier-only press: leave any pending sequence alone

    const t = now();
    const prev = pending !== null && t - pendingAt <= sequenceMs ? pending : null;
    pending = null;

    const editable = isEditableTarget(e.target);
    const usable = (binding: string) => !editable || allowedInField(binding);
    const commands = getCommands().filter((c) => !c.when || c.when());
    const bindingsOf = (c: Command) => c.keys.map(normalizeCombo);

    if (prev !== null) {
      const seq = `${prev} ${combo}`;
      const hit = commands.find((c) => bindingsOf(c).some((b) => b === seq && usable(b)));
      if (hit) {
        e.preventDefault?.();
        hit.run();
        return true;
      }
    }

    const single = commands.find((c) => bindingsOf(c).some((b) => b === combo && usable(b)));
    if (single) {
      e.preventDefault?.();
      single.run();
      return true;
    }

    const startsSequence = commands.some((c) =>
      bindingsOf(c).some((b) => b.includes(' ') && b.split(' ')[0] === combo && usable(b)),
    );
    if (startsSequence) {
      pending = combo;
      pendingAt = t;
    }
    return false;
  };
}

/**
 * Case-insensitive subsequence match. Returns -1 when `query` is not a subsequence of
 * `text`. Otherwise returns a positive score; consecutive matches, word starts and an
 * exact prefix all raise it. An empty query returns 0.
 */
export function fuzzyScore(query: string, text: string): number {
  const q = query.toLowerCase();
  const t = text.toLowerCase();
  if (q.length === 0) return 0;

  let score = 0;
  let from = 0;
  let prevIdx = -2;
  for (let i = 0; i < q.length; i++) {
    const idx = t.indexOf(q[i], from);
    if (idx === -1) return -1;
    score += 1;
    if (idx === prevIdx + 1) score += 5; // consecutive
    if (idx === 0 || /[\s\-_./:]/.test(t[idx - 1])) score += 8; // word start
    prevIdx = idx;
    from = idx + 1;
  }
  if (t.startsWith(q)) score += 30; // exact prefix
  return score;
}
