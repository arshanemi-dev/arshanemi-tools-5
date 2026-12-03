'use client';

import { useState } from 'react';
import { Plus, Sparkles } from 'lucide-react';
import { AGGREGATE_BUILTIN_NAMES, makeTitleCard } from '@/data/templateSchema';
import { isOurHeader } from '@/lib/profitLoss/headerUsage';
import { DEFAULT_LIST_SORT, matchesQuery, sortItems } from '@/lib/profitLoss/listSort';
import TypeToggle from './TypeToggle';
import FormulaEditor from './FormulaEditor';
import { allHeaderSections } from '@/lib/profitLoss/formulaPicks';
import SectionHead from './SectionHead';
import NameField from './NameField';
import ListSearchSort from './ListSearchSort';
import ColorField from './ColorField';
import TitleCardTable from './TitleCardTable';
import PnlReviewModal from './PnlReviewModal';
import { FullPageButton, SectionViewTabs, sectionBoxClass, useFullPage, useSectionView } from './SectionViewControls';

const FORMATS = ['money', 'int', 'pct', 'text'];

function ValueEditor({ label, value, onChange, refNames, listNames, sections, previewScope, dateNames }) {
  return (
    <div className="rounded-lg border border-divider bg-card p-3">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <span className="text-[13px] font-semibold text-foreground">{label}</span>
        <TypeToggle
          value={value.type}
          onChange={(type) => onChange({ ...value, type })}
          options={['formula', 'number', 'text']}
        />
        <label className="ml-auto flex items-center gap-1 text-[11px] text-muted">
          Format
          <select
            value={value.format || 'money'}
            onChange={(e) => onChange({ ...value, format: e.target.value })}
            className="rounded-md border border-divider bg-background px-1.5 py-0.5 text-[11px] focus:outline-none"
          >
            {FORMATS.map((f) => <option key={f} value={f}>{f}</option>)}
          </select>
        </label>
      </div>
      {value.type === 'formula' ? (
        <FormulaEditor value={value.formula || ''} onChange={(formula) => onChange({ ...value, formula })} refNames={refNames} listNames={listNames} sections={sections} previewScope={previewScope} dateNames={dateNames} />
      ) : (
        <input
          value={value.formula || ''}
          onChange={(e) => onChange({ ...value, formula: e.target.value })}
          placeholder={value.type === 'number' ? 'e.g. 0' : 'text'}
          className="w-full rounded-lg border border-divider bg-background px-2.5 py-1.5 text-[13px] focus:border-accent focus:outline-none"
        />
      )}
    </div>
  );
}

// image 2 · Title Card — one name + two independently-formula'd values (main +
// sub), exactly the KPI card shape the dashboard renders, plus the card's own
// text / background colour (empty = the theme's). A compact list
// (search + Name / Created sort — ListSearchSort) beside the editor for
// whichever card is active; it shares the active card with the sidebar list,
// where rename / delete live. The Current | New tabs before Full Page: New
// is TitleCardTable — every card in one table, edited in place.
export default function TitleCardSection({ draft, activeId: activeIdProp, onActiveId }) {
  const { config, addItem, patchItem } = draft;
  const cards = config.titleCards || [];
  const [localId, setLocalId] = useState(null);
  const activeId = activeIdProp !== undefined ? activeIdProp : localId;
  const setActiveId = onActiveId || setLocalId;
  const active = cards.find((c) => c.id === activeId) || null;
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState(DEFAULT_LIST_SORT);
  const listed = sortItems(cards, sort).filter((c) => matchesQuery(c.name, query));
  const [pane, setPane] = useSectionView('titleCard'); // Current | New
  const [full, setFull] = useFullPage('section-title-card');
  const [pnlOpen, setPnlOpen] = useState(false); // P&L Check — the Title Cards the P&L needs (and the headers they read)

  // The Header List offers Our Headers only; the preview still resolves every
  // header so an older formula referencing a sheet header keeps previewing.
  const refNames = [...(config.headers || []).map((h) => h.name), ...AGGREGATE_BUILTIN_NAMES];
  const listNames = [...(config.headers || []).filter(isOurHeader).map((h) => h.name), ...AGGREGATE_BUILTIN_NAMES];
  const previewScope = Object.fromEntries(refNames.map((n) => [n, 100]));
  const dateNames = (config.headers || []).filter((h) => h.type === 'date').map((h) => h.name);
  const sections = allHeaderSections(config); // the headers in columns, with their ids

  const addCard = () => {
    const item = makeTitleCard(`Title Card ${cards.length + 1}`);
    addItem('titleCards', item);
    setActiveId(item.id);
  };

  return (
    <div id="section-title-card" className={sectionBoxClass(full)}>
      <SectionHead
        title="Title Card"
        desc="A card name plus a main value and a sub value — each its own formula."
        right={(
          <div className="flex flex-wrap items-center gap-2">
            {pane === 'current' && (
              <button type="button" onClick={addCard} className="inline-flex items-center gap-1 rounded-full border border-dashed border-divider-light px-2.5 py-1 text-[12px] font-medium text-action hover:bg-action-soft">
                <Plus size={12} /> Add Title Card
              </button>
            )}
            <button
              type="button"
              onClick={() => setPnlOpen(true)}
              title="Title Cards for the profit & loss: formulas for the ones you have, the new ones it needs, their order in the Overviews — and the headers they read. Nothing changes until you tick and Apply (or Apply all)."
              className="inline-flex items-center gap-1.5 rounded-full border border-accent/50 px-3 py-1 text-[12px] font-semibold text-foreground hover:bg-accent/10"
            >
              <Sparkles size={13} /> P&amp;L Check
            </button>
            <SectionViewTabs value={pane} onChange={setPane} />
            <FullPageButton full={full} onToggle={() => setFull((v) => !v)} />
          </div>
        )}
      />
      {pnlOpen && <PnlReviewModal draft={draft} onClose={() => setPnlOpen(false)} />}
      {pane === 'new' ? (
        <div className={`space-y-3 rounded-xl border border-divider bg-background p-4 ${full ? 'flex min-h-0 flex-1 flex-col' : ''}`}>
          <ListSearchSort query={query} onQuery={setQuery} sort={sort} onSort={setSort} placeholder="Search title cards…" shown={listed.length} total={cards.length} />
          <TitleCardTable draft={draft} query={query} sort={sort} activeId={activeId} onActiveId={setActiveId} full={full} />
        </div>
      ) : (
      <div className={`space-y-3 rounded-xl border border-divider bg-background p-4 ${full ? 'min-h-0 flex-1 overflow-y-auto' : ''}`}>
        <ListSearchSort
          query={query}
          onQuery={setQuery}
          sort={sort}
          onSort={setSort}
          placeholder="Search title cards…"
          shown={listed.length}
          total={cards.length}
        />
        <div className="grid gap-4 lg:grid-cols-[15rem_minmax(0,1fr)]">
          <ul className="max-h-48 space-y-0.5 overflow-y-auto rounded-lg border border-divider p-1 lg:max-h-[28rem] lg:self-start">
            {listed.length === 0 && (
              <li className="px-2 py-4 text-center text-[12px] text-subtle">{cards.length ? 'No title card matches.' : 'No title cards yet — add one.'}</li>
            )}
            {listed.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  onClick={() => setActiveId(c.id)}
                  title={c.name}
                  className={`w-full truncate rounded-md px-2.5 py-1.5 text-left text-[13px] transition-colors ${
                    c.id === activeId ? 'bg-action-soft font-semibold text-foreground' : 'text-muted hover:bg-card-hover hover:text-foreground'
                  }`}
                >
                  {c.name || 'Untitled'}
                </button>
              </li>
            ))}
          </ul>
          <div className="min-w-0 space-y-3">
            {!active ? (
              <p className="py-10 text-center text-sm text-subtle">Pick a title card from the list, or add one.</p>
            ) : (
              <>
                <NameField
                  list={cards}
                  id={active.id}
                  value={active.name}
                  onChange={(name) => patchItem('titleCards', active.id, { name })}
                  placeholder="Enter Title card name"
                  className="w-full max-w-md"
                />
                <div className="space-y-2 rounded-lg border border-divider bg-card p-3">
                  <span className="text-[13px] font-semibold text-foreground">Card colours</span>
                  <ColorField
                    label="Text colour"
                    value={active.textColor || ''}
                    onChange={(textColor) => patchItem('titleCards', active.id, { textColor })}
                    fallback="#111111"
                  />
                  <ColorField
                    label="Background colour"
                    value={active.bgColor || ''}
                    onChange={(bgColor) => patchItem('titleCards', active.id, { bgColor })}
                    fallback="#ffffff"
                  />
                </div>
                <ValueEditor
                  label="Add Main Value"
                  value={active.mainValue}
                  onChange={(v) => patchItem('titleCards', active.id, { mainValue: v })}
                  refNames={refNames}
                  listNames={listNames}
                  sections={sections}
                  previewScope={previewScope}
                  dateNames={dateNames}
                />
                <ValueEditor
                  label="Add Sub Value"
                  value={active.subValue}
                  onChange={(v) => patchItem('titleCards', active.id, { subValue: v })}
                  refNames={refNames}
                  listNames={listNames}
                  sections={sections}
                  previewScope={previewScope}
                  dateNames={dateNames}
                />
              </>
            )}
          </div>
        </div>
      </div>
      )}
    </div>
  );
}
