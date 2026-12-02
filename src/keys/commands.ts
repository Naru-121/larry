// Every action in Larry, with its default keys. The palette (Ctrl+K), the cheat
// sheet (?) and the global key handler all read this list; Settings -> Keys can
// override any binding by id.
import type { Command } from './types';
import { useStore } from '../lib/store';
import { viewer } from '../viewer/controller';
import { toggleFullscreen } from '../lib/tauri';
import { isLinux } from '../types';

export interface AppActions {
  openFile: () => void;
  reopenClosed: () => void;
  exportMarkdown: () => void;
  revealActive: () => void;
}

const st = () => useStore.getState();
const active = () => st().files.find((f) => f.id === st().activeId);
const hasDoc = () => !!active();
const patch = (p: Parameters<ReturnType<typeof useStore.getState>['updateFile']>[1]) => {
  const f = active();
  if (f) st().updateFile(f.id, p);
};
const zoomBy = (factor: number) => {
  const f = active();
  if (f) st().updateFile(f.id, { zoom: Math.min(4, Math.max(0.4, Math.round(f.zoom * factor * 100) / 100)), fitWidth: false });
};
const page = (delta: number) => {
  const f = active();
  const step = f?.viewMode === 'double' ? 2 : 1;
  viewer.gotoPage(viewer.currentPage() + delta * step);
};
const cycleTab = (d: number) => {
  const { files, activeId } = st();
  if (files.length < 2) return;
  const i = files.findIndex((f) => f.id === activeId);
  st().setActive(files[(i + d + files.length) % files.length].id);
};
/** Moves the active tab one place left (d = -1) or right (d = 1). */
const moveTab = (d: number) => {
  const { files, activeId } = st();
  const i = files.findIndex((f) => f.id === activeId);
  if (i < 0 || i + d < 0 || i + d >= files.length) return;
  st().moveFile(i, i + d);
};
const tabN = (n: number) => () => {
  const f = st().files[n - 1];
  if (f) st().setActive(f.id);
};

export function buildCommands(a: AppActions): Command[] {
  const doc = hasDoc;
  return [
    // ---- Larry ----
    { id: 'palette', label: 'Command palette', group: 'Larry', keys: ['ctrl+k'], run: () => st().set({ paletteOpen: true }) },
    { id: 'help', label: 'Keyboard cheat sheet', group: 'Larry', keys: ['?'], run: () => st().set({ cheatOpen: true }) },
    { id: 'settings', label: 'Settings', group: 'Larry', keys: ['ctrl+,'], run: () => st().set({ settingsOpen: true }) },
    { id: 'export.md', label: 'Export as Markdown', group: 'Larry', keys: ['ctrl+e'], run: a.exportMarkdown, when: doc },

    // ---- Navigate ----
    { id: 'page.next', label: 'Next page', group: 'Navigate', keys: ['j', 'arrowright'], run: () => page(1), when: doc },
    { id: 'page.prev', label: 'Previous page', group: 'Navigate', keys: ['k', 'arrowleft'], run: () => page(-1), when: doc },
    { id: 'scroll.down', label: 'Scroll down', group: 'Navigate', keys: ['arrowdown'], run: () => viewer.scrollBy(viewer.screen() * 0.1), when: doc },
    { id: 'scroll.up', label: 'Scroll up', group: 'Navigate', keys: ['arrowup'], run: () => viewer.scrollBy(-viewer.screen() * 0.1), when: doc },
    { id: 'screen.down', label: 'Next screen', group: 'Navigate', keys: ['space', 'pagedown'], run: () => viewer.scrollBy(viewer.screen() * 0.9), when: doc },
    { id: 'screen.up', label: 'Previous screen', group: 'Navigate', keys: ['shift+space', 'pageup'], run: () => viewer.scrollBy(-viewer.screen() * 0.9), when: doc },
    { id: 'page.first', label: 'First page', group: 'Navigate', keys: ['g g', 'home'], run: () => st().requestPage(1, true), when: doc },
    { id: 'page.last', label: 'Last page', group: 'Navigate', keys: ['shift+g', 'end'], run: () => st().requestPage(viewer.numPages(), true), when: doc },
    { id: 'page.goto', label: 'Go to page…', group: 'Navigate', keys: ['ctrl+g', ':'], run: () => st().set({ gotoOpen: true }), when: doc },
    { id: 'jump.back', label: 'Back (where you jumped from)', group: 'Navigate', keys: ['alt+arrowleft'], run: () => st().goBack(), when: doc },
    { id: 'jump.forward', label: 'Forward', group: 'Navigate', keys: ['alt+arrowright'], run: () => st().goForward(), when: doc },

    // ---- Find ----
    { id: 'find', label: 'Find in document', group: 'Find', keys: ['/', 'ctrl+f'], run: () => st().set({ searchOpen: true }), when: doc },
    { id: 'find.close', label: 'Close find', group: 'Find', keys: ['escape'], run: () => st().set({ searchOpen: false }), when: () => st().searchOpen && !st().readMode },
    { id: 'find.next', label: 'Next match', group: 'Find', keys: ['n', 'f3'], run: () => viewer.searchNext(), when: () => doc() && st().searchOpen },
    { id: 'find.prev', label: 'Previous match', group: 'Find', keys: ['shift+n', 'shift+f3'], run: () => viewer.searchPrev(), when: () => doc() && st().searchOpen },

    // ---- View ----
    { id: 'mode.cycle', label: 'Light → Dark → Sepia', group: 'View', keys: ['d'], run: () => { const f = active(); if (f) patch({ darkMode: (f.darkMode + 1) % 3 }); }, when: doc },
    { id: 'read.mode', label: 'Read mode (hide everything)', group: 'View', keys: ['f'], run: () => st().set({ readMode: !st().readMode }), when: doc },
    { id: 'read.exit', label: 'Leave read mode', group: 'View', keys: ['escape'], run: () => st().set({ readMode: false }), when: () => st().readMode },
    { id: 'zoom.in', label: 'Zoom in', group: 'View', keys: ['ctrl+=', '+'], run: () => zoomBy(1.15), when: doc },
    { id: 'zoom.out', label: 'Zoom out', group: 'View', keys: ['ctrl+-', '-'], run: () => zoomBy(1 / 1.15), when: doc },
    { id: 'zoom.fit', label: 'Fit width', group: 'View', keys: ['ctrl+0', 'w'], run: () => patch({ fitWidth: true }), when: doc },
    { id: 'view.double', label: 'Two-page view', group: 'View', keys: ['2'], run: () => { const f = active(); if (f) patch({ viewMode: f.viewMode === 'double' ? 'single' : 'double' }); }, when: doc },
    { id: 'rotate', label: 'Rotate 90°', group: 'View', keys: ['r'], run: () => { const f = active(); if (f) patch({ rotation: (f.rotation + 90) % 360 }); }, when: doc },
    { id: 'sidebar', label: 'Side panel', group: 'View', keys: ['ctrl+b'], run: () => st().toggleSidebar() },
    { id: 'contents', label: 'Contents', group: 'View', keys: ['t'], run: () => st().setSidebarTab('contents'), when: doc },
    { id: 'fullscreen', label: 'Full screen', group: 'View', keys: ['f11'], run: () => { void toggleFullscreen().catch(() => {}); } },

    // ---- Tabs ----
    { id: 'file.open', label: 'Open PDF…', group: 'Tabs', keys: ['ctrl+o'], run: a.openFile },
    { id: 'tab.close', label: 'Close tab', group: 'Tabs', keys: ['ctrl+w'], run: () => { const id = st().activeId; if (id) st().closeFile(id); }, when: doc },
    { id: 'tab.reopen', label: 'Reopen closed tab', group: 'Tabs', keys: ['ctrl+shift+t'], run: a.reopenClosed, when: () => st().closed.length > 0 },
    { id: 'tab.next', label: 'Next tab', group: 'Tabs', keys: ['ctrl+tab'], run: () => cycleTab(1) },
    { id: 'tab.prev', label: 'Previous tab', group: 'Tabs', keys: ['ctrl+shift+tab'], run: () => cycleTab(-1) },
    // Display only: Ctrl+1…9 are bound by tab.1 … tab.9 below, so this entry has no keys of its own.
    { id: 'tab.n', label: 'Go to tab 1–9 (Ctrl+1…9)', group: 'Tabs', keys: [], display: 'Ctrl+1…9', run: tabN(1) },
    ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => ({ id: `tab.${n}`, label: `Tab ${n}`, group: 'Tabs', keys: [`ctrl+${n}`], run: tabN(n), hidden: true, when: () => st().files.length >= n })),
    { id: 'tab.moveLeft', label: 'Move tab left', group: 'Tabs', keys: ['ctrl+shift+pageup'], run: () => moveTab(-1), when: doc },
    { id: 'tab.moveRight', label: 'Move tab right', group: 'Tabs', keys: ['ctrl+shift+pagedown'], run: () => moveTab(1), when: doc },
    { id: 'tab.reveal', label: isLinux() ? 'Show file in Files' : 'Show file in Explorer', group: 'Tabs', keys: ['ctrl+shift+e'], run: a.revealActive, when: doc },

    // ---- AI ----
    { id: 'ask', label: 'Ask Larry (AI)', group: 'AI', keys: ['a'], run: () => st().setSidebarTab('ask'), when: doc },
    { id: 'ask.page', label: 'Summarise this page', group: 'AI', keys: ['shift+s'], run: () => st().askAbout('Summarise the key points of the current page in 3-5 bullets.'), when: doc },
    { id: 'ask.selection', label: 'Explain the selected text', group: 'AI', keys: ['shift+a'], run: () => { const t = window.getSelection()?.toString().trim(); if (t) st().askAbout(`Explain this passage:\n\n"${t}"`); }, when: doc },
  ];
}
