import React, { useEffect, useRef, useState } from 'react';
import { useStore } from '../lib/store';
import { usePanelLayout, clampWidth, maxWidth, layoutViewport, uiScale, DEFAULT_WIDTH, MIN_WIDTH, type FloatRect } from '../lib/panelLayout';
import { SidePanel } from './SidePanel';

/**
 * Where the side panel (Contents / Ask) lives: docked left, docked right or floating over the
 * window. App renders one host per slot; only the host whose slot matches the current dock
 * renders the panel, and only while the sidebar is open.
 */
export const PanelHost: React.FC<{ slot: 'left' | 'right' | 'float' }> = ({ slot }) => {
  const loaded = usePanelLayout((s) => s.loaded);
  const dock = usePanelLayout((s) => s.dock);
  const open = useStore((s) => s.sidebarOpen);

  useEffect(() => { void usePanelLayout.getState().load(); }, []);

  if (!loaded || !open || slot !== dock) return null;
  if (dock === 'float') return <FloatingPanel />;
  return <DockedPanel dock={dock} />;
};

const KEY_STEP = 16;

const DockedPanel: React.FC<{ dock: 'left' | 'right' }> = ({ dock }) => {
  const storedWidth = usePanelLayout((s) => s.width);
  // the width while a drag is in progress; committed to the store on release
  const [liveWidth, setLiveWidth] = useState<number | null>(null);
  const [hover, setHover] = useState(false);
  const session = useRef<{ id: number; startX: number; startW: number; scale: number; last: number } | null>(null);
  const frame = useRef(0);

  const width = liveWidth ?? storedWidth;
  const hot = hover || liveWidth !== null;
  // the handle sits on the panel's inner edge: for a right dock, dragging left grows the panel
  const sign = dock === 'right' ? -1 : 1;
  const vw = layoutViewport().w;

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    session.current = { id: e.pointerId, startX: e.clientX, startW: storedWidth, scale: uiScale(), last: storedWidth };
    setLiveWidth(storedWidth);
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const s = session.current;
    if (!s || e.pointerId !== s.id) return;
    s.last = clampWidth(s.startW + (sign * (e.clientX - s.startX)) / s.scale, layoutViewport().w);
    if (!frame.current) {
      frame.current = requestAnimationFrame(() => {
        frame.current = 0;
        setLiveWidth(s.last);
      });
    }
  };

  // pointerup and lostpointercapture both end a drag; whichever comes first commits, the other is a no-op
  const finish = () => {
    const s = session.current;
    if (!s) return;
    session.current = null;
    if (frame.current) { cancelAnimationFrame(frame.current); frame.current = 0; }
    usePanelLayout.getState().setWidth(s.last);
    setLiveWidth(null);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const grow = dock === 'right' ? 'ArrowLeft' : 'ArrowRight';
    const shrink = dock === 'right' ? 'ArrowRight' : 'ArrowLeft';
    let next: number | null = null;
    if (e.key === grow) next = width + KEY_STEP;
    else if (e.key === shrink) next = width - KEY_STEP;
    else if (e.key === 'Home') next = MIN_WIDTH;
    else if (e.key === 'End') next = maxWidth(vw);
    if (next === null) return; // every other key still reaches the app shortcuts
    e.preventDefault();
    e.stopPropagation(); // the arrows resize here instead of turning pages
    usePanelLayout.getState().setWidth(next);
  };

  return (
    // ui-chrome on this outer box only (zoom compounds): its width is in the zoomed element's own px, which is what the drag divides by uiScale() for
    <div className="ui-chrome relative h-full flex-shrink-0 min-w-0" style={{ width }} data-testid={`panel-dock-${dock}`}>
      <SidePanel />
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize panel"
        aria-valuenow={Math.round(width)}
        aria-valuemin={MIN_WIDTH}
        aria-valuemax={Math.round(maxWidth(vw))}
        tabIndex={0}
        title="Drag to resize · double-click to reset"
        data-testid="panel-resize"
        className="absolute top-0 bottom-0 z-10 flex justify-center"
        style={{ ...(dock === 'right' ? { left: 0 } : { right: 0 }), width: 6, cursor: 'col-resize', touchAction: 'none' }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={finish}
        onLostPointerCapture={finish}
        onPointerEnter={() => setHover(true)}
        onPointerLeave={() => setHover(false)}
        onDoubleClick={() => usePanelLayout.getState().setWidth(DEFAULT_WIDTH)}
        onKeyDown={onKeyDown}
      >
        <div style={{ width: 1, height: '100%', background: hot ? 'var(--accent)' : 'var(--border)' }} />
      </div>
    </div>
  );
};

type DragKind = 'move' | 'resize';

const FloatingPanel: React.FC = () => {
  const rect = usePanelLayout((s) => s.float);
  const drag = useRef<{ kind: DragKind; id: number; sx: number; sy: number; start: FloatRect } | null>(null);

  const begin = (kind: DragKind) => (e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    // a click on a title-bar button is not the start of a drag
    if (kind === 'move' && (e.target as HTMLElement).closest('button')) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { kind, id: e.pointerId, sx: e.clientX, sy: e.clientY, start: usePanelLayout.getState().float };
  };

  const move = (e: React.PointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.id) return;
    const s = uiScale();
    const dx = (e.clientX - d.sx) / s;
    const dy = (e.clientY - d.sy) / s;
    const next = d.kind === 'move'
      ? { ...d.start, x: d.start.x + dx, y: d.start.y + dy }
      : { ...d.start, w: d.start.w + dx, h: d.start.h + dy };
    usePanelLayout.getState().setFloat(next); // clamped on every move
  };

  const end = () => { drag.current = null; };

  return (
    <div
      className="ui-chrome fixed retro-panel flex flex-col"
      style={{ left: rect.x, top: rect.y, width: rect.w, height: rect.h, zIndex: 60 }}
      data-testid="float-panel"
      onPointerMove={move}
      onPointerUp={end}
      onLostPointerCapture={end}
    >
      <SidePanel variant="float" dragHandleProps={{ onPointerDown: begin('move') }} />
      <div
        title="Drag to resize"
        aria-hidden
        className="absolute right-0 bottom-0"
        style={{ width: 14, height: 14, cursor: 'nwse-resize', touchAction: 'none', zIndex: 1 }}
        onPointerDown={begin('resize')}
      />
    </div>
  );
};
