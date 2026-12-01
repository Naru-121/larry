/**
 * Add/remove highlight marks inside a rendered PDF.js text layer.
 * Mutates text nodes but keeps the layer's geometry intact.
 */

function walkTextNodes(root: HTMLElement): Text[] {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  let node: Node | null;
  while ((node = walker.nextNode())) {
    const text = node.nodeValue ?? '';
    if (text.trim()) nodes.push(node as Text);
  }
  return nodes;
}

function markNode(
  node: Text,
  regex: RegExp,
  className: string,
  activeIndex: number | null,
  counter: { value: number },
  markClass = 'search-hit',
): void {
  const text = node.nodeValue ?? '';
  regex.lastIndex = 0;
  const matches: Array<{ index: number; length: number }> = [];
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    matches.push({ index: match.index, length: match[0].length });
    if (match[0].length === 0) break;
  }
  if (!matches.length) return;

  const parent = node.parentNode;
  if (!parent) return;
  const fragment = document.createDocumentFragment();
  let cursor = 0;
  for (const m of matches) {
    if (m.index > cursor) fragment.appendChild(document.createTextNode(text.slice(cursor, m.index)));
    const mark = document.createElement('mark');
    mark.className = markClass;
    if (activeIndex !== null && counter.value === activeIndex) mark.classList.add('active');
    mark.textContent = text.slice(m.index, m.index + m.length);
    fragment.appendChild(mark);
    counter.value += 1;
    cursor = m.index + m.length;
  }
  if (cursor < text.length) fragment.appendChild(document.createTextNode(text.slice(cursor)));
  parent.replaceChild(fragment, node);
  void className;
}

export function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Returns the number of matches marked. */
export function applySearchMarks(
  container: HTMLElement,
  query: string,
  activeLocalIndex: number | null,
): number {
  if (!query || query.trim().length < 1) return 0;
  const regex = new RegExp(escapeRegExp(query.trim()), 'gi');
  const counter = { value: 0 };
  for (const node of walkTextNodes(container)) {
    markNode(node, regex, 'search-hit', activeLocalIndex, counter);
  }
  return counter.value;
}

/**
 * The word under a screen point inside a text layer (for click-to-define).
 * Uses the browser's caret hit-testing, then grows to word boundaries.
 */
export function wordAtPoint(x: number, y: number, layer: HTMLElement | null): string {
  if (!layer) return '';
  const doc = document as any;
  let node: Node | null = null;
  let offset = 0;
  if (doc.caretRangeFromPoint) {
    const r = doc.caretRangeFromPoint(x, y);
    if (r) { node = r.startContainer; offset = r.startOffset; }
  } else if (doc.caretPositionFromPoint) {
    const p = doc.caretPositionFromPoint(x, y);
    if (p) { node = p.offsetNode; offset = p.offset; }
  }
  if (!node || node.nodeType !== Node.TEXT_NODE || !layer.contains(node)) return '';
  return wordAt(node.nodeValue ?? '', offset);
}

/** The word around character `offset` in `text` (letters, apostrophes, hyphens). */
export function wordAt(text: string, offset: number): string {
  const isW = (c: string) => /[A-Za-z'À-ɏ-]/.test(c);
  let a = Math.min(offset, text.length);
  let b = a;
  if (a > 0 && !isW(text[a] ?? '') && isW(text[a - 1])) a--, b--;
  while (a > 0 && isW(text[a - 1])) a--;
  while (b < text.length && isW(text[b])) b++;
  return text.slice(a, b).replace(/^[-']+|[-']+$/g, '');
}

/** Remove all search/word marks added by applySearchMarks / applyWordHighlight. */
export function clearMarks(container: HTMLElement): void {
  const marks = container.querySelectorAll('mark.search-hit, mark.word-hit');
  if (!marks.length) return;
  const parents = new Set<Node>();
  marks.forEach((mark) => {
    const parent = mark.parentNode;
    if (!parent) return;
    parent.replaceChild(document.createTextNode(mark.textContent ?? ''), mark);
    parents.add(parent);
  });
  parents.forEach((p) => (p as Element).normalize?.());
}
