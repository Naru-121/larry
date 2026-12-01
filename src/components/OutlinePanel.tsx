import React, { memo, useEffect, useRef, useState } from 'react';
import { useStore } from '../lib/store';
import { useActivePdf } from '../lib/pdfRegistry';
import {
  freeCanvas, getOutline, readingMode, renderPageCanvas,
  type OutlineItem, type PdfDoc, type ReadingMode,
} from '../lib/pdfjs';
import { PAGE_BG } from '../viewer/readingModes';
import { ListIcon, ColumnsIcon } from './icons';

type Mode = 'outline' | 'thumbnails';

/** Keep entries whose title matches, and the parents that lead to them. */
export function filterOutline(items: OutlineItem[], q: string): OutlineItem[] {
  if (!q.trim()) return items;
  const needle = q.trim().toLowerCase();
  const out: OutlineItem[] = [];
  for (const it of items) {
    const kids = filterOutline(it.children, q);
    if (it.title.toLowerCase().includes(needle) || kids.length) out.push({ ...it, children: kids });
  }
  return out;
}

function OutlineList({ items, depth, onGo, current }: {
  items: OutlineItem[]; depth: number; onGo: (page: number) => void; current: number;
}) {
  return (
    <div className={depth ? 'ml-3 border-l border-border/50 pl-2' : ''}>
      {items.map((item, i) => (
        <div key={`${depth}-${i}`} className="py-0.5">
          <button
            className={`text-left text-[12px] leading-snug w-full flex gap-2 rounded px-1 py-0.5 hover:bg-[var(--surface-hover)] ${
              item.page === current ? 'text-accent' : 'text-text/90 hover:text-accent'
            }`}
            onClick={() => item.page && onGo(item.page)}
            disabled={!item.page}
            title={item.page ? `Go to page ${item.page}` : 'No page target'}
          >
            <span className="flex-1">{item.title}</span>
            {item.page && <span className="text-muted tabular-nums text-[11px]">{item.page}</span>}
          </button>
          {item.children.length > 0 && <OutlineList items={item.children} depth={depth + 1} onGo={onGo} current={current} />}
        </div>
      ))}
    </div>
  );
}

/** One lazily rendered thumbnail, drawn in the document's reading mode. */
const Thumb = memo(function Thumb({ pdf, n, mode, current, onGo }: {
  pdf: PdfDoc; n: number; mode: ReadingMode; current: boolean; onGo: (page: number) => void;
}) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [inView, setInView] = useState(false);
  const [drawn, setDrawn] = useState<string | null>(null);

  useEffect(() => {
    const el = buttonRef.current;
    if (!el) return;
    // Leaving view frees the bitmap (the box keeps its size from aspect-ratio), and the
    // thumb redraws when it comes back.
    const io = new IntersectionObserver(([entry]) => {
      setInView(entry.isIntersecting);
      if (!entry.isIntersecting) {
        freeCanvas(canvasRef.current);
        setDrawn(null);
      }
    }, { rootMargin: '600px 0px' });
    io.observe(el);
    return () => {
      io.disconnect();
      freeCanvas(canvasRef.current);
    };
  }, []);

  useEffect(() => {
    if (!inView || drawn === mode) return;
    const token = { cancelled: false, task: null as { cancel: () => void } | null };
    (async () => {
      try {
        const page = await pdf.getPage(n);
        const zoom = 128 / page.getViewport({ scale: 1 }).width;
        const off = await renderPageCanvas(pdf, n, { zoom, mode, dpr: 1.5 }, token);
        const target = canvasRef.current;
        if (!off || !target || token.cancelled) { freeCanvas(off); return; }
        target.width = off.width;
        target.height = off.height;
        target.getContext('2d')?.drawImage(off, 0, 0);
        freeCanvas(off);
        setDrawn(mode);
      } catch { /* skip broken page */ }
    })();
    return () => { token.cancelled = true; try { token.task?.cancel(); } catch { /* done */ } };
  }, [inView, drawn, mode, pdf, n]);

  useEffect(() => {
    if (current) buttonRef.current?.scrollIntoView({ block: 'nearest' });
  }, [current]);

  return (
    <button
      ref={buttonRef}
      className="flex flex-col items-center gap-1 group"
      onClick={() => onGo(n)}
      data-testid={`thumbnail-${n}`}
    >
      <canvas
        ref={canvasRef}
        data-thumb={n}
        className={`w-full rounded border ${current ? 'border-accent ring-1 ring-accent/60' : 'border-border group-hover:border-accent/70'}`}
        style={{ background: PAGE_BG[mode], aspectRatio: '0.707' }}
      />
      <span className={`text-[10px] tabular-nums ${current ? 'text-accent' : 'text-muted group-hover:text-accent'}`}>{n}</span>
    </button>
  );
});

export const OutlinePanel: React.FC = () => {
  const file = useStore((s) => s.files.find((f) => f.id === s.activeId));
  const requestPage = useStore((s) => s.requestPage);
  const [mode, setMode] = useState<Mode | null>(null);
  const [q, setQ] = useState('');
  const [outline, setOutline] = useState<OutlineItem[]>([]);
  const [loading, setLoading] = useState(false);
  // The Viewer loads the document after a tab is shown, so subscribe rather than read once.
  const active = useActivePdf();
  const pdf: PdfDoc | null = file && active.fileId === file.id ? active.pdf : null;

  useEffect(() => {
    setOutline([]);
    setLoading(false);
    if (!pdf) return;
    let cancelled = false;
    setLoading(true);
    getOutline(pdf)
      .then((items) => {
        if (cancelled) return;
        setOutline(items);
        // Books with a table of contents open on it; others on page thumbnails.
        setMode((m) => m ?? (items.length ? 'outline' : 'thumbnails'));
      })
      .catch(() => { if (!cancelled) { setOutline([]); setMode((m) => m ?? 'thumbnails'); } })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [pdf]);

  if (!file) {
    return <div className="text-sm text-muted p-1">Open a PDF to see its outline.</div>;
  }

  const pageCount = pdf?.numPages ?? 0;
  const current = file.page || 1;
  const readMode = readingMode(file.darkMode);

  return (
    <div className="flex flex-col gap-2" data-testid="outline-panel">
      <div className="flex overflow-hidden text-[11px] sticky top-0 z-10 bevel-out" style={{ background: 'var(--surface-1)', borderRadius: 3 }}>
        <button
          className={`flex-1 px-2 py-1 flex items-center justify-center gap-1 ${mode === 'outline' ? 'retro-accent' : 'retro-dim'}`}
          onClick={() => setMode('outline')}
          data-testid="mode-outline"
        >
          <ListIcon className="w-3.5 h-3.5" /> Contents
        </button>
        <button
          className={`flex-1 px-2 py-1 flex items-center justify-center gap-1 border-l border-border ${mode === 'thumbnails' ? 'retro-accent' : 'retro-dim'}`}
          onClick={() => setMode('thumbnails')}
          data-testid="mode-thumbnails"
        >
          <ColumnsIcon className="w-3.5 h-3.5" /> Pages
        </button>
      </div>

      {mode === 'outline' && (
        <div data-testid="outline-list">
          {!pdf && <div className="text-[11px] text-muted">Loading contents…</div>}
          {pdf && loading && <div className="text-[11px] text-muted">Reading contents…</div>}
          {pdf && !loading && outline.length === 0 && (
            <div className="text-[11px] text-muted">This PDF has no table of contents. Use Pages.</div>
          )}
          {outline.length > 0 && (
            <input className="retro-input mb-2" placeholder="Search contents…" value={q} onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Escape') setQ(''); }} data-testid="contents-search" />
          )}
          <OutlineList items={filterOutline(outline, q)} depth={0} onGo={(p) => requestPage(p, true)} current={current} />
        </div>
      )}

      {mode === 'thumbnails' && pdf && (
        <div className="grid grid-cols-2 gap-2" data-testid="thumbnail-grid">
          {Array.from({ length: pageCount }, (_, i) => i + 1).map((n) => (
            <Thumb key={n} pdf={pdf} n={n} mode={readMode} current={n === current} onGo={(p) => requestPage(p, true)} />
          ))}
        </div>
      )}
      {mode === 'thumbnails' && !pdf && <div className="text-[11px] text-muted">Loading pages…</div>}
    </div>
  );
};
