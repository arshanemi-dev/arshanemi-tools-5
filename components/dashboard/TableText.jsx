'use client';

import { useMemo } from 'react';
import { useTableSearch } from './TableSearchContext';
import { markParts, searchWords } from '@/lib/profitLoss/tableSearch';

// Wrap labels after two words without truncating their values.
// While the dashboard's search box holds words (TableSearchBox), the letters
// that match are marked in a light red — the NEFT button's #ff6b6b. The
// Total row passes `noMark`: its sums aren't search hits.
export default function TableText({ children, noMark = false }) {
  const text = (String(children ?? '').match(/\S+(?:[^\S\n]+\S+)?/g) || []).join('\n');
  const search = useTableSearch();
  const parts = useMemo(() => (noMark ? null : markParts(text, searchWords(search))), [noMark, text, search]);
  return (
    <span className="min-w-0 whitespace-pre-line [overflow-wrap:anywhere]">
      {!parts || parts.length === 1 && !parts[0].hit
        ? text
        : parts.map((p, i) => (p.hit
          ? <mark key={i} className="rounded-[3px] bg-[#ff6b6b]/30 px-px text-inherit shadow-[inset_0_-1px_0_#ff6b6b]">{p.text}</mark>
          : p.text))}
    </span>
  );
}
