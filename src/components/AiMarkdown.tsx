import React from 'react';

interface Props {
  content: string;
  onCite?: (page: number) => void;
}

/** Inline formatting: **bold**, `code`, and [p. N] citations as buttons. */
function renderInline(text: string, onCite?: (page: number) => void, keyBase = ''): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  const pattern = /(\*\*[^*]+\*\*|`[^`]+`|\[p\.\s*\d+\])/g;
  let last = 0;
  let match: RegExpExecArray | null;
  let i = 0;
  while ((match = pattern.exec(text)) !== null) {
    if (match.index > last) out.push(text.slice(last, match.index));
    const token = match[0];
    const key = `${keyBase}-${i++}`;
    if (token.startsWith('**')) {
      out.push(<strong key={key}>{token.slice(2, -2)}</strong>);
    } else if (token.startsWith('`')) {
      out.push(<code key={key}>{token.slice(1, -1)}</code>);
    } else {
      const page = Number(token.replace(/[^\d]/g, ''));
      out.push(
        <button
          key={key}
          type="button"
          className="cite"
          data-testid="citation"
          data-page={page}
          onClick={() => onCite?.(page)}
          title={`Jump to page ${page}`}
        >
          {token}
        </button>,
      );
    }
    last = match.index + token.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

/**
 * Small Markdown renderer for model output. Handles paragraphs, bullet lists,
 * bold, code, and page citations — the subset the assistant prompt asks for.
 * It never injects raw HTML.
 */
export const AiMarkdown: React.FC<Props> = ({ content, onCite }) => {
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  const blocks: React.ReactNode[] = [];
  let list: string[] = [];
  let paragraph: string[] = [];
  let key = 0;

  const flushParagraph = () => {
    if (!paragraph.length) return;
    blocks.push(
      <p key={`p-${key++}`}>{renderInline(paragraph.join(' '), onCite, `p${key}`)}</p>,
    );
    paragraph = [];
  };
  const flushList = () => {
    if (!list.length) return;
    blocks.push(
      <ul key={`u-${key++}`}>
        {list.map((item, i) => (
          <li key={i}>{renderInline(item, onCite, `l${key}-${i}`)}</li>
        ))}
      </ul>,
    );
    list = [];
  };

  for (const raw of lines) {
    const line = raw.trimEnd();
    if (!line.trim()) {
      flushParagraph();
      flushList();
      continue;
    }
    const bullet = /^\s*[-*]\s+(.*)$/.exec(line);
    if (bullet) {
      flushParagraph();
      list.push(bullet[1]);
      continue;
    }
    if (/^\s*\d+[.)]\s+/.test(line)) {
      flushParagraph();
      list.push(line.replace(/^\s*\d+[.)]\s+/, ''));
      continue;
    }
    if (/^#{1,6}\s+/.test(line)) {
      flushParagraph();
      flushList();
      blocks.push(
        <p key={`h-${key++}`} className="font-semibold text-text">
          {renderInline(line.replace(/^#{1,6}\s+/, ''), onCite, `h${key}`)}
        </p>,
      );
      continue;
    }
    flushList();
    paragraph.push(line.trim());
  }
  flushList();
  flushParagraph();

  return <div className="answer text-xs leading-relaxed text-text/90">{blocks}</div>;
};
