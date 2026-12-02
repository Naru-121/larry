import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useStore } from '../lib/store';
import { revealInExplorer } from '../lib/tauri';
import { uiScale } from '../lib/panelLayout';
import { isLinux } from '../types';
import { Overlay, clampInWindow } from './Overlay';

/** Pointer travel (px) before a press becomes a drag. */
const DRAG_THRESHOLD = 4;

interface MenuState { id: string; x: number; y: number }
interface DragState { id: string; dx: number; marker: number | null }

const closeTab = (id: string) => useStore.getState().closeFile(id);

/**
 * Browser-style tabs above the viewer, shown whenever a document is open.
 * Drag to reorder, middle-click or × to close, right-click (or the Menu key) for more.
 */
export const FileTabs: React.FC<{ onReopen: () => void }> = ({ onReopen }) => {
  const files = useStore((s) => s.files);
  const activeId = useStore((s) => s.activeId);
  const closed = useStore((s) => s.closed);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [drag, setDrag] = useState<DragState | null>(null);
  const stripRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  /** Set by a drag so the click that follows its pointerup does not also switch tabs. */
  const justDragged = useRef(false);

  // the menu closes on Escape or on a press outside it; it opens with its first item focused and
  // takes arrow/Home/End keys. Those keys are taken in the capture phase, so they do not also reach
  // Find, read mode or page turns.
  useEffect(() => {
    if (!menu) return;
    const items = () => Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? []);
    items()[0]?.focus();
    const onDown = (e: MouseEvent) => { if (!menuRef.current?.contains(e.target as Node)) setMenu(null); };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setMenu(null);
        stripRef.current?.querySelector<HTMLElement>(`[data-tab-id="${menu.id}"]`)?.focus();
        return;
      }
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Home' && e.key !== 'End') return;
      e.preventDefault();
      e.stopPropagation();
      const list = items();
      if (!list.length) return;
      const cur = list.indexOf(document.activeElement as HTMLButtonElement);
      const next = e.key === 'Home' ? 0
        : e.key === 'End' ? list.length - 1
        : e.key === 'ArrowDown' ? (cur + 1) % list.length
        : (cur <= 0 ? list.length - 1 : cur - 1);
      list[next].focus();
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey, true);
    return () => { window.removeEventListener('mousedown', onDown); window.removeEventListener('keydown', onKey, true); };
  }, [menu]);

  // keep the active tab in view when the strip is narrow
  useEffect(() => {
    stripRef.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [activeId]);

  // clamp the menu inside the window using its measured size (before paint)
  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!menu || !el) return;
    clampInWindow(el, menu.x, menu.y, 4);
  }, [menu]);

  const startDrag = (e: React.PointerEvent<HTMLElement>, id: string, from: number) => {
    if (e.button !== 0) return;
    justDragged.current = false;
    // the strip is zoomed by the UI scale: screen-px pointer deltas become strip px by dividing by it
    const s = uiScale();
    const sx = e.clientX;
    const sy = e.clientY;
    let dragging = false;
    let drop = from;

    const onMove = (ev: PointerEvent) => {
      if (!dragging) {
        if (Math.hypot(ev.clientX - sx, ev.clientY - sy) <= DRAG_THRESHOLD) return;
        dragging = true;
      }
      const strip = stripRef.current;
      if (!strip) return;
      const sr = strip.getBoundingClientRect();
      const others = Array.from(strip.querySelectorAll<HTMLElement>('[data-tab-id]')).filter((el) => el.dataset.tabId !== id);
      // the drop slot is the number of other tabs whose midpoint is left of the pointer
      drop = others.filter((el) => { const r = el.getBoundingClientRect(); return r.left + r.width / 2 < ev.clientX; }).length;
      let marker: number | null = null;
      if (others.length) {
        const ref = drop < others.length ? others[drop].getBoundingClientRect().left : others[others.length - 1].getBoundingClientRect().right;
        // the marker sits inside the scrolling strip: screen px to strip px, then the scroll offset (strip px)
        marker = (ref - sr.left) / s + strip.scrollLeft;
      }
      setDrag({ id, dx: (ev.clientX - sx) / s, marker });
    };

    const onUp = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      if (dragging) {
        justDragged.current = true;
        if (ev.type === 'pointerup' && drop !== from) useStore.getState().moveFile(from, drop);
      }
      setDrag(null);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const openMenuAt = (id: string, x: number, y: number) => setMenu({ id, x, y });

  const onTabKey = (e: React.KeyboardEvent<HTMLButtonElement>, id: string, index: number) => {
    if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
      e.preventDefault();
      e.stopPropagation();
      const r = e.currentTarget.getBoundingClientRect();
      openMenuAt(id, r.left, r.bottom);
      return;
    }
    // Arrows move between tabs. Only the keyboard focuses a tab (a mouse press does not), so after a
    // click the arrows still turn pages. Alt+arrows (back/forward) and other chords pass through.
    if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !e.altKey && !e.ctrlKey && !e.shiftKey && !e.metaKey) {
      // handled here, so the arrows do not also turn pages
      e.preventDefault();
      e.stopPropagation();
      const next = files[index + (e.key === 'ArrowRight' ? 1 : -1)];
      if (!next) return;
      useStore.getState().setActive(next.id);
      stripRef.current?.querySelector<HTMLElement>(`[data-tab-id="${next.id}"]`)?.focus();
    }
  };

  if (!files.length) return null;

  const menuFile = menu ? files.find((f) => f.id === menu.id) : undefined;
  const menuIndex = menuFile ? files.indexOf(menuFile) : -1;
  const menuItem = (label: string, hint: string, run: () => void, disabled = false) => (
    <button role="menuitem" className="retro-row w-full text-left text-[12px]" disabled={disabled}
      style={disabled ? { opacity: 0.4 } : undefined}
      onClick={() => { setMenu(null); if (!disabled) run(); }}>
      <span className="flex-1">{label}</span><span className="retro-dim font-pixel text-[15px]">{hint}</span>
    </button>
  );

  return (
    <>
      <div ref={stripRef} role="tablist" aria-label="Open documents"
        className="ui-chrome relative flex items-end gap-0.5 px-2 pt-1 flex-shrink-0 overflow-x-auto"
        style={{ background: 'var(--surface-0)', borderBottom: '1px solid var(--edge)' }} data-testid="file-tabs">
        {files.map((f, i) => {
          const on = f.id === activeId;
          const dx = drag?.id === f.id ? drag.dx : null;
          return (
            <div key={f.id}
              className={`relative flex items-center gap-1 pl-3 pr-1 h-[26px] max-w-[240px] flex-shrink-0 text-[12px] ${on ? 'bevel-out' : 'retro-dim'}`}
              style={{
                background: on ? 'var(--surface-1)' : 'var(--surface-sunk)',
                borderRadius: '4px 4px 0 0',
                borderBottom: on ? '2px solid var(--accent)' : '2px solid transparent',
                transform: dx != null ? `translateX(${dx}px)` : undefined,
                opacity: dx != null ? 0.8 : undefined,
                zIndex: dx != null ? 2 : undefined,
                transition: dx != null ? 'none' : undefined,
              }}>
              <button role="tab" type="button" aria-selected={on} tabIndex={on ? 0 : -1}
                data-tab-id={f.id} data-testid={`file-tab-${i + 1}`}
                title={i < 9 ? `${f.path}  (Ctrl+${i + 1})` : f.path}
                className="min-w-0 flex-1 truncate text-left cursor-pointer h-full"
                style={{ background: 'transparent' }}
                onPointerDown={(e) => startDrag(e, f.id, i)}
                onClick={() => {
                  if (justDragged.current) { justDragged.current = false; return; }
                  useStore.getState().setActive(f.id);
                }}
                // a mouse press does not focus the tab, so the arrows keep turning pages after a click
                onMouseDown={(e) => { if (e.button === 0) e.preventDefault(); if (e.button === 1) { e.preventDefault(); closeTab(f.id); } }}
                onContextMenu={(e) => { e.preventDefault(); openMenuAt(f.id, e.clientX, e.clientY); }}
                onKeyDown={(e) => onTabKey(e, f.id, i)}>
                <span className="truncate">{f.name}</span>
              </button>
              <button type="button" aria-label={`Close ${f.name}`} title="Close (Ctrl+W)"
                className="retro-dim hover:text-[var(--accent-text)] px-0.5"
                onClick={(e) => { e.stopPropagation(); closeTab(f.id); }}>×</button>
            </div>
          );
        })}
        {drag?.marker != null && (
          <div aria-hidden="true" className="absolute top-1 bottom-1 pointer-events-none" data-testid="tab-drop-marker"
            style={{ left: drag.marker - 1, width: 2, borderRadius: 1, background: 'var(--accent)' }} />
        )}
      </div>

      {menu && menuFile && (
        // outer box: positioned from the click (unzoomed, in the overlay); inner box: the scaled menu
        <Overlay>
          <div ref={menuRef} className="fixed z-[90]" style={{ left: menu.x, top: menu.y }} data-testid="tab-menu-anchor">
            <div role="menu" aria-label={`Tab: ${menuFile.name}`} className="ui-chrome retro-panel pop-in w-[240px] py-1" data-testid="tab-menu">
              {menuItem('Close', 'Ctrl+W', () => closeTab(menuFile.id))}
              {menuItem('Close others', '', () => useStore.getState().closeOthers(menuFile.id), files.length < 2)}
              {menuItem('Close to the right', '', () => useStore.getState().closeToRight(menuFile.id), menuIndex >= files.length - 1)}
              {menuItem('Reopen closed tab', 'Ctrl+Shift+T', onReopen, !closed.length)}
              {menuItem(isLinux() ? 'Show in Files' : 'Show in Explorer', 'Ctrl+Shift+E', () => revealInExplorer(menuFile.path).catch(() => {}))}
            </div>
          </div>
        </Overlay>
      )}
    </>
  );
};
