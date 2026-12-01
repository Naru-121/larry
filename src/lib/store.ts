import { create } from 'zustand';
import type { AppFile, Settings, SidebarTab } from '../types';

export interface Toast {
  id: number;
  message: string;
  kind: 'error' | 'info';
}

interface State {
  files: AppFile[];
  activeId: string | null;
  sidebarOpen: boolean;
  sidebarTab: SidebarTab;
  settings: Settings | null;
  toasts: Toast[];
  searchOpen: boolean;
  pageRequest: { page: number; nonce: number } | null;
  pendingPrompt: string | null;
  settingsOpen: boolean;
  paletteOpen: boolean;
  cheatOpen: boolean;
  gotoOpen: boolean;
  /** Read mode: every bit of chrome hidden, just the page. */
  readMode: boolean;
  /** Paths of closed tabs, most recent last (Ctrl+Shift+T). */
  closed: string[];
  /** Pages you jumped away from (Alt+Left goes back). */
  back: number[];
  forward: number[];

  addFile: (file: AppFile) => void;
  setActive: (id: string | null) => void;
  updateFile: (id: string, patch: Partial<AppFile>) => void;
  closeFile: (id: string) => void;
  setSidebarTab: (tab: SidebarTab) => void;
  toggleSidebar: () => void;
  setSettings: (settings: Settings) => void;
  notify: (message: string, kind?: 'error' | 'info') => void;
  dismissToast: (id: number) => void;
  set: (patch: Partial<Pick<State, 'searchOpen' | 'settingsOpen' | 'paletteOpen' | 'cheatOpen' | 'gotoOpen' | 'readMode'>>) => void;
  /** Go to a page; `jump` records where you were so Alt+Left can return. */
  requestPage: (page: number, jump?: boolean) => void;
  goBack: () => void;
  goForward: () => void;
  askAbout: (prompt: string) => void;
  clearPendingPrompt: () => void;
}

let toastId = 0;
const activeOf = (s: State) => s.files.find((f) => f.id === s.activeId);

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

  addFile: (file) => set((s) => {
    const existing = s.files.find((f) => f.path === file.path);
    if (existing) return { activeId: existing.id };
    return { files: [...s.files, file], activeId: file.id, back: [], forward: [] };
  }),
  setActive: (id) => set({ activeId: id, back: [], forward: [] }),
  updateFile: (id, patch) => set((s) => ({ files: s.files.map((f) => (f.id === id ? { ...f, ...patch } : f)) })),
  closeFile: (id) => set((s) => {
    const idx = s.files.findIndex((f) => f.id === id);
    if (idx < 0) return {};
    const files = s.files.filter((f) => f.id !== id);
    const activeId = s.activeId === id ? files[Math.min(idx, files.length - 1)]?.id ?? null : s.activeId;
    return { files, activeId, closed: [...s.closed.slice(-19), s.files[idx].path] };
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
      pageRequest: { page, nonce: (s.pageRequest?.nonce ?? 0) + 1 },
      ...(jump && cur !== page ? { back: [...s.back.slice(-49), cur], forward: [] } : {}),
    };
  }),
  goBack: () => {
    const s = get();
    const page = s.back[s.back.length - 1];
    if (page == null) return;
    const cur = activeOf(s)?.page ?? 1;
    set({ back: s.back.slice(0, -1), forward: [...s.forward, cur], pageRequest: { page, nonce: (s.pageRequest?.nonce ?? 0) + 1 } });
  },
  goForward: () => {
    const s = get();
    const page = s.forward[s.forward.length - 1];
    if (page == null) return;
    const cur = activeOf(s)?.page ?? 1;
    set({ forward: s.forward.slice(0, -1), back: [...s.back, cur], pageRequest: { page, nonce: (s.pageRequest?.nonce ?? 0) + 1 } });
  },
  askAbout: (prompt) => set({ pendingPrompt: prompt, sidebarTab: 'ask', sidebarOpen: true }),
  clearPendingPrompt: () => set({ pendingPrompt: null }),
}));

export const activeFile = () => activeOf(useStore.getState());
