// Where the side panel lives (docked left, docked right, or floating) and how big it is.
// The pure helpers at the top are what the tests pin down; the store below persists them.
import { create } from 'zustand';
import { loadUi, setUiState } from './tauri';

export type Dock = 'left' | 'right' | 'float';
export interface FloatRect { x: number; y: number; w: number; h: number }
export interface PanelLayout { dock: Dock; width: number; float: FloatRect }

export const PANEL_KEY = 'layout.panel';
export const MIN_WIDTH = 260;
export const DEFAULT_WIDTH = 340;
const DOCKS: readonly Dock[] = ['left', 'right', 'float'];
const MIN_FLOAT_W = 280;
const MIN_FLOAT_H = 240;
/** How much of a floating panel must stay on screen (horizontally) and of its title bar (vertically). */
const MARGIN = 40;

/** clamp that never throws on an inverted range: the lower bound wins. */
const clamp = (v: number, lo: number, hi: number) => (hi < lo ? lo : Math.min(hi, Math.max(lo, v)));
const finiteOr = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);

/** Largest docked width for a window: half the window, and always 400 px left for the PDF. */
export function maxWidth(windowW: number): number {
  return Math.max(MIN_WIDTH, Math.min(windowW * 0.5, windowW - 400));
}

/** Docked width in [260, min(½ window, window − 400)]. Below ~660 px the panel stays at 260. */
export function clampWidth(w: number, windowW: number): number {
  return clamp(finiteOr(w, DEFAULT_WIDTH), MIN_WIDTH, maxWidth(windowW));
}

/**
 * Floating rect: w in [280, windowW − 40], h in [240, windowH − 40], and the whole rect
 * inside the window (in the panel's own zoomed px: pass the window size ÷ UI scale).
 */
export function clampFloat(rect: Partial<FloatRect>, windowW: number, windowH: number): FloatRect {
  const w = clamp(finiteOr(rect.w, 380), MIN_FLOAT_W, windowW - MARGIN);
  const h = clamp(finiteOr(rect.h, 560), MIN_FLOAT_H, windowH - MARGIN);
  // The whole panel stays inside the window (a floating panel hanging off an edge hides
  // its input box); on a window smaller than the minimum size, the top-left corner wins.
  const x = clamp(finiteOr(rect.x, windowW - 420), 0, Math.max(0, windowW - w));
  const y = clamp(finiteOr(rect.y, 90), 0, Math.max(0, windowH - h));
  return { x, y, w, h };
}

export function defaultLayout(windowW: number): PanelLayout {
  return { dock: 'right', width: DEFAULT_WIDTH, float: { x: windowW - 420, y: 90, w: 380, h: 560 } };
}

/** Turn whatever was stored (possibly hand-edited, partial or junk) into a valid layout. */
export function sanitizeLayout(raw: unknown, windowW: number, windowH: number): PanelLayout {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const dock = DOCKS.includes(r.dock as Dock) ? (r.dock as Dock) : 'right';
  const f = (r.float && typeof r.float === 'object' ? r.float : {}) as Partial<FloatRect>;
  return {
    dock,
    width: clampWidth(finiteOr(r.width, DEFAULT_WIDTH), windowW),
    float: clampFloat(f, windowW, windowH),
  };
}

/** The --ui-scale factor the app sets on the root element (1 when absent or invalid). */
export function uiScale(): number {
  if (typeof document === 'undefined') return 1;
  const v = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--ui-scale'));
  return Number.isFinite(v) && v > 0 ? v : 1;
}

/** Window size in layout units: layout px are screen px divided by the UI scale. */
export function layoutViewport(): { w: number; h: number } {
  if (typeof window === 'undefined') return { w: 1280, h: 800 };
  const s = uiScale();
  return { w: window.innerWidth / s, h: window.innerHeight / s };
}
const viewport = layoutViewport;

interface PanelLayoutState extends PanelLayout {
  loaded: boolean;
  setDock(dock: Dock): void;
  setWidth(w: number): void;
  setFloat(rect: Partial<FloatRect>): void;
  reclamp(): void;
  load(): Promise<void>;
}

export const usePanelLayout = create<PanelLayoutState>()((set, get) => ({
  ...defaultLayout(viewport().w),
  loaded: false,

  setDock(dock) {
    const { w, h } = viewport();
    const prev = get();
    if (dock === 'float' && prev.dock !== 'float') {
      // float near where the docked panel was
      const x = prev.dock === 'left' ? 16 : w - prev.width - 16;
      set({ dock, float: clampFloat({ x, y: 90, w: prev.width, h: prev.float.h }, w, h) });
    } else {
      set({ dock });
    }
  },

  setWidth(width) {
    const { w } = viewport();
    set({ width: clampWidth(width, w) });
  },

  setFloat(rect) {
    const { w, h } = viewport();
    set({ float: clampFloat({ ...get().float, ...rect }, w, h) });
  },

  reclamp() {
    const { w, h } = viewport();
    set({ width: clampWidth(get().width, w), float: clampFloat(get().float, w, h) });
  },

  load() {
    if (!loading) {
      loading = (async () => {
        const { w, h } = viewport();
        const next = sanitizeLayout(await loadUi(PANEL_KEY, defaultLayout(w)), w, h);
        set({ ...next, loaded: true });
        attachResize();
      })();
    }
    return loading;
  },
}));

// load once per page, however many PanelHosts mount
let loading: Promise<void> | null = null;
let resizeAttached = false;

function attachResize() {
  if (resizeAttached || typeof window === 'undefined') return;
  resizeAttached = true;
  window.addEventListener('resize', () => usePanelLayout.getState().reclamp());
}

// persist (debounced) once the stored value has been read, so defaults never overwrite it
let saveTimer: ReturnType<typeof setTimeout> | undefined;
usePanelLayout.subscribe((s, prev) => {
  if (!s.loaded) return;
  if (s.dock === prev.dock && s.width === prev.width && s.float === prev.float) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    const { dock, width, float } = usePanelLayout.getState();
    try {
      void setUiState(PANEL_KEY, JSON.stringify({ dock, width, float })).catch(() => {});
    } catch {
      /* no runtime (tests, previews): nothing to save to */
    }
  }, 400);
});
