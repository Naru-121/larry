import React from 'react';
import type { AppFile } from '../types';
import { useStore } from '../lib/store';

const MODES = ['Light', 'Dark', 'Sepia'];

/** One chunky toolbar. Every button names its key in the tooltip. */
export const TopBar: React.FC<{ file: AppFile | undefined; onOpen: () => void }> = ({ file, onOpen }) => {
  const s = useStore.getState;
  const update = useStore((x) => x.updateFile);
  const sidebarOpen = useStore((x) => x.sidebarOpen);
  const zoomBy = (k: number) => file && update(file.id, { zoom: Math.min(4, Math.max(0.4, Math.round(file.zoom * k * 100) / 100)), fitWidth: false });

  return (
    <header className="ui-chrome flex items-center gap-1.5 px-2 h-[42px] flex-shrink-0 flex-nowrap overflow-x-auto overflow-y-hidden bevel-out" style={{ background: 'linear-gradient(var(--surface-2), var(--surface-sunk))' }}>
      <div className="flex items-center gap-2 pr-2 mr-1 select-none" style={{ borderRight: '1px solid var(--edge)', boxShadow: '1px 0 0 var(--bevel-hi)' }}>
        <img src="/larry.svg" alt="" className="w-7 h-7" draggable={false} style={{ filter: 'drop-shadow(0 0 4px color-mix(in srgb, var(--accent) 75%, transparent))' }} />
        <span className="font-pixel text-[22px] leading-none retro-accent">LARRY</span>
      </div>
      <button className="retro-btn" onClick={onOpen} title="Open a PDF (Ctrl+O)" data-testid="open-button">Open</button>
      <span className="w-2" />
      <button className="retro-btn retro-icon" disabled={!file} onClick={() => zoomBy(1 / 1.15)} title="Zoom out (−)" aria-label="Zoom out (−)">−</button>
      <span className="font-pixel text-[18px] w-12 text-center tabular-nums" data-testid="zoom-level">{Math.round((file?.zoom ?? 1) * 100)}%</span>
      <button className="retro-btn retro-icon" disabled={!file} onClick={() => zoomBy(1.15)} title="Zoom in (+)" aria-label="Zoom in (+)">+</button>
      <button className={`retro-btn ${file?.fitWidth ? 'on' : ''}`} disabled={!file} onClick={() => file && update(file.id, { fitWidth: true })} title="Fit width (W)" data-testid="fit-width">Fit</button>
      <span className="w-2" />
      <div className="flex" data-testid="mode-switch">
        {MODES.map((m, i) => (
          <button key={m} className={`retro-btn ${file?.darkMode === i ? 'on' : ''}`} style={{ borderRadius: i === 0 ? '3px 0 0 3px' : i === 2 ? '0 3px 3px 0' : 0, marginLeft: i ? -1 : 0 }}
            disabled={!file} onClick={() => file && update(file.id, { darkMode: i })} title="Reading mode (D cycles)" data-testid={`mode-${m.toLowerCase()}`}>{m}</button>
        ))}
      </div>
      <button className={`retro-btn retro-icon ${file?.viewMode === 'double' ? 'on' : ''}`} disabled={!file} onClick={() => file && update(file.id, { viewMode: file.viewMode === 'double' ? 'single' : 'double' })} title="Two-page view (2)" aria-label="Two-page view (2)">⧉</button>
      <button className="retro-btn retro-icon" disabled={!file} onClick={() => file && update(file.id, { rotation: (file.rotation + 90) % 360 })} title="Rotate (R)" aria-label="Rotate (R)">⟳</button>
      <span className="flex-1" />
      <button className="retro-btn" disabled={!file} onClick={() => s().set({ searchOpen: true })} title="Find (/ or Ctrl+F)">Find</button>
      <button className="retro-btn flex-shrink-0" onClick={() => s().set({ paletteOpen: true })} title="Every command (Ctrl+K)" aria-label="Commands (Ctrl+K)" data-testid="palette-button">
        <span className="cmd-label">Commands</span> <span className="retro-kbd" style={{ fontSize: 14 }}>Ctrl K</span>
      </button>
      <button className="retro-btn retro-icon" onClick={() => s().set({ cheatOpen: true })} title="Keyboard cheat sheet (?)" aria-label="Keyboard cheat sheet (?)">?</button>
      <button className="retro-btn retro-icon" onClick={() => s().set({ settingsOpen: true })} title="Settings (Ctrl+,)" aria-label="Settings (Ctrl+,)" data-testid="settings-button">⚙</button>
      <button className={`retro-btn retro-icon ${sidebarOpen ? 'on' : ''}`} onClick={() => s().toggleSidebar()} title="Side panel (Ctrl+B)" aria-label="Side panel (Ctrl+B)" data-testid="sidebar-button">▥</button>
    </header>
  );
};
