import React from 'react';
import { useStore } from '../lib/store';
import type { AppFile } from '../types';

const MODE = ['Light', 'Dark', 'Sepia'];

const muted: React.CSSProperties = { color: 'var(--text-muted)' };

export type StatusLabel = 'READY' | 'READING TEXT' | 'NO TEXT' | 'TEXT ERROR';

/** The state word for the status line: what Larry is doing with the text of the open document. */
export function statusLabel(file: Pick<AppFile, 'markdown' | 'textState'> | undefined): StatusLabel {
  if (!file) return 'READY';
  if (file.textState === 'empty') return 'NO TEXT';
  if (file.textState === 'failed') return 'TEXT ERROR';
  if (file.textState === 'ready') return 'READY';
  return file.markdown != null ? 'READY' : 'READING TEXT';
}

/** Thin divider between readout groups. */
const Sep: React.FC = () => <span aria-hidden="true" className="self-stretch w-px my-1 flex-shrink-0" style={{ background: 'var(--border)' }} />;

/**
 * The old-school status line. Only the short state word keeps the pixel face; the readouts are in the UI font
 * so they can be read at a glance in both themes. The hint on the right is the part that gives way.
 */
export const StatusBar: React.FC = () => {
  const file = useStore((s) => s.files.find((f) => f.id === s.activeId));
  const label = statusLabel(file);
  const busy = label === 'READING TEXT';
  const total = file?.totalPages || 0;
  const pct = total ? Math.round((file!.page / total) * 100) : 0;
  const pageLabel = file?.pageLabels?.[file.page - 1];

  return (
    <footer
      className="ui-chrome flex items-center gap-[12px] h-[26px] px-3 flex-shrink-0 whitespace-nowrap overflow-hidden"
      style={{
        background: 'var(--statusbar-bg)',
        borderTop: '1px solid var(--edge)',
        boxShadow: 'inset 0 1px 0 var(--bevel-hi)',
        color: 'var(--text)',
        fontFamily: 'var(--ui-font)',
        fontSize: 12,
        fontWeight: 400,
        letterSpacing: '.2px',
        fontVariantNumeric: 'tabular-nums',
      }}
      data-testid="status-bar"
    >
      <span className="flex items-center gap-2 flex-shrink-0" title={label === 'NO TEXT' ? "This PDF has no selectable text (probably scanned). Larry doesn't OCR." : undefined}>
        <span className={`led ${busy ? 'busy' : ''}`} style={label === 'NO TEXT' || label === 'TEXT ERROR' ? { background: 'var(--text-muted)', boxShadow: 'none' } : undefined} />
        <span className="font-pixel text-[17px] leading-none retro-accent" data-testid="status-label">{label}</span>
      </span>
      {file && (
        <>
          <Sep />
          <span className="flex-shrink-0" data-testid="status-page"><span style={muted}>PG </span>{String(file.page).padStart(3, '0')}/{total || '---'}{pageLabel ? ` (${pageLabel})` : ''}</span>
          <Sep />
          <span className="flex-shrink-0"><span style={muted}>Zoom </span>{Math.round(file.zoom * 100)}%{file.fitWidth ? ' fit' : ''}</span>
          <Sep />
          <span className="flex-shrink-0"><span style={muted}>Mode </span>{MODE[file.darkMode] ?? ''}</span>
          <Sep />
          <span className="flex items-center gap-2 flex-shrink-0" title="How far through the book">
            <span style={muted}>Progress</span>
            <span role="progressbar" aria-label="Progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}
              className="block w-[72px] h-[8px]" style={{ background: 'var(--well)', border: '1px solid var(--edge)' }}>
              <span className="block h-full" style={{ width: `${pct}%`, background: 'var(--accent)' }} />
            </span>
            <span>{pct}%</span>
          </span>
        </>
      )}
      <span className="flex-1" />
      <span className="min-w-0 truncate" style={muted} title="Press ? for keys · Ctrl+K for everything">
        Press <kbd className="retro-kbd">?</kbd> for keys <span aria-hidden="true">·</span> <kbd className="retro-kbd">Ctrl+K</kbd> for everything
      </span>
    </footer>
  );
};
