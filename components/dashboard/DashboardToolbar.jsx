'use client';

import { Download, Upload } from 'lucide-react';
import BrandPicker from './BrandPicker';
import IconButton, { FileIconButton } from './IconButton';
import { ACCEPT } from '@/lib/sheet/readAnyFile';

// Row A (under the tab strip): the data-I/O bar, with the dashboard's
// filters at its end (`filters` — DashboardHeaderBar: Account Names, Date,
// Excel, Ads, PDF, Delete), right-aligned.
// No Market Place is picked: pick (or create) a Brand — the searchable /
// creatable BrandPicker, every brand of every marketplace (creating one
// needs an account: `canCreateBrand={false}` asks to log in instead) — then
// Upload Files: any marketplace's reports, several at once. Each file says
// which marketplace and which of its files it is by its own columns
// (DashboardWorkspace.onUpload — lib/profitLoss/fileTarget.js), and its rows
// are tagged "MarketPlace_Brand" — their Account Name. The upload stays off
// until a brand is picked. The SKU Cost buttons (download the sheet of the
// fixed cost headers, upload it back filled in) need actual uploaded rows to
// act on, so they unlock separately once `hasData`.
// `showUploads={false}` (a tab other than the "Upload Sheet & Cost" one —
// DashboardWorkspace's uploadTab) leaves just the filters: they're needed
// on every tab. Position (the user's own arrangement) is on the tab strip,
// beside Template (DashboardTabBar).
export default function DashboardToolbar({
  brands = [],
  brand,
  onBrandChange,
  onCreateBrand,
  canCreateBrand = true,
  onCreateBrandBlocked,
  onUpload,
  onUploadSkuCost,
  onDownloadSkuTemplate,
  hasData,
  busy,
  showUploads = true,
  filters = null,
}) {
  const uploadsReady = !!brand;
  return (
    <div className="border-b border-divider bg-background">
      <div className="flex w-full flex-wrap items-center gap-2 px-4 py-2.5 sm:px-6 lg:px-10">
        {showUploads && (
          <>
            <BrandPicker brands={brands} value={brand} onChange={onBrandChange} onCreate={onCreateBrand} canCreate={canCreateBrand} onCreateBlocked={onCreateBrandBlocked} />

            <span className="mx-1 h-6 w-px bg-divider" />

            <FileIconButton
              icon={Upload}
              label="Upload Files"
              title={uploadsReady ? `Upload any of your marketplace reports (${ACCEPT}) — several at once; each is matched to its marketplace and file by its own columns` : 'Pick or create a brand first'}
              accept={ACCEPT}
              multiple
              onFiles={(files) => onUpload(files)}
              disabled={busy || !uploadsReady}
            />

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
              title={hasData ? 'Download the SKU Cost sheet — your SKUs (only the account picked in Account Names, when one is) with the costs saved so far; fill it in and upload it back' : 'Upload a settlement sheet first'}
            />
          </>
        )}

        {filters && <div className="ml-auto flex flex-wrap items-center justify-end gap-2">{filters}</div>}
      </div>
    </div>
  );
}
