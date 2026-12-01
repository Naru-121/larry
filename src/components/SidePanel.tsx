import React, { Suspense } from 'react';
import { useStore } from '../lib/store';
import { usePanelLayout, type Dock } from '../lib/panelLayout';
import { OutlinePanel } from './OutlinePanel';
import type { SidebarTab } from '../types';

const LazyAskPanel = React.lazy(() => import('./AskPanel').then(({ AskPanel }) => ({ default: AskPanel })));

const TABS: { id: SidebarTab; label: string; key: string }[] = [
  { id: 'contents', label: 'CONTENTS', key: 'T' },
  { id: 'ask', label: 'ASK LARRY', key: 'A' },
];

const DOCK_BUTTONS: { dock: Dock; glyph: string; label: string }[] = [
  { dock: 'left', glyph: '⇤', label: 'Dock left' },
  { dock: 'right', glyph: '⇥', label: 'Dock right' },
  { dock: 'float', glyph: '⧉', label: 'Float (detach)' },
];

/** Dock buttons plus close. Pointer presses here never start a title-bar drag. */
const PanelControls: React.FC<{ dock: Dock }> = ({ dock }) => {
  const setDock = usePanelLayout((s) => s.setDock);
  return (
    <div className="flex items-center gap-0.5" onPointerDown={(e) => e.stopPropagation()}>
      {DOCK_BUTTONS.map((b) => (
        <button
          key={b.dock}
          className={`retro-btn retro-icon ${dock === b.dock ? 'on' : ''}`}
          title={b.label}
          aria-label={b.label}
          aria-pressed={dock === b.dock}
          data-testid={`dock-${b.dock}`}
          onClick={() => setDock(b.dock)}
        >
          {b.glyph}
        </button>
      ))}
      <button
        className="retro-btn retro-icon"
        title="Close panel"
        aria-label="Close panel"
        data-testid="panel-close"
        onClick={() => useStore.getState().toggleSidebar()}
      >
        {'×'}
      </button>
    </div>
  );
};

interface SidePanelProps {
  variant?: 'docked' | 'float';
  /** Float only: handlers for the title bar, which is the drag handle. */
  dragHandleProps?: React.HTMLAttributes<HTMLDivElement>;
}

export const SidePanel: React.FC<SidePanelProps> = ({ variant = 'docked', dragHandleProps }) => {
  const open = useStore((s) => s.sidebarOpen);
  const tab = useStore((s) => s.sidebarTab);
  const dock = usePanelLayout((s) => s.dock);
  if (!open) return null;
  const floating = variant === 'float';

  return (
    <aside
      className={`flex flex-col h-full w-full min-w-0 min-h-0 ${floating ? '' : 'bevel-out'}`}
      style={floating ? undefined : { background: 'var(--surface-1)' }}
      data-testid="side-panel"
    >
      {floating && (
        <div className="retro-titlebar flex items-center gap-2 cursor-move select-none" data-testid="panel-titlebar" {...dragHandleProps}>
          <span className="flex-1 truncate">LARRY</span>
          <PanelControls dock={dock} />
        </div>
      )}
      <div className="flex items-center gap-0.5 px-2 pt-2" style={{ borderBottom: '1px solid var(--edge)' }}>
        {TABS.map((t) => (
          <button key={t.id} onClick={() => useStore.getState().setSidebarTab(t.id)} data-testid={`tab-${t.id}`}
            className={`font-pixel text-[18px] px-3 pt-1 pb-0.5 ${tab === t.id ? 'retro-accent bevel-out' : 'retro-dim'}`}
            style={{ background: tab === t.id ? 'var(--surface-2)' : 'transparent', borderRadius: '4px 4px 0 0', borderBottom: tab === t.id ? '2px solid var(--accent)' : '2px solid transparent' }}
            title={`${t.label.toLowerCase()} (${t.key})`}>
            {t.label}
          </button>
        ))}
        {!floating && (
          <>
            <span className="flex-1" />
            <PanelControls dock={dock} />
          </>
        )}
      </div>
      <div className={`flex-1 min-h-0 p-2.5 ${tab === 'ask' ? 'flex flex-col' : 'overflow-y-auto'}`}>
        <Suspense fallback={<div className="font-pixel retro-dim blink-slow p-2">LOADING…</div>}>
          {tab === 'contents' ? <OutlinePanel /> : <LazyAskPanel />}
        </Suspense>
      </div>
    </aside>
  );
};
