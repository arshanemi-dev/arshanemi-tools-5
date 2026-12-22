'use client';

import { CalendarDays, Download, Upload, X } from 'lucide-react';
import MarketplacePicker from './MarketplacePicker';
import BrandPicker from './BrandPicker';
import IconButton, { FileIconButton } from './IconButton';
import { ACCEPT } from '@/lib/sheet/readAnyFile';

// Row A (under the tab strip): the data-I/O bar, with the dashboard's
// filters at its end (`filters` — DashboardHeaderBar: Account Names, Date,
// Excel, Ads, PDF, Delete), right-aligned.
// Setup is sequential — Market Place is always chosen (a live template
// auto-selects), then Brand (via the searchable/creatable BrandPicker,
// backed by the user's saved brand list — creating one needs an account:
// `canCreateBrand={false}` asks to log in instead); every file upload button stays
// disabled until a brand is picked or created, since that's what tags the
// upload as "MarketPlace_Brand" — its Account Name (see
// DashboardWorkspace.onUpload). The SKU Cost buttons (download the sheet of
// the fixed cost headers, upload it back filled in) need actual uploaded
// rows to act on, so they unlock separately once `hasData`. Upload buttons
// are generated from config.fileSlots so a template with 3 aux "Header N"
// slots renders exactly the reference's toolbar.
// `showUploads={false}` (a tab other than the "Upload Sheet & Cost" one —
// DashboardWorkspace's uploadTab) leaves just the filters: they're needed
// on every tab. Position (the user's own arrangement) is on the tab strip,
// beside Template (DashboardTabBar).
export default function DashboardToolbar({
  templates,
  activeTemplateId,
  onSelectTemplate,
  brands = [],
  brand,
  onBrandChange,
  onCreateBrand,
  canCreateBrand = true,
  onCreateBrandBlocked,
  // The From Date box (lib/profitLoss/uploadFromDate.js): filled, an
  // upload's rows dated before it aren't added. 'YYYY-MM-DD' or ''.
  fromDate = '',
  onFromDateChange,
  fileSlots = [],
  onUpload,
  onUploadSkuCost,
  onDownloadSkuTemplate,
  hasData,
  busy,
  showUploads = true,
  filters = null,
  // The search box (TableSearchBox) — at the left: after the upload buttons
  // on the upload tab, first on every other tab.
  search = null,
}) {
  const uploadsReady = !!brand;
  // Order files first, then payment / settlement files — each group keeps
  // its Template Settings order (Meesho's is set up Payment File, Order File).
  const isOrderSlot = (slot) => /order/i.test(String(slot?.label ?? ''));
  const slots = [...fileSlots.filter(isOrderSlot), ...fileSlots.filter((s) => !isOrderSlot(s))];
  return (
    <div className="border-b border-divider bg-background">
      <div className="flex w-full flex-wrap items-center gap-2 px-4 py-2.5 sm:px-6 lg:px-10">
        {showUploads && (
          <>
            <MarketplacePicker templates={templates} activeId={activeTemplateId} onChange={onSelectTemplate} />
            <BrandPicker brands={brands} value={brand} onChange={onBrandChange} onCreate={onCreateBrand} canCreate={canCreateBrand} onCreateBlocked={onCreateBrandBlocked} />
            {onFromDateChange && (
              <label
                className={`inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-sm font-medium transition-colors ${
                  fromDate ? 'border-accent bg-accent/5 text-foreground' : 'border-divider-light bg-background text-muted'
                }`}
                title={fromDate ? `Only rows dated ${fromDate} or later are added from the next uploads` : 'Select From Date — rows dated before it are not added when you upload'}
              >
                <CalendarDays size={14} className="shrink-0" />
                <span className="whitespace-nowrap">From Date</span>
                <input
                  type="date"
                  value={fromDate}
                  onChange={(e) => onFromDateChange(e.target.value)}
                  aria-label="Select From Date"
                  className="bg-transparent text-sm text-foreground outline-none"
                />
                {fromDate && (
                  <button type="button" onClick={() => onFromDateChange('')} title="Clear From Date — add every row again" aria-label="Clear From Date" className="text-subtle hover:text-foreground">
                    <X size={13} />
                  </button>
                )}
              </label>
            )}

            <span className="mx-1 h-6 w-px bg-divider" />

            {slots.map((slot) => (
              <FileIconButton
                key={slot.id}
                icon={Upload}
                label={slot.label}
                title={uploadsReady ? `Upload ${slot.label} (${slot.accept || ACCEPT})` : 'Pick or create a brand first'}
                accept={slot.accept || ACCEPT}
                multiple={slot.multiple !== false}
                onFiles={(files) => onUpload(slot.id, files)}
                disabled={busy || !uploadsReady}
              />
            ))}

            <span className="mx-1 h-6 w-px bg-divider" />

            {/* Same look as the file-slot buttons: Upload / Download icon on the action pill. */}
            <FileIconButton
              icon={Upload}
              label="SKU Cost"
              title={hasData ? 'Upload your filled-in SKU Cost sheet — Product Cost, Product GST In, Final Product Cost, Office Expense (Per Order)' : 'Upload a settlement sheet first'}
              accept=".csv,.tsv,.txt,.xlsx,.xls"
              multiple={false}
              onFiles={(f) => onUploadSkuCost(f[0])}
              disabled={busy || !hasData}
            />
            <IconButton
              icon={Download}
              label="SKU Cost"
              tone="action"
              onClick={onDownloadSkuTemplate}
              disabled={busy || !hasData}
              title={hasData ? 'Download the SKU Cost sheet — this marketplace’s SKUs with the costs saved so far; fill it in and upload it back' : 'Upload a settlement sheet first'}
            />
          </>
        )}

        {search && <div className={`flex min-w-[14rem] flex-1 ${showUploads ? 'ml-1' : ''}`}>{search}</div>}

        {filters && <div className="ml-auto flex flex-wrap items-center justify-end gap-2">{filters}</div>}
      </div>
    </div>
  );
}
