import React, { Suspense } from 'react';
import { useStore } from '../lib/store';
import { OutlinePanel } from './OutlinePanel';
import type { SidebarTab } from '../types';

const LazyAskPanel = React.lazy(() => import('./AskPanel').then(({ AskPanel }) => ({ default: AskPanel })));

const TABS: { id: SidebarTab; label: string; key: string }[] = [
  { id: 'contents', label: 'CONTENTS', key: 'T' },
  { id: 'ask', label: 'ASK LARRY', key: 'A' },
];

export const SidePanel: React.FC = () => {
  const open = useStore((s) => s.sidebarOpen);
  const tab = useStore((s) => s.sidebarTab);
  if (!open) return null;
  return (
    <aside className="flex flex-col h-full w-[340px] flex-shrink-0 bevel-out" style={{ background: 'var(--surface-1)' }} data-testid="side-panel">
      <div className="flex gap-0.5 px-2 pt-2" style={{ borderBottom: '1px solid var(--edge)' }}>
        {TABS.map((t) => (
          <button key={t.id} onClick={() => useStore.getState().setSidebarTab(t.id)} data-testid={`tab-${t.id}`}
            className={`font-pixel text-[18px] px-3 pt-1 pb-0.5 ${tab === t.id ? 'retro-accent bevel-out' : 'retro-dim'}`}
            style={{ background: tab === t.id ? 'var(--surface-2)' : 'transparent', borderRadius: '4px 4px 0 0', borderBottom: tab === t.id ? '2px solid var(--accent)' : '2px solid transparent' }}
            title={`${t.label.toLowerCase()} (${t.key})`}>
            {t.label}
          </button>
        ))}
      </div>
      <div className={`flex-1 min-h-0 p-2.5 ${tab === 'ask' ? 'flex flex-col' : 'overflow-y-auto'}`}>
        <Suspense fallback={<div className="font-pixel retro-dim blink-slow p-2">LOADING…</div>}>
          {tab === 'contents' ? <OutlinePanel /> : <LazyAskPanel />}
        </Suspense>
      </div>
    </aside>
  );
};
