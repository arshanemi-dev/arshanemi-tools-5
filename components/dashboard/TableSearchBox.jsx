'use client';

import { useEffect, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';

// The dashboard's search box: it searches every value in the open tab's
// table (all shown columns — lib/profitLoss/tableSearch.js), on every tab.
// It searches as you type (after a short pause), at once on Enter or the
// Search button; the × (or Esc) clears it. `value` = the search in effect.
export default function TableSearchBox({ value = '', onChange, disabled = false }) {
  const [text, setText] = useState(value);
  const inputRef = useRef(null);

  // Cleared / changed from outside — show it.
  const [seen, setSeen] = useState(value);
  if (value !== seen) {
    setSeen(value);
    setText(value);
  }

  // Search a moment after typing stops.
  useEffect(() => {
    if (text.trim() === value.trim()) return undefined;
    const t = setTimeout(() => onChange(text.trim()), 350);
    return () => clearTimeout(t);
  }, [text, value, onChange]);

  const clear = () => {
    setText('');
    onChange('');
    inputRef.current?.focus();
  };

  return (
    <form
      role="search"
      onSubmit={(e) => { e.preventDefault(); onChange(text.trim()); }}
      className="flex h-9 w-full min-w-[14rem] max-w-[22rem] shrink items-center gap-1 rounded-full border border-divider-light bg-white pl-3 pr-0.5 text-sm focus-within:border-accent"
    >
      <Search size={15} className="shrink-0 text-black" aria-hidden />
      <input
        ref={inputRef}
        type="text"
        value={text}
        disabled={disabled}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Escape' && text) { e.preventDefault(); clear(); } }}
        placeholder="Search this table…"
        aria-label="Search every value in this table"
        title="Finds rows with these words in any column — on every tab"
        className="min-w-0 flex-1 bg-transparent px-1 text-black outline-none placeholder:text-black/60 disabled:opacity-50"
      />
      {text && (
        <button
          type="button"
          onClick={clear}
          title="Clear the search (Esc)"
          aria-label="Clear the search"
          className="inline-flex size-6 shrink-0 items-center justify-center rounded-full text-black hover:bg-black/10"
        >
          <X size={14} />
        </button>
      )}
      <button
        type="submit"
        disabled={disabled}
        title="Search now (Enter)"
        className="inline-flex h-7 shrink-0 items-center gap-1 rounded-full border border-transparent bg-footer px-3 text-[13px] font-medium text-white hover:bg-action-hover disabled:opacity-45"
      >
        <Search size={13} /> Search
      </button>
    </form>
  );
}
