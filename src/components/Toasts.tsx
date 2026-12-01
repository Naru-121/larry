import React from 'react';
import { useStore } from '../lib/store';
import { CloseIcon, InfoIcon } from './icons';

export const Toasts: React.FC = () => {
  const toasts = useStore((s) => s.toasts);
  const dismiss = useStore((s) => s.dismissToast);
  if (!toasts.length) return null;

  return (
    <div className="fixed bottom-9 right-4 z-[70] flex flex-col gap-2 max-w-sm" data-testid="toasts">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className="toast flex items-start gap-2 px-3 py-2 text-[12px] retro-panel"
          style={toast.kind === 'error' ? { background: 'var(--danger-bg)', color: 'var(--danger-text)' } : undefined}
          data-testid={`toast-${toast.kind}`}
        >
          <InfoIcon className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" />
          <span className="flex-1 break-words">{toast.message}</span>
          <button className="opacity-60 hover:opacity-100" onClick={() => dismiss(toast.id)} title="Dismiss">
            <CloseIcon className="w-3 h-3" />
          </button>
        </div>
      ))}
    </div>
  );
};
