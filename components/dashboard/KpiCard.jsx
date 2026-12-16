'use client';

import { ArrowUpRight } from 'lucide-react';
import ArrangeControl from './ArrangeControl';
import HeaderInfoTip from './HeaderInfoTip';
import { isHexColor } from '@/data/templateSchema';

// One title card: name + sub value on the top row, big main value below.
// Always the full height of its slot (h-full — the cards of a line all as
// tall as its tallest), the main value on the bottom edge.
// Matches the reference — rounded-2xl, hairline border, ₹ prefix for money.
// `textColor` / `bgColor` = the card's own colours from Template Settings
// ('#rrggbb', or nothing for the theme's). They are admin-picked data, so
// they go in `style` (as PlatformBadge's colours do) — no class can hold
// them. With a text colour the name and sub value are that colour, faded;
// a negative main value stays red either way. `description` = the card's
// Hover Description (Template Settings › Title Card) — an ⓘ beside the name,
// which also shows `formulas` ([{ label, text }] — its main and sub value's).
export default function KpiCard({
  name, description = '', formulas = [], mainDisplay, mainRaw, subDisplay, format = 'money', signed = false, textColor, bgColor,
  editMode = false, currentId, items, hiddenIds, onSwapWith, onHide,
  // `onOpen`: the card opens the tab named `opens` (titleCardLinks.js) —
  // the whole card is a button then, with a small arrow by the name.
  opens = '', onOpen = null,
}) {
  const neg = signed && Number(mainRaw) < 0;
  const prefix = format === 'money' ? '₹' : '';
  const ownText = isHexColor(textColor);
  const colors = { color: ownText ? textColor : undefined, backgroundColor: isHexColor(bgColor) ? bgColor : undefined };
  const openProps = onOpen ? {
    role: 'button',
    tabIndex: 0,
    title: `Open ${opens}`,
    // The ⓘ (and any other button inside) keeps its own click.
    onClick: (e) => { if (!e.target.closest?.('button, a')) onOpen(); },
    onKeyDown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen(); } },
  } : {};
  return (
    <div
      {...openProps}
      className={`relative flex h-full flex-col justify-between rounded-2xl border border-divider bg-background p-2 text-left ${onOpen ? 'cursor-pointer transition-shadow hover:shadow-md hover:ring-2 hover:ring-action/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-action' : ''}`}
      style={colors}
    >
      {editMode && (
        <ArrangeControl
          currentId={currentId}
          items={items}
          hiddenIds={hiddenIds}
          onSwapWith={onSwapWith}
          onHide={onHide}
          className="absolute right-2 top-2"
        />
      )}
      <div className={`flex items-start justify-between gap-2 ${editMode ? 'pr-10' : ''}`}>
        <span className={`inline-flex min-w-0 items-center gap-0.5 text-sm ${ownText ? 'opacity-80' : 'text-muted'}`}>
          {name}
          {(String(description || '').trim() || formulas.some((f) => String(f.text || '').trim())) && <HeaderInfoTip label={name} text={description} formulas={formulas} onDark={false} />}
          {onOpen && <ArrowUpRight size={14} aria-hidden="true" className="shrink-0 opacity-70" />}
        </span>
        {subDisplay != null&& subDisplay != 0&& subDisplay !== '' && (
          <span className={`text-sm font-medium ${ownText ? 'opacity-70' : 'text-subtle'}`}>{subDisplay}</span>
        )}
      </div>
      <div className={` text-[1.5rem] font-bold leading-tight tracking-tight ${neg ? 'text-neg' : ownText ? '' : 'text-foreground'}`}>
        {prefix}{mainDisplay === '' || mainDisplay == null ? '0' : mainDisplay}
      </div>
    </div>
  );
}
