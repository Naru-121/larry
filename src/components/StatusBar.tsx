import React from 'react';
import { useStore } from '../lib/store';

const MODE = ['LIGHT', 'DARK', 'SEPIA'];

/** The old-school status line: LED, page, zoom, mode, an ASCII progress meter. */
export const StatusBar: React.FC = () => {
  const file = useStore((s) => s.files.find((f) => f.id === s.activeId));
  const reading = !!file && file.markdown == null;
  const total = file?.totalPages || 0;
  const pct = total ? Math.round((file!.page / total) * 100) : 0;
  const cells = 12;
  const filled = Math.round((pct / 100) * cells);
  const label = file?.pageLabels?.[file.page - 1];

  return (
    <footer className="flex items-center gap-4 px-3 h-[26px] flex-shrink-0 font-pixel text-[17px] bevel-in" style={{ background: '#121316', color: '#c9b892' }} data-testid="status-bar">
      <span className="flex items-center gap-2">
        <span className={`led ${reading ? 'busy' : ''}`} />
        <span>{!file ? 'READY' : reading ? 'READING TEXT' : 'READY'}</span>
      </span>
      {file && (
        <>
          <span data-testid="status-page">PG {String(file.page).padStart(3, '0')}/{total || '---'}{label ? ` (${label})` : ''}</span>
          <span>{Math.round(file.zoom * 100)}%{file.fitWidth ? ' FIT' : ''}</span>
          <span>{MODE[file.darkMode] ?? ''}</span>
          <span className="tracking-tight" title="How far through the book">[{'■'.repeat(filled)}{'·'.repeat(cells - filled)}] {pct}%</span>
        </>
      )}
      <span className="flex-1" />
      <span className="retro-dim">PRESS <span className="retro-accent">?</span> FOR KEYS · <span className="retro-accent">CTRL+K</span> FOR EVERYTHING</span>
    </footer>
  );
};
