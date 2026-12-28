'use client';

import { ArrowUpRight } from 'lucide-react';
import ArrangeControl from './ArrangeControl';
import HeaderInfoTip from './HeaderInfoTip';
import { isHexColor } from '@/data/templateSchema';
import { cardStyle } from '@/lib/profitLoss/cardStyle';

// One title card: name + sub value on the top row, big main value below.
// Always the full height of its slot (h-full — the cards of a line all as
// tall as its tallest), the main value on the bottom edge.
// A raised 3D card in its own colour (lib/profitLoss/cardStyle.js — a
// gradient of it, a light top edge, a darker bottom edge, a shadow in its
// colour), with a soft shine over its top half; ₹ prefix for money.
// `textColor` / `bgColor` = the card's own colours from Template Settings
// ('#rrggbb', or nothing for the theme's). They are admin-picked data, so
// they go in `style` (as PlatformBadge's colours do) — no class can hold
// them. With a text colour the name and sub value are that colour — faded
// when it is a light one, full when it is dark;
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
  const ownBg = isHexColor(bgColor);
  const look = cardStyle(bgColor, textColor);
  const colors = { ...look.style, color: ownText ? textColor : undefined };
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
      className={`relative isolate flex h-full flex-col justify-between rounded-2xl border p-2.5 pb-3 text-left transition-transform duration-150 ${ownBg ? '' : 'border-divider'} ${onOpen ? 'cursor-pointer hover:-translate-y-0.5 hover:brightness-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-action' : ''}`}
      style={colors}
    >
      {/* the shine over its top half — under the text, never in the way of a click */}
      <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-1/2 rounded-t-2xl bg-gradient-to-b from-white/25 to-transparent" />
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
        <span className={`inline-flex min-w-0 items-center gap-0.5 text-sm ${ownText ? (look.dark ? 'opacity-80' : '') : 'text-muted'}`}>
          {name}
          {(String(description || '').trim() || formulas.some((f) => String(f.text || '').trim())) && <HeaderInfoTip label={name} text={description} formulas={formulas} onDark={look.dark} />}
          {onOpen && <ArrowUpRight size={14} aria-hidden="true" className="shrink-0 opacity-70" />}
        </span>
        {subDisplay != null&& subDisplay != 0&& subDisplay !== '' && (
          <span className={`text-sm font-medium ${ownText ? (look.dark ? 'opacity-70' : '') : 'text-subtle'}`}>{subDisplay}</span>
        )}
      </div>
      {/* A minus on a coloured card sits on a white chip, so red still reads on a red or green card. */}
      <div className={`text-[1.2rem] font-normal leading-tight tracking-tight [text-shadow:0_1px_1px_rgb(0_0_0/0.12)] ${neg ? (ownBg ? '' : 'text-neg') : ownText ? '' : 'text-foreground'}`}>
        {neg && ownBg
          ? <span className="rounded-lg bg-white/90 px-1.5 text-neg [text-shadow:none]">{prefix}{mainDisplay}</span>
          : <>{prefix}{mainDisplay === '' || mainDisplay == null ? '0' : mainDisplay}</>}
      </div>
    </div>
  );
}
