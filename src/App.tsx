import { useCallback, useEffect, useMemo } from 'react';
import { useStore } from './lib/store';
import {
  addRecentFile, getRecentPage, getSettings, initialFile, onDragDrop, onOpenFile,
  openFile, pickPdf, revealInExplorer, saveTextFileAs, setRecentPage,
} from './lib/tauri';
import type { AppFile } from './types';
import { Viewer } from './components/Viewer';
import { TopBar } from './components/TopBar';
import { SidePanel } from './components/SidePanel';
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

function App() {
  const files = useStore((s) => s.files);
  const activeId = useStore((s) => s.activeId);
  const settings = useStore((s) => s.settings);
  const readMode = useStore((s) => s.readMode);
  const paletteOpen = useStore((s) => s.paletteOpen);
  const cheatOpen = useStore((s) => s.cheatOpen);
  const notify = useStore((s) => s.notify);
  const activeFile = files.find((f) => f.id === activeId);

  const openPath = useCallback(async (path: string) => {
    if (!path) return;
    const st = useStore.getState();
    const existing = st.files.find((f) => f.path === path);
    if (existing) { st.setActive(existing.id); return; }
    try {
      const r = await openFile(path);
      const file: AppFile = {
        id: r.hash, path, name: r.name, hash: r.hash, size: r.size, page: 1, totalPages: 0,
        zoom: 1, fitWidth: true, darkMode: st.settings?.default_dark_mode ?? 1, rotation: 0,
        viewMode: 'single', markdown: null, pageMarkdown: {}, pageLabels: null,
      };
      try {
        const restored = await getRecentPage(r.hash);
        if (restored) {
          const [page, zoom, dark] = restored;
          if (page > 0) file.page = page;
          if (zoom > 0) { file.zoom = zoom; file.fitWidth = false; }
          if (dark >= 0) file.darkMode = dark;
        }
      } catch { /* first open */ }
      st.addFile(file);
      st.requestPage(file.page);
      addRecentFile(path, r.name, r.hash, file.page, 0, file.darkMode).catch(() => {});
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

  // boot: settings, argv file, drag & drop, second-instance opens
  useEffect(() => {
    let offDrag: (() => void) | null = null;
    let offOpen: (() => void) | null = null;
    let cancelled = false;
    (async () => {
      try { const s = await getSettings(); if (!cancelled) useStore.getState().setSettings(s); } catch { /* defaults */ }
      try { offDrag = await onDragDrop((paths) => paths.forEach((p) => void openPath(p))); } catch { /* unavailable */ }
      try { offOpen = await onOpenFile((p) => void openPath(p)); } catch { /* unavailable */ }
      try { const f = await initialFile(); if (f && !cancelled) await openPath(f); } catch { /* none */ }
    })();
    return () => { cancelled = true; offDrag?.(); offOpen?.(); };
  }, [openPath]);

  // theme + accent: data-theme on <html> and the accent tokens; follows the OS while the setting is 'system'
  useEffect(() => {
    if (!settings) return;
    const accent = settings.accent_color;
    const theme = settings.ui_theme;
    applyTheme(document.documentElement, { accent, theme });
    if (theme !== 'system' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-color-scheme: light)');
    const onChange = () => applyTheme(document.documentElement, { accent, theme: 'system' });
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [settings?.accent_color, settings?.ui_theme]);

  useEffect(() => {
    if (!settings) return;
    const size = settings.panel_font_size >= 11 && settings.panel_font_size <= 22 ? settings.panel_font_size : 13;
    document.documentElement.style.fontSize = `${size}px`;
  }, [settings?.panel_font_size]);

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
      const st = useStore.getState();
      const path = st.closed[st.closed.length - 1];
      if (!path) return;
      useStore.setState({ closed: st.closed.slice(0, -1) });
      void openPath(path);
    },
    exportMarkdown: async () => {
      const f = useStore.getState().files.find((x) => x.id === useStore.getState().activeId);
      if (!f) return;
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
              <Viewer key={activeId} fileId={activeId} />
              {!readMode && <SidePanel />}
            </div>
          </>
        ) : (
          <StartScreen onOpen={() => void pickAndOpen()} onOpenPath={(p) => void openPath(p)} />
        )}
      </div>
      {!readMode && <StatusBar />}
      <SettingsModal />
      <GotoPage />
      <CommandPalette open={paletteOpen} onClose={() => useStore.getState().set({ paletteOpen: false })} commands={commands} />
      <CheatSheet open={cheatOpen} onClose={() => useStore.getState().set({ cheatOpen: false })} commands={commands} />
      <Toasts />
    </div>
  );
}

export default App;
