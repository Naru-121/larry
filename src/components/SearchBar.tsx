import React, { useEffect, useRef } from 'react';
import type { SearchHit } from '../types';
import { ChevronLeft, ChevronRight, CloseIcon, SearchIcon } from './icons';

interface Props {
  hits: SearchHit[];
  index: number;
  query: string;
  searching: boolean;
  onChange: (query: string) => void;
  onNext: () => void;
  onPrev: () => void;
  onSelect: (index: number) => void;
  onClose: () => void;
}

export const SearchBar: React.FC<Props> = ({
  hits, index, query, searching, onChange, onNext, onPrev, onSelect, onClose,
}) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const [showList, setShowList] = React.useState(false);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  return (
    <div className="absolute top-3 right-4 z-40 w-[420px] max-w-[calc(100%-2rem)]">
      <div className="flex items-center gap-1 bg-surface border border-border rounded-lg shadow-xl px-2 py-1.5">
        <SearchIcon className="w-4 h-4 text-muted ml-1" />
        <input
          ref={inputRef}
          data-testid="search-input"
          className="flex-1 bg-transparent outline-none text-sm px-1 text-text placeholder:text-muted"
          placeholder="Search in document…"
          value={query}
          onChange={(e) => { onChange(e.target.value); setShowList(true); }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') { e.preventDefault(); if (e.shiftKey) onPrev(); else onNext(); }
            if (e.key === 'Escape') onClose();
          }}
        />
        <span className="text-xs text-muted whitespace-nowrap px-1" data-testid="search-count">
          {searching ? '…' : hits.length ? `${index + 1}/${hits.length}` : query ? '0/0' : ''}
        </span>
        <button className="btn btn-ghost w-7 h-7 p-0" onClick={onPrev} title="Previous (Shift+Enter)" disabled={!hits.length}>
          <ChevronLeft className="w-4 h-4" />
        </button>
        <button className="btn btn-ghost w-7 h-7 p-0" onClick={onNext} title="Next (Enter)" disabled={!hits.length}>
          <ChevronRight className="w-4 h-4" />
        </button>
        <button className="btn btn-ghost w-7 h-7 p-0" onClick={onClose} title="Close (Esc)">
          <CloseIcon className="w-4 h-4" />
        </button>
      </div>

      {showList && query && (
        <div className="max-h-72 overflow-y-auto mt-1 bg-surface border border-border rounded-lg shadow-xl" data-testid="search-results">
          {hits.length === 0 && !searching && (
            <div className="px-3 py-2 text-xs text-muted">No matches.</div>
          )}
          {hits.map((hit, i) => (
            <button
              key={`${hit.page}-${hit.localIndex}`}
              className={`block w-full text-left px-3 py-1.5 text-xs border-b border-border/40 last:border-0 ${i === index ? 'bg-accent/15 text-text' : 'text-muted hover:bg-surface-hover'}`}
              onClick={() => { onSelect(i); setShowList(false); }}
            >
              <span className="text-accent font-mono mr-2">p. {hit.page}</span>
              <span>{hit.snippet}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
