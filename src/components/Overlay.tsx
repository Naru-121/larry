import React, { useState } from 'react';
import { createPortal } from 'react-dom';

/**
 * The element every floating layer renders into. It sits on <body>, outside the zoomed chrome, so a popup
 * positioned from clientX/Y is not multiplied by the UI scale. Its children turn pointer events back on.
 * The #overlay-root rule (position, z-index) lives in index.css.
 */
export function overlayRoot(): HTMLElement {
  let el = document.getElementById('overlay-root');
  if (!el) {
    el = document.createElement('div');
    el.id = 'overlay-root';
    document.body.appendChild(el);
  }
  return el;
}

export const Overlay: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [root] = useState<HTMLElement | null>(() => (typeof document === 'undefined' ? null : overlayRoot()));
  if (!root) return null;
  return createPortal(<div style={{ pointerEvents: 'auto' }}>{children}</div>, root);
};

/**
 * Moves a fixed element so its top-left sits at (x, y), then pulls it back inside the window using its
 * measured size. Call from a layout effect, after the content that sets the size has rendered.
 */
export function clampInWindow(el: HTMLElement, x: number, y: number, pad = 8): void {
  const r = el.getBoundingClientRect();
  const left = Math.max(pad, Math.min(x, window.innerWidth - r.width - pad));
  const top = Math.max(pad, Math.min(y, window.innerHeight - r.height - pad));
  el.style.left = `${left}px`;
  el.style.top = `${top}px`;
}
