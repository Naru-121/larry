import { create } from 'zustand';
import type { AppFile, Session, SessionTab, Settings, SidebarTab, ViewState } from '../types';

export interface Toast {
  id: number;
  message: string;
  kind: 'error' | 'info';
}

/** A jump to a page, aimed at one document: only the Viewer showing `fileId` acts on it. */
export interface PageRequest {
  fileId: string | null;
  page: number;
  nonce: number;
}

/** Options for addFile. `background` keeps the current tab active (used when restoring a session). */
export interface AddFileOptions {
  background?: boolean;
}

interface State {
  files: AppFile[];
  activeId: string | null;
  sidebarOpen: boolean;
  sidebarTab: SidebarTab;
  settings: Settings | null;
  toasts: Toast[];
  searchOpen: boolean;
  pageRequest: PageRequest | null;
  pendingPrompt: string | null;
  settingsOpen: boolean;
  paletteOpen: boolean;
  cheatOpen: boolean;
  gotoOpen: boolean;
  /** Read mode: every bit of chrome hidden, just the page. */
  readMode: boolean;
  /** Snapshots of closed tabs, most recent last (Ctrl+Shift+T). */
  closed: AppFile[];
  /** Pages you jumped away from (Alt+Left goes back). */
  back: number[];
  forward: number[];

  addFile: (file: AppFile, opts?: AddFileOptions) => void;
  setActive: (id: string | null) => void;
  updateFile: (id: string, patch: Partial<AppFile>) => void;
  closeFile: (id: string) => void;
  /** Close every tab except `id`, which becomes active. */
  closeOthers: (id: string) => void;
  /** Close the tabs to the right of `id`. */
  closeToRight: (id: string) => void;
  /** Take the most recently closed tab off the stack. */
  popClosed: () => AppFile | null;
  /** Move the tab at `from` so it ends up at index `to`. The active tab stays active. */
  moveFile: (from: number, to: number) => void;
  /** Put the tabs in the order of these paths; unknown tabs go last, keeping their order. */
  sortFiles: (paths: string[]) => void;
  setSidebarTab: (tab: SidebarTab) => void;
  toggleSidebar: () => void;
  setSettings: (settings: Settings) => void;
  notify: (message: string, kind?: 'error' | 'info') => void;
  dismissToast: (id: number) => void;
  set: (patch: Partial<Pick<State, 'searchOpen' | 'settingsOpen' | 'paletteOpen' | 'cheatOpen' | 'gotoOpen' | 'readMode'>>) => void;
  /** Go to a page in the active document; `jump` records where you were so Alt+Left can return. */
  requestPage: (page: number, jump?: boolean) => void;
  goBack: () => void;
  goForward: () => void;
  askAbout: (prompt: string) => void;
  clearPendingPrompt: () => void;
}

let toastId = 0;
const activeOf = (s: State) => s.files.find((f) => f.id === s.activeId);
const MAX_CLOSED = 20;

/** The part of a closed tab worth keeping: its settings and place, not its (large) text. */
const snapshot = (f: AppFile): AppFile => ({ ...f, markdown: null, pageMarkdown: {} });

/** Changing the active tab starts a fresh history: the back/forward pages belong to the document they were in. */
const tabSwitch = (s: State, activeId: string | null): Partial<State> =>
  (activeId === s.activeId ? {} : { back: [], forward: [], pageRequest: null });

/** The page request that applies to `fileId`, or null when it is for another document. */
export function pageRequestFor(s: { pageRequest: PageRequest | null }, fileId: string): PageRequest | null {
  const req = s.pageRequest;
  return req && req.fileId === fileId ? req : null;
}

export const useStore = create<State>()((set, get) => ({
  files: [],
  activeId: null,
  sidebarOpen: true,
  sidebarTab: 'contents',
  settings: null,
  toasts: [],
  searchOpen: false,
  pageRequest: null,
  pendingPrompt: null,
  settingsOpen: false,
  paletteOpen: false,
  cheatOpen: false,
  gotoOpen: false,
  readMode: false,
  closed: [],
  back: [],
  forward: [],

  addFile: (file, opts = {}) => set((s) => {
    const existing = s.files.find((f) => f.path === file.path);
    if (existing) return opts.background ? {} : { activeId: existing.id, pageRequest: null };
    if (opts.background) return { files: [...s.files, file] };
    return { files: [...s.files, file], activeId: file.id, back: [], forward: [], pageRequest: null };
  }),
  setActive: (id) => set({ activeId: id, back: [], forward: [], pageRequest: null }),
  updateFile: (id, patch) => set((s) => ({ files: s.files.map((f) => (f.id === id ? { ...f, ...patch } : f)) })),
  closeFile: (id) => set((s) => {
    const idx = s.files.findIndex((f) => f.id === id);
    if (idx < 0) return {};
    const files = s.files.filter((f) => f.id !== id);
    const activeId = s.activeId === id ? files[Math.min(idx, files.length - 1)]?.id ?? null : s.activeId;
    return { files, activeId, closed: [...s.closed, snapshot(s.files[idx])].slice(-MAX_CLOSED), ...tabSwitch(s, activeId) };
  }),
  closeOthers: (id) => set((s) => {
    if (!s.files.some((f) => f.id === id)) return {};
    const removed = s.files.filter((f) => f.id !== id);
    if (!removed.length) return {};
    return {
      files: s.files.filter((f) => f.id === id),
      activeId: id,
      closed: [...s.closed, ...removed.map(snapshot)].slice(-MAX_CLOSED),
      ...tabSwitch(s, id),
    };
  }),
  closeToRight: (id) => set((s) => {
    const idx = s.files.findIndex((f) => f.id === id);
    if (idx < 0 || idx === s.files.length - 1) return {};
    const files = s.files.slice(0, idx + 1);
    const removed = s.files.slice(idx + 1);
    const activeId = files.some((f) => f.id === s.activeId) ? s.activeId : id;
    return { files, activeId, closed: [...s.closed, ...removed.map(snapshot)].slice(-MAX_CLOSED), ...tabSwitch(s, activeId) };
  }),
  popClosed: () => {
    const s = get();
    const f = s.closed[s.closed.length - 1];
    if (!f) return null;
    set({ closed: s.closed.slice(0, -1) });
    return f;
  },
  moveFile: (from, to) => set((s) => {
    const n = s.files.length;
    if (from < 0 || from >= n) return {};
    const target = Math.max(0, Math.min(n - 1, to));
    if (target === from) return {};
    const files = [...s.files];
    const [moved] = files.splice(from, 1);
    files.splice(target, 0, moved);
    return { files };
  }),
  sortFiles: (paths) => set((s) => {
    const rank = (path: string) => {
      const i = paths.indexOf(path);
      return i < 0 ? paths.length : i;
    };
    const files = s.files
      .map((f, i) => ({ f, i }))
      .sort((a, b) => rank(a.f.path) - rank(b.f.path) || a.i - b.i)
      .map((x) => x.f);
    return { files };
  }),
  setSidebarTab: (tab) => set({ sidebarTab: tab, sidebarOpen: true }),
  toggleSidebar: () => set((s) => ({ sidebarOpen: !s.sidebarOpen })),
  setSettings: (settings) => set({ settings }),
  notify: (message, kind = 'error') => {
    const id = ++toastId;
    set((s) => ({ toasts: [...s.toasts.slice(-3), { id, message, kind }] }));
    setTimeout(() => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), kind === 'error' ? 6000 : 2600);
  },
  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
  set: (patch) => set(patch),
  requestPage: (page, jump = false) => set((s) => {
    const cur = activeOf(s)?.page ?? 1;
    return {
      pageRequest: { fileId: s.activeId, page, nonce: (s.pageRequest?.nonce ?? 0) + 1 },
      ...(jump && cur !== page ? { back: [...s.back.slice(-49), cur], forward: [] } : {}),
    };
  }),
  goBack: () => {
    const s = get();
    const page = s.back[s.back.length - 1];
    if (page == null) return;
    const cur = activeOf(s)?.page ?? 1;
    set({
      back: s.back.slice(0, -1),
      forward: [...s.forward, cur],
      pageRequest: { fileId: s.activeId, page, nonce: (s.pageRequest?.nonce ?? 0) + 1 },
    });
  },
  goForward: () => {
    const s = get();
    const page = s.forward[s.forward.length - 1];
    if (page == null) return;
    const cur = activeOf(s)?.page ?? 1;
    set({
      forward: s.forward.slice(0, -1),
      back: [...s.back, cur],
      pageRequest: { fileId: s.activeId, page, nonce: (s.pageRequest?.nonce ?? 0) + 1 },
    });
  },
  askAbout: (prompt) => set({ pendingPrompt: prompt, sidebarTab: 'ask', sidebarOpen: true }),
  clearPendingPrompt: () => set({ pendingPrompt: null }),
}));

export const activeFile = () => activeOf(useStore.getState());

// ---------- session (open tabs) as JSON; pure, so it can be tested ----------

const EMPTY_SESSION: Session = { tabs: [], active: 0 };
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * The session JSON for the open tabs: their order, the active tab, and each tab's place and settings.
 * `kept` are saved tabs that could not be reopened; they follow the open ones so they are not lost.
 */
export function serializeSession(files: AppFile[], activeId: string | null, kept: SessionTab[] = []): string {
  const tabs: SessionTab[] = files.map((f) => ({
    path: f.path,
    page: f.page,
    ...(f.view ? { view: { page: f.view.page, frac: f.view.frac, x: f.view.x } } : {}),
    zoom: f.zoom,
    fitWidth: f.fitWidth,
    darkMode: f.darkMode,
    rotation: f.rotation,
    viewMode: f.viewMode,
  }));
  const idx = files.findIndex((f) => f.id === activeId);
  const open = new Set(files.map((f) => f.path));
  tabs.push(...kept.filter((t) => !open.has(t.path)));
  const session: Session = { tabs, active: Math.max(0, idx) };
  return JSON.stringify(session);
}

function readView(v: unknown): ViewState | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const o = v as Record<string, unknown>;
  if (typeof o.page !== 'number' || !Number.isInteger(o.page) || o.page < 1) return undefined;
  if (typeof o.frac !== 'number' || !Number.isFinite(o.frac) || typeof o.x !== 'number' || !Number.isFinite(o.x)) return undefined;
  return { page: o.page, frac: clamp(o.frac, 0, 1), x: clamp(o.x, 0, 1) };
}

function readTab(t: unknown): SessionTab | null {
  if (!t || typeof t !== 'object') return null;
  const o = t as Record<string, unknown>;
  if (typeof o.path !== 'string' || !o.path.trim()) return null;
  const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
  const view = readView(o.view);
  const page = typeof o.page === 'number' && Number.isInteger(o.page) && o.page >= 1 ? o.page : undefined;
  const zoom = num(o.zoom, 1);
  const rotation = num(o.rotation, 0);
  return {
    path: o.path,
    ...(page ? { page } : {}),
    ...(view ? { view } : {}),
    zoom: zoom > 0 ? clamp(zoom, 0.4, 4) : 1,
    fitWidth: o.fitWidth === true,
    darkMode: Math.round(clamp(num(o.darkMode, 1), 0, 2)),
    rotation: [0, 90, 180, 270].includes(rotation) ? rotation : 0,
    viewMode: o.viewMode === 'double' ? 'double' : 'single',
  };
}

/** Reads the session JSON. Anything malformed gives an empty session; bad tabs are dropped. */
export function parseSession(raw: string | null | undefined): Session {
  if (typeof raw !== 'string') return EMPTY_SESSION;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return EMPTY_SESSION;
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return EMPTY_SESSION;
  const o = data as Record<string, unknown>;
  if (!Array.isArray(o.tabs)) return EMPTY_SESSION;
  const wanted = typeof o.active === 'number' ? o.active : -1;
  const tabs: SessionTab[] = [];
  let active = 0;
  o.tabs.forEach((t, i) => {
    const tab = readTab(t);
    if (!tab) return;
    if (i === wanted) active = tabs.length;
    tabs.push(tab);
  });
  return { tabs, active: clamp(active, 0, Math.max(0, tabs.length - 1)) };
}
