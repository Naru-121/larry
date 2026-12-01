import { useMemo, useState, type FC, type KeyboardEvent } from 'react';
import type { Command } from '../keys/types';
import { formatKeys, fuzzyScore } from '../keys/keymap';

interface Props {
  open: boolean;
  onClose: () => void;
  commands: Command[];
}

const MAX_RESULTS = 12;

function rank(commands: Command[], query: string): Command[] {
  const q = query.trim();
  const scored: { cmd: Command; score: number }[] = [];
  for (const cmd of commands) {
    if (cmd.hidden || (cmd.when && !cmd.when())) continue;
    const score = Math.max(
      fuzzyScore(q, cmd.label),
      fuzzyScore(q, `${cmd.group} ${cmd.label}`),
    );
    if (score >= 0) scored.push({ cmd, score });
  }
  // Array.prototype.sort is stable, so equal scores keep the commands' original order.
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, MAX_RESULTS).map((s) => s.cmd);
}

const PaletteBody: FC<Omit<Props, 'open'>> = ({ onClose, commands }) => {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);

  const results = useMemo(() => rank(commands, query), [commands, query]);
  const current = results.length === 0 ? -1 : Math.min(active, results.length - 1);

  const runCommand = (cmd: Command) => {
    onClose();
    setTimeout(() => cmd.run(), 0);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      e.stopPropagation();
      if (results.length) setActive((i) => (Math.min(i, results.length - 1) + 1) % results.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      e.stopPropagation();
      if (results.length) {
        setActive((i) => (Math.min(i, results.length - 1) - 1 + results.length) % results.length);
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      if (current >= 0) runCommand(results[current]);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onClose();
    }
  };

  return (
    <div
      className="retro-backdrop"
      style={{ position: 'fixed', inset: 0, zIndex: 1000 }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div style={{ position: 'fixed', top: '14vh', left: '50%', transform: 'translateX(-50%)' }}>
      <div
        className="ui-chrome retro-panel"
        data-testid="command-palette"
        role="dialog"
        aria-modal="true"
        aria-label="Commands"
        style={{
          width: 560,
          maxWidth: 'calc((100vw - 32px) / var(--ui-scale, 1))',
        }}
      >
        <div className="retro-titlebar">COMMANDS</div>
        <div style={{ padding: 10 }}>
          <input
            className="retro-input"
            data-testid="palette-input"
            autoFocus
            type="text"
            placeholder="Type a command"
            aria-label="Search commands"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
            onKeyDown={onKeyDown}
            style={{ width: '100%', boxSizing: 'border-box' }}
          />
        </div>
        <div role="listbox" style={{ padding: '0 10px 10px' }}>
          {results.map((cmd, i) => (
            <button
              key={cmd.id}
              type="button"
              role="option"
              aria-selected={i === current}
              className={i === current ? 'retro-row retro-row-active' : 'retro-row'}
              onMouseEnter={() => setActive(i)}
              onClick={() => runCommand(cmd)}
              title={`id: ${cmd.id}`}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
                width: '100%',
                textAlign: 'left',
              }}
            >
              <span>{cmd.label}</span>
              <span style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                <span className="retro-dim" style={{ fontSize: 11 }}>
                  {cmd.group}
                </span>
                {cmd.keys.length > 0 && <kbd className="retro-kbd">{formatKeys(cmd.keys)}</kbd>}
              </span>
            </button>
          ))}
          {results.length === 0 && query.trim() !== '' && (
            <div className="retro-dim" style={{ padding: '12px 4px' }}>
              No command matches “{query}”. Larry shrugs.
            </div>
          )}
        </div>
      </div>
      </div>
    </div>
  );
};

export const CommandPalette: FC<Props> = ({ open, onClose, commands }) => {
  if (!open) return null;
  // The body is a separate component so its query and active row reset on every open.
  return <PaletteBody onClose={onClose} commands={commands} />;
};
