'use client';

import { useState } from 'react';
import { ListChecks, Plus } from 'lucide-react';
import { CHART_TYPES, CHART_LABELS, TIME_UNITS, makeGraph } from '@/data/templateSchema';
import { headerPickerOptions } from '@/lib/profitLoss/headerUsage';
import GraphHeadersPage from './GraphHeadersPage';
import GraphPreviewChart from './GraphPreviewChart';
import SectionHead from './SectionHead';
import NameField from './NameField';
import GraphTable from './GraphTable';
import { FullPageButton, SectionViewTabs, sectionBoxClass, useFullPage, useSectionView } from './SectionViewControls';

// image 2 · Graph — Graph Design (the chart type) and Graph Data (what it
// plots) are one entity: name it, pick a chart type, then pick the "Graph
// Header" columns to draw. Pie needs >= 2 headers (one slice each);
// line/bar/area auto-split into one series per header over a shared time
// bucket — no manual per-slice formula, the chart IS the picked headers.
// Rename / delete an item from the sidebar list; this panel edits whichever
// one is active. The Current | New tabs before Full Page: New is GraphTable
// — every graph in one table, edited in place. Current is hidden for now —
// New always shows (SectionViewControls.jsx SHOW_CURRENT_VIEW).
export default function GraphSection({ draft, activeId: activeIdProp, onActiveId }) {
  const { config, addItem, patchItem } = draft;
  const graphs = config.graphs || [];
  const headers = config.headers || [];
  const [localId, setLocalId] = useState(null);
  const activeId = activeIdProp !== undefined ? activeIdProp : localId;
  const setActiveId = onActiveId || setLocalId;
  const active = graphs.find((g) => g.id === activeId) || null;
  const [pane, setPane] = useSectionView('graph'); // Current | New
  const [full, setFull] = useFullPage('section-graph');

  const headerOpts = headerPickerOptions(headers); // every header, sheet columns flagged
  const nameOf = new Map(headerOpts.map((o) => [o.id, o.name]));
  const [picking, setPicking] = useState(false); // the full-page Graph Headers picker
  const isPie = active?.chartType === 'pie';
  const minNeeded = isPie ? 2 : 1;
  const pickedHeaders = (active?.headerIds || []).map((id) => headers.find((h) => h.id === id)).filter(Boolean);

  const addGraph = () => {
    const item = makeGraph(`Graph ${graphs.length + 1}`, 'line');
    addItem('graphs', item);
    setActiveId(item.id);
  };

  return (
    <div id="section-graph" className={sectionBoxClass(full)}>
      <SectionHead
        title="Graph"
        desc="Name a chart, pick its type, then pick the headers it plots — Graph Design and Graph Data in one place."
        right={(
          <div className="flex flex-wrap items-center gap-2">
            {pane === 'current' && (
              <button type="button" onClick={addGraph} className="inline-flex items-center gap-1 rounded-full border border-dashed border-divider-light px-2.5 py-1 text-[12px] font-medium text-action hover:bg-action-soft">
                <Plus size={12} /> Add Graph
              </button>
            )}
            <SectionViewTabs value={pane} onChange={setPane} />
            <FullPageButton full={full} onToggle={() => setFull((v) => !v)} />
          </div>
        )}
      />
      {pane === 'new' ? (
        <div className={`rounded-xl border border-divider bg-background p-4 ${full ? 'flex min-h-0 flex-1 flex-col' : ''}`}>
          <GraphTable draft={draft} activeId={activeId} onActiveId={setActiveId} full={full} />
        </div>
      ) : (
      <div className={`space-y-4 rounded-xl border border-divider bg-background p-4 ${full ? 'min-h-0 flex-1 overflow-y-auto' : ''}`}>
        {!active ? (
          <p className="py-10 text-center text-sm text-subtle">Pick a graph from the list on the left, or add one.</p>
        ) : (
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
              <div className="space-y-4">
                <NameField
                  list={graphs}
                  id={active.id}
                  value={active.name}
                  onChange={(name) => patchItem('graphs', active.id, { name })}
                  placeholder="Enter Graph name"
                  className="w-full max-w-md"
                />

                <div>
                  <div className="mb-1.5 text-[11px] font-medium text-muted">Chart type</div>
                  <div className="inline-flex flex-wrap gap-1 rounded-lg border border-divider bg-card p-0.5">
                    {CHART_TYPES.map((ct) => (
                      <button
                        key={ct}
                        type="button"
                        onClick={() => patchItem('graphs', active.id, { chartType: ct })}
                        className={`rounded-md px-2.5 py-1 text-[12.5px] font-semibold transition-colors ${
                          active.chartType === ct ? 'bg-action text-white shadow-sm' : 'text-subtle hover:text-foreground'
                        }`}
                      >
                        {CHART_LABELS[ct]}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="mb-1.5 flex items-baseline justify-between">
                    <span className="text-[12px] font-semibold text-foreground">Graph Header{isPie ? 's' : ''}</span>
                    <span className="text-[11px] text-subtle">{pickedHeaders.length} picked</span>
                  </div>
                  {/* Picked on a full page like the formula builder (GraphHeadersPage) — here, in order. */}
                  <ol className="flex flex-wrap gap-1">
                    {(active.headerIds || []).map((id, i) => (
                      <li key={id} title={id} className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11.5px] ${nameOf.has(id) ? 'border-link/30 bg-link/10 text-link' : 'border-neg/30 bg-neg/10 text-neg'}`}>
                        <span className="tabular-nums text-subtle">{i + 1}.</span> {nameOf.get(id) || 'missing'}
                      </li>
                    ))}
                    {!(active.headerIds || []).length && <li className="text-[11.5px] text-subtle">None picked yet.</li>}
                  </ol>
                  <button
                    type="button"
                    onClick={() => setPicking(true)}
                    className="mt-1.5 inline-flex items-center gap-1 rounded-full border border-dashed border-divider-light px-2.5 py-1 text-[12px] font-medium text-action hover:bg-action-soft"
                  >
                    <ListChecks size={12} /> Pick headers
                  </button>
                  {picking && (
                    <GraphHeadersPage
                      config={config}
                      title={`Graph Headers — ${active.name || 'graph'}`}
                      chartType={active.chartType}
                      value={active.headerIds || []}
                      onClose={() => setPicking(false)}
                      onDone={(headerIds) => { patchItem('graphs', active.id, { headerIds }); setPicking(false); }}
                    />
                  )}
                  {pickedHeaders.length < minNeeded && (
                    <p className="mt-1.5 text-[11px] text-neg">
                      {isPie ? 'A pie needs at least 2 headers.' : 'Pick at least 1 header.'}
                    </p>
                  )}
                </div>

                {!isPie && (
                  <label className="flex items-center gap-1.5 text-[11px] text-muted">
                    Time bucket
                    <select
                      value={active.timeUnit || 'day'}
                      onChange={(e) => patchItem('graphs', active.id, { timeUnit: e.target.value })}
                      className="rounded-md border border-divider bg-background px-1.5 py-0.5 text-[11px] focus:outline-none"
                    >
                      {TIME_UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
                    </select>
                  </label>
                )}
              </div>

              <div className="rounded-lg border border-divider bg-card p-4">
                <div className="mb-3 flex items-center justify-between">
                  <span className="text-[12px] font-semibold text-foreground">Preview</span>
                  <span className="text-[10.5px] text-subtle">demo data — live on the dashboard</span>
                </div>
                <div className="h-72">
                  <GraphPreviewChart chartType={active.chartType} headers={pickedHeaders} />
                </div>
              </div>
            </div>
          )}
      </div>
      )}
    </div>
  );
}
