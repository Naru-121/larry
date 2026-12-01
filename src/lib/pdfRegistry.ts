import type { PdfDoc } from './pdfjs';

/**
 * The Viewer owns the loaded PDF document. Panels that need the same document
 * (outline, thumbnails) read it from here instead of loading it a second time.
 */
let activePdf: PdfDoc | null = null;
let activeFileId: string | null = null;

export function setActivePdf(fileId: string | null, pdf: PdfDoc | null): void {
  activeFileId = fileId;
  activePdf = pdf;
}

export function getActivePdf(): { fileId: string | null; pdf: PdfDoc | null } {
  return { fileId: activeFileId, pdf: activePdf };
}
