import React, { useEffect, useRef, useState } from 'react';
import { contextOf, lookupWord, posLabel, type Definition } from '../words/dictionary';
import { useStore } from '../lib/store';

interface Props {
  word: string;
  x: number;
  y: number;
  onClose: () => void;
}

/** The meaning of the word you clicked, picked to fit the page you are reading. */
export const DefinitionPopup: React.FC<Props> = ({ word, x, y, onClose }) => {
  const [def, setDef] = useState<Definition | null>(null);
  const [loading, setLoading] = useState(true);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const s = useStore.getState();
    const f = s.files.find((x) => x.id === s.activeId);
    const ctx = f ? [f.page - 1, f.page, f.page + 1].map((p) => f.pageMarkdown?.[p] ?? '').join(' ') : '';
    lookupWord(word, ctx ? contextOf(ctx) : null)
      .then((r) => { if (!cancelled) { setDef(r); setLoading(false); } })
      .catch(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [word]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    const onDown = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) onClose(); };
    window.addEventListener('keydown', onKey);
    window.addEventListener('mousedown', onDown, true);
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('mousedown', onDown, true); };
  }, [onClose]);

  const left = Math.max(8, Math.min(window.innerWidth - 348, x - 160));
  const top = y + 230 > window.innerHeight ? Math.max(8, y - 230) : y + 18;

  const speak = () => {
    try {
      const u = new SpeechSynthesisUtterance(word);
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(u);
    } catch { /* no voices */ }
  };

  return (
    <div ref={box} className="fixed z-50 retro-panel pop-in" style={{ left, top, width: 340 }} data-testid="definition-popup">
      <div className="retro-titlebar flex items-center gap-2">
        <span className="flex-1 truncate" data-testid="definition-word">{word.toUpperCase()}</span>
        <button className="retro-x" title="Say it" onClick={speak}>♪</button>
        <button className="retro-x" title="Close (Esc)" onClick={onClose}>×</button>
      </div>
      <div className="p-3 text-[13px] leading-snug">
        {loading && <div className="retro-dim font-pixel blink-slow">LOOKING IT UP…</div>}
        {!loading && !def && <div className="retro-dim">Not in Larry’s dictionary. Try selecting the phrase and pressing <b>Ask</b>.</div>}
        {def && (
          <>
            {def.base !== word.toLowerCase() && <div className="retro-dim text-[11px] mb-1">base form: {def.base}</div>}
            <div><span className="retro-accent font-pixel mr-2">{posLabel(def.pos) || 'def'}</span>{def.definition}</div>
            {def.example && <div className="retro-dim italic mt-1">“{def.example}”</div>}
            {def.others && def.others.length > 0 && (
              <div className="mt-2 pt-2 retro-divider space-y-1">
                {def.others.slice(0, 2).map((o, i) => (
                  <div key={i} className="retro-dim text-[12px]"><span className="mr-1">{posLabel(o.pos)}</span>{o.definition}</div>
                ))}
              </div>
            )}
          </>
        )}
        <div className="mt-3 flex gap-2">
          <button className="retro-btn" onClick={() => { useStore.getState().askAbout(`What does "${word}" mean here, on this page?`); onClose(); }}>Ask Larry</button>
        </div>
      </div>
    </div>
  );
};
