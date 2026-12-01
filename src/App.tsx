import { useCallback, useEffect, useMemo, useRef } from 'react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { parseSession, serializeSession, useStore } from './lib/store';
import {
  addRecentFile, getRecentPage, getSettings, getUiState, initialFile, onDragDrop, onOpenFile,
  openFile, pickPdf, revealInExplorer, saveTextFileAs, setRecentPage, setUiState,
} from './lib/tauri';
import type { AppFile, OpenFileResult, SessionTab } from './types';
import { Viewer } from './components/Viewer';
import { TopBar } from './components/TopBar';
import { PanelHost } from './components/PanelHost';
import { FileTabs } from './components/FileTabs';
import { StartScreen } from './components/StartScreen';
import { SettingsModal } from './components/SettingsModal';
import { Toasts } from './components/Toasts';
import { StatusBar } from './components/StatusBar';
import { GotoPage } from './components/GotoPage';
import { CommandPalette } from './components/CommandPalette';
import { CheatSheet } from './components/CheatSheet';
import { buildCommands } from './keys/commands';
import { applyOverrides, createKeyHandler } from './keys/keymap';
import { applyTheme } from './theme/theme';
import { applyChatFont, applyScale } from './theme/scale';
import { usePanelLayout } from './lib/panelLayout';

/** What a tab keeps and gets back when it is opened again (a session restore or a reopened tab). */
type Saved = Partial<Pick<AppFile, 'page' | 'view' | 'zoom' | 'fitWidth' | 'darkMode' | 'rotation' | 'viewMode'>>;

const SESSION_KEY = 'session.tabs';
/** Quiet period before the open tabs are written to ui-state. */
const SESSION_DEBOUNCE_MS = 600;

/** Opens a file and builds its tab. Saved state wins over the recent-file memory. Throws if the file cannot be read. */
async function buildFile(path: string, saved?: Saved): Promise<AppFile> {
  const r: OpenFileResult = await openFile(path);
  const file: AppFile = {
    id: crypto.randomUUID(), path, name: r.name, hash: r.hash, size: r.size, page: 1, totalPages: 0,
    zoom: 1, fitWidth: true, darkMode: useStore.getState().settings?.default_dark_mode ?? 1, rotation: 0,
    viewMode: 'single', markdown: null, pageMarkdown: {}, pageLabels: null,
  };
  if (saved) {
    if (saved.view) { file.view = saved.view; file.page = saved.view.page; }
    else if (saved.page && saved.page > 0) file.page = saved.page;
    if (saved.zoom !== undefined) file.zoom = saved.zoom;
    if (saved.fitWidth !== undefined) file.fitWidth = saved.fitWidth;
    if (saved.darkMode !== undefined) file.darkMode = saved.darkMode;
    if (saved.rotation !== undefined) file.rotation = saved.rotation;
    if (saved.viewMode !== undefined) file.viewMode = saved.viewMode;
  } else {
    try {
      const restored = await getRecentPage(r.hash);
      if (restored) {
        const [page, zoom, dark] = restored;
        if (page > 0) file.page = page;
        if (zoom > 0) { file.zoom = zoom; file.fitWidth = false; }
        if (dark >= 0) file.darkMode = dark;
      }
    } catch { /* first open */ }
  }
  return file;
}

function App() {
  const files = useStore((s) => s.files);
  const activeId = useStore((s) => s.activeId);
  const settings = useStore((s) => s.settings);
  const readMode = useStore((s) => s.readMode);
  const paletteOpen = useStore((s) => s.paletteOpen);
  const cheatOpen = useStore((s) => s.cheatOpen);
  const notify = useStore((s) => s.notify);
  const activeFile = files.find((f) => f.id === activeId);

  /** True once the saved session has been read back; nothing is written before that. */
  const sessionReady = useRef(false);
  const lastSaved = useRef<string | null>(null);
  const saveTimer = useRef<number | null>(null);
  /** Saved tabs that could not be reopened (moved, deleted, drive unplugged). Kept in the saved list until the user closes a tab. */
  const unopened = useRef<SessionTab[]>([]);

  const openPath = useCallback(async (path: string, saved?: Saved) => {
    if (!path) return;
    const existing = useStore.getState().files.find((f) => f.path === path);
    if (existing) { useStore.getState().setActive(existing.id); return; }
    try {
      const file = await buildFile(path, saved);
      useStore.getState().addFile(file);
      addRecentFile(path, file.name, file.hash, file.page, 0, file.darkMode).catch(() => {});
    } catch (err: any) {
      notify(`Larry couldn't open “${path}”: ${err?.message || err}`);
    }
  }, [notify]);

  const pickAndOpen = useCallback(async () => {
    try {
      const path = await pickPdf();
      if (path) await openPath(path);
    } catch (err: any) {
      notify(`File dialog failed: ${err?.message || err}`);
    }
  }, [openPath, notify]);

  /** Writes the open tabs to ui-state (skipped when nothing changed since the last write). */
  const writeSession = useCallback(async (force = false) => {
    const st = useStore.getState();
    const json = serializeSession(st.files, st.activeId, unopened.current);
    if (!force && json === lastSaved.current) return;
    lastSaved.current = json;
    try { await setUiState(SESSION_KEY, json); } catch { /* the next change writes again */ }
  }, []);

  const flushSession = useCallback(async () => {
    if (saveTimer.current != null) { window.clearTimeout(saveTimer.current); saveTimer.current = null; }
    if (sessionReady.current) await writeSession(true);
  }, [writeSession]);

  /** Reopens the saved tabs: the one in front first, the rest behind it. Tabs that cannot be opened stay in the saved list. */
  const restoreSession = useCallback(async (isCancelled: () => boolean) => {
    let session = parseSession(null);
    try { session = parseSession(await getUiState(SESSION_KEY)); } catch { /* no session yet */ }
    if (isCancelled()) return;
    const tabs = session.tabs;
    if (!tabs.length) { sessionReady.current = true; return; }

    const failed: SessionTab[] = [];
    const openTab = async (t: SessionTab, background: boolean) => {
      if (isCancelled()) return;
      const saved: Saved = { page: t.page, view: t.view, zoom: t.zoom, fitWidth: t.fitWidth, darkMode: t.darkMode, rotation: t.rotation, viewMode: t.viewMode };
      try {
        const file = await buildFile(t.path, saved);
        if (isCancelled() || useStore.getState().files.some((f) => f.path === t.path)) return;
        useStore.getState().addFile(file, { background });
      } catch { failed.push(t); } // moved, deleted or offline: not shown, but kept in the saved list
    };

    await openTab(tabs[session.active], false);
    void (async () => {
      for (let i = 0; i < tabs.length; i++) {
        if (i !== session.active) await openTab(tabs[i], true);
        if (isCancelled()) return;
      }
      unopened.current = failed;
      // background tabs were appended as they arrived; put them back in the saved order
      useStore.getState().sortFiles(tabs.map((t) => t.path));
      const after = useStore.getState();
      if (after.activeId == null && after.files[0]) after.setActive(after.files[0].id);
      sessionReady.current = true;
      void writeSession();
    })();
  }, [writeSession]);

  // boot: settings, drag & drop, second-instance opens, saved session, argv file, close handler
  useEffect(() => {
    let offDrag: (() => void) | null = null;
    let offOpen: (() => void) | null = null;
    let offClose: (() => void) | null = null;
    let cancelled = false;
    (async () => {
      try { const s = await getSettings(); if (!cancelled) useStore.getState().setSettings(s); } catch { /* defaults */ }
      try { offDrag = await onDragDrop((paths) => paths.forEach((p) => void openPath(p))); } catch { /* unavailable */ }
      try { offOpen = await onOpenFile((p) => void openPath(p)); } catch { /* unavailable */ }
      await restoreSession(() => cancelled);
      try { const f = await initialFile(); if (f && !cancelled) await openPath(f); } catch { /* none */ }
      // Tauri waits for this async handler, then destroys the window (needs core:window:allow-destroy).
      // The save gets at most 1.5 s, so a hung IPC call can never keep the window open.
      try {
        const off = await getCurrentWindow().onCloseRequested(async () => {
          try { await Promise.race([flushSession(), new Promise((r) => setTimeout(r, 1500))]); } catch { /* close anyway */ }
        });
        if (cancelled) off(); else offClose = off;
      } catch { /* not running in Tauri */ }
    })();
    return () => { cancelled = true; offDrag?.(); offOpen?.(); offClose?.(); };
  }, [openPath, restoreSession, flushSession]);

  // save the open tabs (order, active tab, view, zoom, mode) after a 600 ms pause
  useEffect(() => useStore.subscribe((s, prev) => {
    if (s.files === prev.files && s.activeId === prev.activeId) return;
    // the user closed a tab: the unopened saved tabs are no longer kept
    if (s.files.length < prev.files.length) unopened.current = [];
    if (!sessionReady.current) return;
    if (saveTimer.current != null) window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => { saveTimer.current = null; void writeSession(); }, SESSION_DEBOUNCE_MS);
  }), [writeSession]);

  // theme + accent: data-theme on <html> and the accent tokens; follows the OS while the setting is 'system'.
  // The interface size (--ui-scale) is applied in the same place. The PDF zoom is separate.
  useEffect(() => {
    if (!settings) return;
    const accent = settings.accent_color;
    const theme = settings.ui_theme;
    applyTheme(document.documentElement, { accent, theme });
    applyScale(document.documentElement, settings.ui_scale);
    applyChatFont(document.documentElement, settings.panel_font_size);
    // the side panel's stored size is in layout units of the window at this scale: re-fit it to the new size.
    // Runs here (not in PanelHost) because child effects run first, and the preview never touches the store.
    usePanelLayout.getState().reclamp();
    if (theme !== 'system' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-color-scheme: light)');
    const onChange = () => applyTheme(document.documentElement, { accent, theme: 'system' });
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [settings?.accent_color, settings?.ui_theme, settings?.ui_scale]);

  // remember where you are (debounced)
  useEffect(() => {
    if (!activeFile) return;
    const t = window.setTimeout(() => {
      setRecentPage(activeFile.path, activeFile.hash, activeFile.page, activeFile.fitWidth ? 0 : activeFile.zoom, activeFile.darkMode).catch(() => {});
    }, 600);
    return () => window.clearTimeout(t);
  }, [activeFile?.hash, activeFile?.page, activeFile?.zoom, activeFile?.fitWidth, activeFile?.darkMode]);

  // ---- commands + keys ----
  const commands = useMemo(() => applyOverrides(buildCommands({
    openFile: () => void pickAndOpen(),
    reopenClosed: () => {
      const f = useStore.getState().popClosed();
      if (f) void openPath(f.path, f);
    },
    exportMarkdown: async () => {
      const f = useStore.getState().files.find((x) => x.id === useStore.getState().activeId);
      if (!f) return;
      // checked before the markdown: a file with no text has a markdown value that is empty, not missing
      if (f.textState === 'empty' || f.textState === 'failed') { notify('This PDF has no text to export.', 'info'); return; }
      if (!f.markdown?.trim()) { notify('Larry is still reading the text. Try again in a moment.', 'info'); return; }
      try {
        const path = await saveTextFileAs(`${f.name.replace(/\.pdf$/i, '')}.md`, f.markdown);
        if (path) notify(`Saved ${path}`, 'info');
      } catch (err: any) { notify(`Export failed: ${err?.message || err}`); }
    },
    revealActive: () => {
      const f = useStore.getState().files.find((x) => x.id === useStore.getState().activeId);
      if (f) revealInExplorer(f.path).catch((e) => notify(String(e)));
    },
  }), settings?.keymap ?? '{}'), [pickAndOpen, openPath, notify, settings?.keymap]);

  useEffect(() => {
    const handle = createKeyHandler(() => {
      const s = useStore.getState();
      // overlays own the keyboard while open
      if (s.paletteOpen || s.cheatOpen || s.settingsOpen || s.gotoOpen) return [];
      return commands;
    });
    const onKey = (e: KeyboardEvent) => { handle(e); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [commands]);

  return (
    <div className={`flex flex-col h-screen ${readMode ? 'read-mode' : ''}`} data-testid="app">
      {!readMode && <TopBar file={activeFile} onOpen={() => void pickAndOpen()} />}
      <div className="flex flex-col flex-1 min-h-0">
        {activeId && activeFile ? (
          <>
            {!readMode && <FileTabs onReopen={() => commands.find((c) => c.id === 'tab.reopen')?.run()} />}
            <div className="flex flex-1 min-h-0 overflow-hidden">
              {!readMode && <PanelHost slot="left" />}
              <Viewer key={activeId} fileId={activeId} />
              {!readMode && <PanelHost slot="right" />}
            </div>
          </>
        ) : (
          <div className="ui-chrome flex flex-1 min-h-0 min-w-0">
            <StartScreen onOpen={() => void pickAndOpen()} onOpenPath={(p) => void openPath(p)} />
          </div>
        )}
      </div>
      {!readMode && <StatusBar />}
      {!readMode && activeId && <PanelHost slot="float" />}
      <SettingsModal />
      <GotoPage />
      <CommandPalette open={paletteOpen} onClose={() => useStore.getState().set({ paletteOpen: false })} commands={commands} />
      <CheatSheet open={cheatOpen} onClose={() => useStore.getState().set({ cheatOpen: false })} commands={commands} />
      <Toasts />
    </div>
  );
}

export default App;
