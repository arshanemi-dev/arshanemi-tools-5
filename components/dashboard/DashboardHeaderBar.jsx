'use client';

import { ArrowUpRight, FileSpreadsheet, FileText, Loader2, RotateCcw, Settings } from 'lucide-react';
import ValueFilter from './ValueFilter';
import ColumnsFilter from './ColumnsFilter';
import DateRangeFilter from './DateRangeFilter';
import IconButton from './IconButton';

// The dashboard's filters and actions, as one inline group — DashboardToolbar
// shows it at the end of its row, after the Market Place / upload controls
// (on every tab): the Columns dropdown (this page's columns, hidden for now
// only — ColumnsFilter), the Account Names filter, Date, Excel and PDF. Saved
// rows are deleted in Position Settings › Orders, not here. The table's page
// limit + Prev/Next sit in its own footer.
//
// No Apply button — a filter picked here goes into effect on its own
// (DashboardWorkspace's pending -> applied effect); Reset puts every filter, the search, the hidden columns and the table's
// own filters / sort back and closes every opened row (DashboardWorkspace
// resetFilters). `updating` shows "Updating…" while the page is worked out. Save / History are
// hidden for now (props still flow down from DashboardWorkspace so they're a
// one-line change to bring back). Excel/PDF always export every uploaded row
// regardless of the date filter shown here — see DashboardWorkspace's
// doExport.
export default function DashboardHeaderBar({
  title = 'Dashboard',
  onReset,
  // Goes up with every Reset — the Date dropdown starts afresh.
  resetCount = 0,
  showSetting,
  onOpenSetting,
  companyOptions = [],
  company = 'all',
  onCompanyChange,
  dateRange,
  // Position Settings › Default Date — no day before it can be picked.
  minFromDate = '',
  onDateChange,
  updating,
  hasData,
  actionsDisabled = false,
  onExportExcel,
  onExportPdf,
  leadingSlotRef = null,
  // { options, hidden, onChange } — the Columns dropdown; null = not shown.
  columns = null,
  // { label, onClick } — the red quick-open button after Open all / Close
  // all (DashboardWorkspace: NEFT Wise Deductions); null = not shown.
  quickOpen = null,
  // Settlement Date Wise (default) / Order Date Wise — resolveTemplate.js
  // rowDateReader; no `onDateBasisChange` = not shown.
  dateBasis = 'settlement',
  onDateBasisChange = null,
}) {
  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      {/* <h1 className="text-2xl font-bold tracking-tight text-foreground">.</h1> */}
      {/* The open tab's own controls go here, before the filters (an Overview
          tab's Open all / Close all — OverviewTab portals them in). */}
      {/* Updating… first, so it is seen at once and the buttons don't move
          when it comes and goes (it keeps its place, just invisible). */}
      <span
        role="status"
        aria-live="polite"
        className={`inline-flex h-9 shrink-0 items-center gap-1.5 text-sm font-medium text-muted ${updating ? '' : 'invisible'}`}
      >
        <Loader2 size={15} className={updating ? 'animate-spin' : ''} /> Updating…
      </span>
      {leadingSlotRef && <div ref={leadingSlotRef} className="contents" />}
      {onDateBasisChange && (
        <div role="radiogroup" aria-label="Dates" className="ui-3d-track inline-flex h-9 shrink-0 items-center gap-0.5 rounded-full border border-divider-light bg-white p-0.5 text-sm font-medium">
          {[
            ['order', 'Order Date Wise', 'Orders by their Order Date; a line with no order (an Ads / NEFT deduction) by its Transaction Duration — a June deduction paid in July stays out of July'],
            ['settlement', 'Settlement Date Wise', 'As before: orders by their Order Date, other lines by the date they were paid'],
          ].map(([value, label, title]) => {
            const on = (dateBasis || 'settlement') === value;
            return (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={on}
                title={title}
                onClick={() => !on && onDateBasisChange(value)}
                className={`h-full whitespace-nowrap rounded-full border border-transparent px-3 ${on ? 'ui-3d-on bg-footer text-white' : 'text-black hover:bg-black/5'}`}
              >
                {label}
              </button>
            );
          })}
        </div>
      )}
      {quickOpen && (
        <button
          type="button"
          onClick={quickOpen.onClick}
          title={`Open the ${quickOpen.label} tab — Back returns here`}
          className="ui-3d-on inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-transparent bg-[rgb(255, 188, 188)] px-3 text-sm font-medium text-black hover:bg-[#f25555]"
        >
          {quickOpen.label} <ArrowUpRight size={15} />
        </button>
      )}
      {columns && <ColumnsFilter options={columns.options} hidden={columns.hidden} onChange={columns.onChange} />}
      <ValueFilter label="Account Names" allLabel="All Account Names" options={companyOptions} value={company} onChange={onCompanyChange} />
      <DateRangeFilter key={resetCount} value={dateRange} onChange={onDateChange} minFrom={minFromDate} />
      <IconButton icon={RotateCcw} label="Reset" title="Clear every filter, the search and sorting, show all columns, and close all opened rows" onClick={onReset} />
      <IconButton icon={FileSpreadsheet} label="Excel" title="Download this tab to Excel — an Overview tab gets a sheet per level (only the columns shown)" onClick={onExportExcel} disabled={!hasData || actionsDisabled} />
      <IconButton icon={FileText} label="PDF" title="Download this tab to PDF (only the columns shown)" onClick={onExportPdf} disabled={!hasData || actionsDisabled} />
    </div>
  );
}
