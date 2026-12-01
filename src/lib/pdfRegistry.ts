import { useSyncExternalStore } from 'react';
import type { PdfDoc } from './pdfjs';

/**
 * The Viewer owns the loaded PDF document. Panels that need the same document
 * (outline, thumbnails) read it from here instead of loading it a second time.
 * Components subscribe with useActivePdf(); the snapshot object changes only when
 * the document does, so it is safe to use with useSyncExternalStore.
 */
export interface ActivePdf {
  fileId: string | null;
  pdf: PdfDoc | null;
}

let snapshot: ActivePdf = { fileId: null, pdf: null };
const listeners = new Set<() => void>();

export function setActivePdf(fileId: string | null, pdf: PdfDoc | null): void {
  snapshot = { fileId, pdf };
  listeners.forEach((listener) => listener());
}

export function getActivePdf(): ActivePdf {
  return snapshot;
}

export function subscribeActivePdf(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The active document, re-rendering the caller when the Viewer loads or drops one. */
export function useActivePdf(): ActivePdf {
  return useSyncExternalStore(subscribeActivePdf, getActivePdf, getActivePdf);
}
