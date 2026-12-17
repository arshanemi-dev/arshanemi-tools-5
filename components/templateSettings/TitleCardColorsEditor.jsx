'use client';

import { RotateCcw } from 'lucide-react';
import { isHexColor } from '@/data/templateSchema';
import { ColorPick } from './ColorField';

// A Tab's / Overview Tab's "Title Card colours" (asked for on 2026-12-17):
// one line per Title Card the tab shows — the card as the dashboard shows
// it, then its Background and Text colour — and on top "All title cards",
// one colour for every one of them at once. These are the card's own
// colours (card.bgColor / card.textColor, the same as Template Settings ›
// Title Card), so a card shown on more than one tab changes on all of them.
// Saved with the version: Save New Version, then make it Live.
// `cards` = the tab's cards, in its order; `onPatch(cardId, patch)`.

const own = (v) => (isHexColor(v) ? v.toLowerCase() : '');
const Label = ({ children }) => <span className="text-[11.5px] text-muted">{children}</span>;

function CardChip({ card }) {
  const bg = own(card.bgColor);
  const text = own(card.textColor);
  return (
    <span className="flex w-64 shrink-0 items-center">
      <span
        className={`min-w-0 truncate rounded-xl border border-divider bg-background px-2.5 py-1 text-[12px] font-medium ${text ? '' : 'text-foreground'}`}
        style={{ backgroundColor: bg || undefined, color: text || undefined }}
        title={card.name}
      >
        {card.name || card.id}
      </span>
    </span>
  );
}

function ResetButton({ onClick, title, children }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-[12px] text-muted hover:bg-card-hover hover:text-foreground"
    >
      <RotateCcw size={12} /> {children}
    </button>
  );
}

export default function TitleCardColorsEditor({ cards = [], onPatch }) {
  if (!cards.length) {
    return <p className="text-[11.5px] text-subtle">Pick this tab&rsquo;s Title Cards above — each one then gets its own colour here.</p>;
  }
  const shared = (field) => {
    const values = new Set(cards.map((c) => own(c[field])));
    return values.size === 1 ? [...values][0] : null;
  };
  const allBg = shared('bgColor');
  const allText = shared('textColor');
  const setAll = (patch) => cards.forEach((c) => onPatch(c.id, patch));
  const anyOwn = cards.some((c) => own(c.bgColor) || own(c.textColor));

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-2 border-b border-divider pb-2">
        <span className="w-64 shrink-0 text-[12.5px] font-semibold text-foreground">All title cards</span>
        <Label>Background</Label>
        <ColorPick label="All title cards background" value={allBg || ''} fallback="#ffffff" onChange={(bgColor) => setAll({ bgColor })} />
        <Label>Text</Label>
        <ColorPick label="All title cards text" value={allText || ''} fallback="#111827" onChange={(textColor) => setAll({ textColor })} />
        {(allBg === null || allText === null) && <span className="text-[11px] text-subtle">mixed — picking here sets every one</span>}
        {anyOwn && <ResetButton onClick={() => setAll({ bgColor: '', textColor: '' })} title="Every title card of this tab back to the theme's colours">Default all</ResetButton>}
      </div>
      {cards.map((card) => (
        <div key={card.id} className="flex flex-wrap items-center gap-2">
          <CardChip card={card} />
          <Label>Background</Label>
          <ColorPick label={`${card.name} background`} value={own(card.bgColor)} fallback="#ffffff" onChange={(bgColor) => onPatch(card.id, { bgColor })} />
          <Label>Text</Label>
          <ColorPick label={`${card.name} text`} value={own(card.textColor)} fallback="#111827" onChange={(textColor) => onPatch(card.id, { textColor })} />
          {(own(card.bgColor) || own(card.textColor)) && <ResetButton onClick={() => onPatch(card.id, { bgColor: '', textColor: '' })} title="Back to the theme's colours">Default</ResetButton>}
        </div>
      ))}
      <p className="pt-1 text-[11px] leading-relaxed text-subtle">
        Empty = the theme&rsquo;s colour. These are the card&rsquo;s own colours, so a card shown on other tabs changes there too.
        Press Save New Version to keep the colours, then make that version Live.
      </p>
    </div>
  );
}
