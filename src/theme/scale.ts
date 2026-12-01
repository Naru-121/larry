/**
 * Interface size (UI scale). Separate from the PDF zoom: this scales the chrome (bars, panels, menus,
 * modals) through the --ui-scale custom property on the root element. The .ui-chrome class in index.css
 * applies it as CSS zoom. The PDF viewer is never inside a .ui-chrome element.
 */

export const UI_SCALE_MIN = 0.8;
export const UI_SCALE_MAX = 1.5;

/** The four presets shown in Settings → Reading, smallest first. */
export const UI_SCALES: { id: string; label: string; value: number }[] = [
  { id: 's', label: 'Small', value: 0.9 },
  { id: 'm', label: 'Medium', value: 1 },
  { id: 'l', label: 'Large', value: 1.15 },
  { id: 'xl', label: 'XL', value: 1.3 },
];

/** Clamps a stored scale to [0.8, 1.5]; NaN (or a non-number) becomes 1. */
export function normalizeScale(v: number): number {
  if (typeof v !== 'number' || Number.isNaN(v)) return 1;
  return Math.min(UI_SCALE_MAX, Math.max(UI_SCALE_MIN, v));
}

/** AI panel text size in px (Settings → Appearance). Separate from the interface size, which multiplies it. */
export const CHAT_FONT_MIN = 11;
export const CHAT_FONT_MAX = 22;
export const CHAT_FONT_DEFAULT = 14;

/** Rounds and clamps a stored chat text size to [11, 22]; anything invalid becomes 14. */
export function normalizeChatFont(v: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) return CHAT_FONT_DEFAULT;
  return Math.min(CHAT_FONT_MAX, Math.max(CHAT_FONT_MIN, Math.round(v)));
}

/** Sets --chat-font (px) on the root element, normalized. Returns the value that was applied. */
export function applyChatFont(root: HTMLElement, v: number): number {
  const px = normalizeChatFont(v);
  root.style.setProperty('--chat-font', `${px}px`);
  return px;
}

/** Sets --ui-scale on the root element, normalized. Returns the value that was applied. */
export function applyScale(root: HTMLElement, v: number): number {
  const s = normalizeScale(v);
  root.style.setProperty('--ui-scale', String(s));
  return s;
}
