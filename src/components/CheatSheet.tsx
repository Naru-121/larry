import { useEffect, type FC } from 'react';
import type { Command } from '../keys/types';
import { formatKeys } from '../keys/keymap';

interface Props {
  open: boolean;
  onClose: () => void;
  commands: Command[];
}

/** Groups commands by `group` in order of first appearance, skipping commands with no keys. */
function groupByGroup(commands: Command[]): [string, Command[]][] {
  const groups = new Map<string, Command[]>();
  for (const cmd of commands) {
    if (cmd.hidden || (cmd.keys.length === 0 && !cmd.display)) continue;
    const list = groups.get(cmd.group);
    if (list) list.push(cmd);
    else groups.set(cmd.group, [cmd]);
  }
  return [...groups.entries()];
}

export const CheatSheet: FC<Props> = ({ open, onClose, commands }) => {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const groups = groupByGroup(commands);

  return (
    <div
      className="retro-backdrop"
      style={{ position: 'fixed', inset: 0, zIndex: 1000 }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div style={{ position: 'fixed', top: '50%', left: '50%', transform: 'translate(-50%, -50%)' }}>
      <div
        className="ui-chrome retro-panel"
        data-testid="cheat-sheet"
        role="dialog"
        aria-modal="true"
        aria-label="Keyboard shortcuts"
        style={{
          width: 'min(920px, calc(92vw / var(--ui-scale, 1)))',
          maxHeight: 'calc(80vh / var(--ui-scale, 1))',
          overflowY: 'auto',
        }}
      >
        <div className="retro-titlebar">KEYBOARD</div>
        <div style={{ padding: 16 }}>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
              gap: 20,
            }}
          >
            {groups.map(([group, cmds]) => (
              <section key={group}>
                <h3
                  className="retro-dim"
                  style={{ margin: '0 0 6px', fontSize: 11, textTransform: 'uppercase', letterSpacing: 1 }}
                >
                  {group}
                </h3>
                {cmds.map((cmd) => (
                  <div
                    key={cmd.id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                      padding: '3px 0',
                    }}
                  >
                    <span>{cmd.label}</span>
                    <kbd className="retro-kbd" style={{ flexShrink: 0 }}>
                      {cmd.display ?? formatKeys(cmd.keys)}
                    </kbd>
                  </div>
                ))}
              </section>
            ))}
          </div>
          <div className="retro-dim" style={{ marginTop: 16, fontSize: 12 }}>
            Ctrl+K searches every command · Esc closes · change keys in Settings → Keys
          </div>
        </div>
      </div>
      </div>
    </div>
  );
};
