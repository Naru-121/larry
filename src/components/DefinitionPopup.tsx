import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { contextOf, lookupWord, posLabel, type Definition } from '../words/dictionary';
import { useStore } from '../lib/store';
import { Overlay, clampInWindow } from './Overlay';

interface Props {
  word: string;
  x: number;
  y: number;
  onClose: () => void;
}

const CARD_WIDTH = 340;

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

  // place beside the click, flipped above it when there is no room below, then pulled inside the window.
  // Measured after every content change (the card grows from "looking it up" to the definition).
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const h = el.getBoundingClientRect().height;
    const above = y + 18 + h > window.innerHeight;
    clampInWindow(el, x - 160, above ? y - h - 8 : y + 18);
  }, [x, y, loading, def]);

  const speak = () => {
    try {
      const u = new SpeechSynthesisUtterance(word);
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(u);
    } catch { /* no voices */ }
  };

  return (
    <Overlay>
      <div ref={box} className="fixed z-50" style={{ left: x, top: y }} data-testid="definition-popup">
        <div className="retro-panel pop-in ui-chrome" style={{ width: CARD_WIDTH }}>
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
      </div>
    </Overlay>
  );
};
