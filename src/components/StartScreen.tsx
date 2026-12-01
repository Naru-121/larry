import React, { useEffect, useState } from 'react';
import { recentFiles } from '../lib/tauri';
import type { RecentFile } from '../types';

const TIPS = [
  'Click any word to see what it means.',
  'Press F to hide everything but the page.',
  'Ctrl+K finds any command. ? shows every key.',
  'Select a sentence, then Ask: Larry reads the book with you.',
  'D flips between Light, Dark and Sepia.',
  'g g jumps to the start, Shift+G to the end. Alt+← takes you back.',
];

export const StartScreen: React.FC<{ onOpen: () => void; onOpenPath: (p: string) => void }> = ({ onOpen, onOpenPath }) => {
  const [recent, setRecent] = useState<RecentFile[]>([]);
  const [tip] = useState(() => TIPS[Math.floor(Math.random() * TIPS.length)]);
  useEffect(() => { recentFiles().then(setRecent).catch(() => setRecent([])); }, []);

  return (
    <div className="flex-1 flex items-center justify-center viewer-well overflow-auto" data-testid="start-screen">
      <div className="w-[560px] max-w-[92vw]">
        <div className="flex items-center gap-5 mb-6">
          <img src="/larry.svg" alt="Larry the cat" className="w-28 h-28 pop-in" draggable={false} style={{ imageRendering: 'auto', filter: 'drop-shadow(0 0 14px color-mix(in srgb, var(--accent) 45%, transparent)) drop-shadow(4px 4px 0 var(--shadow-ink))' }} />
          <div>
            <div className="font-pixel text-[64px] leading-[0.8] retro-accent caret">LARRY</div>
            <div className="font-pixel text-[20px] retro-dim mt-2">A LEAN, MEAN PDF-READING MACHINE.</div>
          </div>
        </div>

        <div className="retro-panel" style={{ boxShadow: 'inset 1px 1px 0 var(--bevel-hi), inset -1px -1px 0 var(--bevel-lo)' }}>
          <div className="retro-titlebar flex items-center"><span className="flex-1">RECENT BOOKS</span><span className="text-[15px]">CTRL+O OPENS</span></div>
          <div className="py-1 max-h-[260px] overflow-y-auto">
            {recent.length === 0 && <div className="p-3 retro-dim text-[12px]">Nothing yet. Feed Larry a PDF: press <span className="retro-kbd">Ctrl O</span> or drop one anywhere.</div>}
            {recent.slice(0, 8).map((r) => (
              <button key={r.id} className="retro-row w-full text-left" onClick={() => onOpenPath(r.path)} title={r.path} data-testid="recent-item">
                <span className="font-pixel retro-accent text-[17px]">▸</span>
                <span className="flex-1 truncate text-[13px]">{r.name}</span>
                <span className="font-pixel retro-dim text-[16px]">PG {r.last_page || 1}</span>
              </button>
            ))}
          </div>
          <div className="p-3 flex items-center gap-3" style={{ borderTop: '1px solid var(--edge)' }}>
            <button className="retro-btn retro-btn-accent" onClick={onOpen} data-testid="start-open">Open a PDF…</button>
            <span className="retro-dim text-[12px]">or drag one into the window</span>
          </div>
        </div>

        <div className="mt-4 font-pixel text-[18px] retro-dim"><span className="retro-accent">TIP:</span> {tip}</div>
      </div>
    </div>
  );
};
