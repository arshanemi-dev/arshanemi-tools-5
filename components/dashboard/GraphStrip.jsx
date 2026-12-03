'use client';

import TemplateChart from './TemplateChart';
import ArrangeControl from './ArrangeControl';
import HeaderInfoTip from './HeaderInfoTip';
import { HL_BOX, isHighlighted, usePreviewHighlight } from './previewHighlight';

// A tab's graph row. `graphs` = the tab's ordered [{ id, span }]; `series` =
// resolveTemplate().graphSeries keyed by graph id. Hidden entirely when the
// tab defines no graphs.
export default function GraphStrip({ graphs = [], series = {}, editMode = false, arrange }) {
  const hl = usePreviewHighlight();
  const items = graphs.map((g) => ({ ...g, data: series[g.id] })).filter((g) => g.data);
  if (!items.length) return null;

  return (
    <div className="grid grid-cols-1 gap-3 lg:grid-cols-2 xl:grid-cols-3">
      {items.map((g) => (
        <div
          key={g.id}
          data-preview-hl={isHighlighted(hl, 'graph', g.id) || undefined}
          className={`rounded-2xl border border-divider bg-background p-4 ${
            (g.span || 1) >= 2 ? 'lg:col-span-2' : ''
          } ${isHighlighted(hl, 'graph', g.id) ? HL_BOX : ''}`}
        >
          <div className="mb-2 flex items-center justify-between gap-2">
            <h3 className="flex min-w-0 items-center gap-0.5 text-sm font-semibold text-foreground">
              <span className="truncate">{g.data.name}</span>
              {/* the graph's Hover Description (Template Settings › Graph) */}
              {String(g.data.description || '').trim() && <HeaderInfoTip label={g.data.name} text={g.data.description} onDark={false} />}
            </h3>
            <div className="flex shrink-0 items-center gap-1.5">
              <span className="text-[11px] uppercase tracking-wide text-subtle">{g.data.chartType}</span>
              {editMode && (
                <ArrangeControl
                  currentId={g.id}
                  items={arrange?.allItems}
                  hiddenIds={arrange?.hiddenIds}
                  onSwapWith={(targetId) => arrange?.swapWith(g.id, targetId)}
                  onHide={() => arrange?.hide(g.id)}
                />
              )}
            </div>
          </div>
          <div className="h-44">
            <TemplateChart chartType={g.data.chartType} series={g.data.series} />
          </div>
        </div>
      ))}
    </div>
  );
}
