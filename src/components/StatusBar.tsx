import React from 'react';
import { useStore } from '../lib/store';

const MODE = ['Light', 'Dark', 'Sepia'];

const muted: React.CSSProperties = { color: 'var(--text-muted)' };

/** Thin divider between readout groups. */
const Sep: React.FC = () => <span aria-hidden="true" className="self-stretch w-px my-1" style={{ background: 'var(--border)' }} />;

/**
 * The old-school status line. Only the short state word keeps the pixel face; the readouts are in the UI font
 * so they can be read at a glance in both themes.
 */
export const StatusBar: React.FC = () => {
  const file = useStore((s) => s.files.find((f) => f.id === s.activeId));
  const reading = !!file && file.markdown == null;
  const total = file?.totalPages || 0;
  const pct = total ? Math.round((file!.page / total) * 100) : 0;
  const label = file?.pageLabels?.[file.page - 1];

  return (
    <footer
      className="flex items-center gap-[12px] h-[26px] px-3 flex-shrink-0 whitespace-nowrap overflow-hidden"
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
      <span className="flex items-center gap-2">
        <span className={`led ${reading ? 'busy' : ''}`} />
        <span className="font-pixel text-[17px] leading-none retro-accent">{!file ? 'READY' : reading ? 'READING TEXT' : 'READY'}</span>
      </span>
      {file && (
        <>
          <Sep />
          <span data-testid="status-page"><span style={muted}>PG </span>{String(file.page).padStart(3, '0')}/{total || '---'}{label ? ` (${label})` : ''}</span>
          <Sep />
          <span><span style={muted}>Zoom </span>{Math.round(file.zoom * 100)}%{file.fitWidth ? ' fit' : ''}</span>
          <Sep />
          <span><span style={muted}>Mode </span>{MODE[file.darkMode] ?? ''}</span>
          <Sep />
          <span className="flex items-center gap-2" title="How far through the book">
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
      <span className="flex items-center gap-1.5" style={muted}>
        Press <kbd className="retro-kbd">?</kbd> for keys <span aria-hidden="true">·</span> <kbd className="retro-kbd">Ctrl+K</kbd> for everything
      </span>
    </footer>
  );
};
