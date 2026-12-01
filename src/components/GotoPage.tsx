import React, { useEffect, useState } from 'react';
import { useStore } from '../lib/store';

/** Ctrl+G / ":" — type a page number or a printed label (xii, A-3). */
export const GotoPage: React.FC = () => {
  const open = useStore((s) => s.gotoOpen);
  const file = useStore((s) => s.files.find((f) => f.id === s.activeId));
  const [value, setValue] = useState('');
  const close = () => useStore.getState().set({ gotoOpen: false });
  useEffect(() => { if (open) setValue(''); }, [open]);
  if (!open || !file) return null;

  const go = () => {
    const v = value.trim();
    const byLabel = file.pageLabels?.findIndex((l) => l.toLowerCase() === v.toLowerCase()) ?? -1;
    const n = byLabel >= 0 ? byLabel + 1 : Number(v);
    if (Number.isFinite(n) && n >= 1 && n <= file.totalPages) {
      useStore.getState().requestPage(n, true);
      close();
    } else setValue('');
  };

  return (
    <div className="retro-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div className="absolute left-1/2 top-[22vh] -translate-x-1/2">
      <div className="ui-chrome retro-panel pop-in" style={{ width: 320 }} data-testid="goto-page">
        <div className="retro-titlebar">GO TO PAGE</div>
        <div className="p-3">
          <input autoFocus className="retro-input font-pixel" style={{ fontSize: 22, height: 36 }} value={value}
            placeholder={`1 – ${file.totalPages}${file.pageLabels ? ' or a label' : ''}`}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') go(); if (e.key === 'Escape') close(); e.stopPropagation(); }}
            data-testid="goto-input" />
          <div className="retro-dim text-[11px] mt-2">Enter to jump · Alt+← comes back here</div>
        </div>
      </div>
      </div>
    </div>
  );
};
