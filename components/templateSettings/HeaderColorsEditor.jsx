'use client';

import { RotateCcw } from 'lucide-react';
import { HEAD_BG, ROW_TINT, TOTAL_TINT, cellTintStyle, headColors, headerColorOf, sharedColor, totalTints, withAllHeaderColors, withHeaderColor } from '@/lib/profitLoss/headerColors';
import { ColorPick } from './ColorField';

// How light the rows' and the Total row's colour is, as the help text says
// it ("10%", "20%").
const TINT_PCT = Math.round(ROW_TINT * 100);
const TOTAL_PCT = Math.round(TOTAL_TINT * 100);
const Sample = ({ style, title, children }) => (
  <span className="shrink-0 rounded-md border border-divider bg-background px-2 py-1 text-[11px] text-foreground" style={style} title={title}>{children}</span>
);

// A Tab's / Overview Tab's "Header colours" (lib/profitLoss/headerColors.js)
// — one line per column the tab shows: its header as the dashboard shows it
// (the chip — and, with a background of its own, a sample of its rows and of
// its Total cell: the same colour, lighter — ROW_TINT, TOTAL_TINT), then its
// Background and Text colour. On top, "All headers" gives every one of them
// the same colour at once. A colour left empty is
// the theme's (white on the blue band); a background with no text colour
// of its own gets white or black text, whichever reads on it.
// `items` = [{ key, name, note }] (a header id — an Overview's hierarchy
// column is TREE_COL); `colors` = the tab's `headerColors`;
// `onChange(next)` gets the whole map back.

function HeadChip({ name, colors, itemKey, note }) {
  const { bg, text } = headColors(colors, itemKey);
  const tint = cellTintStyle(colors, itemKey); // its rows (ROW_TINT) — only with a background of its own
  const total = totalTints(colors, [itemKey])[itemKey]; // its Total cell (TOTAL_TINT)
  return (
    <span className="flex w-64 shrink-0 items-center gap-1.5">
      <span
        className="min-w-0 truncate rounded-md px-2.5 py-1 text-center text-[12px] font-medium"
        style={{ backgroundColor: bg, color: text }}
        title={name}
      >
        {name}
      </span>
      {tint && <Sample style={total} title={`Its Total cell on the dashboard: the same colour at ${TOTAL_PCT}%`}>total</Sample>}
      {tint && <Sample style={tint} title={`Its rows on the dashboard: the same colour at ${TINT_PCT}%`}>rows</Sample>}
      {note && <span className="shrink-0 text-[10px] font-semibold uppercase tracking-wide text-subtle">{note}</span>}
    </span>
  );
}

const Label = ({ children }) => <span className="text-[11.5px] text-muted">{children}</span>;

export default function HeaderColorsEditor({ items = [], colors = null, onChange }) {
  const current = colors && typeof colors === 'object' ? colors : {};
  const keys = items.map((it) => it.key);
  const coloured = keys.filter((key) => headerColorOf(current, key));

  if (!items.length) {
    return <p className="text-[11.5px] text-subtle">Pick this tab&rsquo;s Headers above — each one then gets its own colour here.</p>;
  }

  const allBg = sharedColor(current, keys, 'bgColor');
  const allText = sharedColor(current, keys, 'textColor');

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-2 border-b border-divider pb-2">
        <span className="w-64 shrink-0 text-[12.5px] font-semibold text-foreground">All headers</span>
        <Label>Background</Label>
        <ColorPick label="All headers background" value={allBg || ''} fallback={HEAD_BG} onChange={(bgColor) => onChange(withAllHeaderColors(current, keys, { bgColor }))} />
        <Label>Text</Label>
        <ColorPick label="All headers text" value={allText || ''} fallback="#ffffff" onChange={(textColor) => onChange(withAllHeaderColors(current, keys, { textColor }))} />
        {(allBg === null || allText === null) && <span className="text-[11px] text-subtle">mixed — picking here sets every one</span>}
        {coloured.length > 0 && (
          <button
            type="button"
            onClick={() => onChange(withAllHeaderColors(current, keys, { bgColor: '', textColor: '' }))}
            title="Every header of this tab back to the theme's colours"
            className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-[12px] text-muted hover:bg-card-hover hover:text-foreground"
          >
            <RotateCcw size={12} /> Default all
          </button>
        )}
      </div>
      {items.map((it) => {
        const own = headerColorOf(current, it.key);
        return (
          <div key={it.key} className="flex flex-wrap items-center gap-2">
            <HeadChip name={it.name} colors={current} itemKey={it.key} note={it.note} />
            <Label>Background</Label>
            <ColorPick label={`${it.name} background`} value={own?.bgColor || ''} fallback={HEAD_BG} onChange={(bgColor) => onChange(withHeaderColor(current, it.key, { bgColor }))} />
            <Label>Text</Label>
            <ColorPick label={`${it.name} text`} value={own?.textColor || ''} fallback={headColors(current, it.key).text} onChange={(textColor) => onChange(withHeaderColor(current, it.key, { textColor }))} />
            {own && (
              <button
                type="button"
                onClick={() => onChange(withHeaderColor(current, it.key, { bgColor: '', textColor: '' }))}
                title="Back to the theme's colours"
                className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-[12px] text-muted hover:bg-card-hover hover:text-foreground"
              >
                <RotateCcw size={12} /> Default
              </button>
            )}
          </div>
        );
      })}
      <p className="pt-1 text-[11px] leading-relaxed text-subtle">
        Empty = the theme&rsquo;s colour (white on blue). With a background and no text colour, the text turns white or black — whichever is easier to read.
        A header with a background colour always gets its rows in the same colour at {TINT_PCT}%, and its Total cell at {TOTAL_PCT}% (the other Total cells stay green).
        Press Save New Version to keep the colours, then make that version Live; change them here any time.
      </p>
    </div>
  );
}
