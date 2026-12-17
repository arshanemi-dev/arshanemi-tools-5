'use client';

import { ArrowUpRight, FileSpreadsheet, FileText, RotateCcw, Settings } from 'lucide-react';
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
// No Apply button — every change here debounces into effect on its own (see
// DashboardWorkspace's pending -> applied effect); `updating` shows a brief
// "Updating…" hint while that debounce is in flight. Save / History are
// hidden for now (props still flow down from DashboardWorkspace so they're a
// one-line change to bring back). Excel/PDF always export every uploaded row
// regardless of the date filter shown here — see DashboardWorkspace's
// doExport.
export default function DashboardHeaderBar({
  title = 'Dashboard',
  onReset,
  showSetting,
  onOpenSetting,
  companyOptions = [],
  company = 'all',
  onCompanyChange,
  dateRange,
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
      {leadingSlotRef && <div ref={leadingSlotRef} className="contents" />}
      {onDateBasisChange && (
        <div role="radiogroup" aria-label="Dates" className="inline-flex shrink-0 overflow-hidden rounded-full border border-divider bg-card p-0.5 text-[12px] font-medium">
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
                className={`rounded-full px-3 py-1 transition-colors ${on ? 'bg-action text-white shadow-sm' : 'text-muted hover:text-foreground'}`}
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
          className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[#ff0000] px-3 py-1.5 text-[12px] font-medium text-white hover:bg-[#d90000]"
        >
          {quickOpen.label} <ArrowUpRight size={13} />
        </button>
      )}
      {columns && <ColumnsFilter options={columns.options} hidden={columns.hidden} onChange={columns.onChange} />}
      <ValueFilter label="Account Names" allLabel="All Account Names" options={companyOptions} value={company} onChange={onCompanyChange} />
      <DateRangeFilter value={dateRange} onChange={onDateChange} />
      {/* <IconButton icon={RotateCcw} label="Reset" title="Reset filters" tone="ghost" onClick={onReset} /> */}
      <IconButton icon={FileSpreadsheet} label="Excel" title="Download this tab to Excel — an Overview tab gets a sheet per level (only the columns shown)" onClick={onExportExcel} disabled={!hasData || actionsDisabled} />
      <IconButton icon={FileText} label="PDF" title="Download this tab to PDF (only the columns shown)" onClick={onExportPdf} disabled={!hasData || actionsDisabled} />
      {updating && <span className="animate-pulse text-xs font-medium text-muted">Updating…</span>}
    </div>
  );
}
