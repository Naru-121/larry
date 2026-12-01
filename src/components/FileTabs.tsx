import React, { useEffect, useState } from 'react';
import { useStore } from '../lib/store';
import { revealInExplorer } from '../lib/tauri';

/** Tabs (shown with 2+ documents). Right-click a tab for its menu. */
export const FileTabs: React.FC<{ onReopen: () => void }> = ({ onReopen }) => {
  const files = useStore((s) => s.files);
  const activeId = useStore((s) => s.activeId);
  const closed = useStore((s) => s.closed);
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);

  useEffect(() => {
    if (!menu) return;
    const off = () => setMenu(null);
    window.addEventListener('mousedown', off);
    window.addEventListener('keydown', off);
    return () => { window.removeEventListener('mousedown', off); window.removeEventListener('keydown', off); };
  }, [menu]);

  if (files.length < 2) return null;
  const st = useStore.getState;
  const item = (label: string, keys: string, run: () => void, disabled = false) => (
    <button className="retro-row w-full text-left text-[12px]" disabled={disabled} style={disabled ? { opacity: 0.4 } : undefined}
      onMouseDown={(e) => { e.stopPropagation(); setMenu(null); if (!disabled) run(); }}>
      <span className="flex-1">{label}</span><span className="retro-dim font-pixel text-[15px]">{keys}</span>
    </button>
  );

  return (
    <div className="flex items-end gap-0.5 px-2 pt-1 flex-shrink-0 overflow-x-auto" style={{ background: 'var(--surface-0)', borderBottom: '1px solid var(--edge)' }} data-testid="file-tabs">
      {files.map((f, i) => {
        const on = f.id === activeId;
        return (
          <div key={f.id} className={`flex items-center gap-2 px-3 h-[26px] text-[12px] cursor-pointer max-w-[240px] ${on ? 'bevel-out' : 'retro-dim'}`}
            style={{ background: on ? 'var(--surface-1)' : 'var(--surface-sunk)', borderRadius: '4px 4px 0 0', borderBottom: on ? '2px solid var(--accent)' : '2px solid transparent' }}
            onClick={() => st().setActive(f.id)} onContextMenu={(e) => { e.preventDefault(); setMenu({ id: f.id, x: e.clientX, y: e.clientY }); }}
            title={`${f.path}  (Ctrl+${i + 1})`} data-testid={`file-tab-${i + 1}`}>
            <span className="truncate">{f.name}</span>
            <button className="retro-dim hover:text-[var(--accent-text)]" onClick={(e) => { e.stopPropagation(); st().closeFile(f.id); }} title="Close (Ctrl+W)">×</button>
          </div>
        );
      })}
      {menu && (
        <div className="fixed z-[90] retro-panel pop-in w-[240px] py-1" style={{ left: menu.x, top: menu.y }} onMouseDown={(e) => e.stopPropagation()} data-testid="tab-menu">
          {item('Close', 'Ctrl+W', () => st().closeFile(menu.id))}
          {item('Close others', '', () => st().files.filter((f) => f.id !== menu.id).forEach((f) => st().closeFile(f.id)))}
          {item('Reopen closed tab', 'Ctrl+Shift+T', onReopen, !closed.length)}
          {item('Show in Explorer', 'Ctrl+Shift+E', () => { const f = st().files.find((x) => x.id === menu.id); if (f) revealInExplorer(f.path).catch(() => {}); })}
        </div>
      )}
    </div>
  );
};
