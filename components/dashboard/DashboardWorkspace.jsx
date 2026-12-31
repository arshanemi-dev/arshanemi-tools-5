'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import { useLiveTemplates } from '@/lib/profitLoss/useLiveTemplates';
import { readAnyFile } from '@/lib/sheet/readAnyFile';
import { downloadSkuCostTemplate } from '@/lib/sheet/skuCostTemplate';
import { effectiveConfig, readingConfig } from '@/lib/profitLoss/effectiveConfig';
import { isShown } from '@/lib/profitLoss/headerGroups';
import { accountInMarketplace, marketplaceBrands, pickedBrand, userBrands } from '@/lib/profitLoss/brands';
import { clampRangeToMin, rangeForPreset, todayISO } from '@/lib/profitLoss/dateRanges';
import { createCalculationClient } from '@/lib/profitLoss/calculationClient';
import { useCalculation } from '@/lib/profitLoss/useCalculation';
import { rowsFromExtractedPayload } from '@/lib/profitLoss/rowsPayload';
import { loadAllPages } from '@/lib/profitLoss/loadAllPages';
import { cacheUserKey, mergeChanged, readRowCache, writeRowCache } from '@/lib/profitLoss/rowCache';
import { useRowSaver } from '@/lib/profitLoss/useRowSaver';
import { useUploadBilling } from '@/lib/profitLoss/useUploadBilling';
import { chargeSummary } from '@/lib/profitLoss/uploadBilling';
import { nextPaint } from '@/lib/profitLoss/nextPaint';
import { downloadTab } from '@/lib/profitLoss/exportTemplate';
import { tabExportView, tabShownHeaders, transactionsExportView } from '@/lib/profitLoss/exportView';
import { formulaRefs } from '@/lib/profitLoss/formula';
import { listCompanies, saveCompany, listExtractedRows } from '@/lib/profitLoss/apiClient';
import { useDashboardSettings } from '@/lib/profitLoss/useDashboardSettings';
import { applyLayout, emptySection } from '@/lib/profitLoss/layoutSections';
import { stripSectionOf } from '@/lib/profitLoss/positionDraft';
import { partShownIds } from '@/lib/profitLoss/tabParts';
import { myDetailColumns, overviewShownHeaders, tabColumnDefs } from '@/lib/profitLoss/tabColumns';
import { hideableColumns, withoutHidden } from '@/lib/profitLoss/hiddenColumns';
import { meeshoOrderSlots, meeshoUploadRows } from '@/lib/profitLoss/meeshoRules';
import { flipkartUploadRows } from '@/lib/profitLoss/flipkartRules';
import { myntraUploadRows } from '@/lib/profitLoss/myntraRules';
import { marketplaceCostSheet, normalizeSkuCosts, repriceRows, sheetCostChanges, staleAccountCosts, stampSkuCosts } from '@/lib/profitLoss/skuCosts';
import { accountsMarketplace, accountsOnTab } from '@/lib/profitLoss/tabMarketplace';
import { SIZE_KEY, sizeReader } from '@/lib/profitLoss/rowIdentity';
import { DATE_BASIS, readHeaderFromRow, rowValueReader } from '@/lib/profitLoss/resolveTemplate';
import { useSkuCosts } from '@/lib/profitLoss/useSkuCosts';
import { RESERVED_HEADER_IDS } from '@/data/templateSchema';
import { REVIEW_KEY, REVIEW_REASON_KEY, isReviewField } from '@/data/fixedHeaders';
import { formulaUsages } from '@/lib/profitLoss/headerUsage';
import { applyReviewOverrides, patchTransactionRows, reviewOverrideOf, withReviewOverride } from '@/lib/profitLoss/reviewOverrides';
import { unpackRows } from '@/lib/profitLoss/packedRows';
import { SAVED_ROWS_PAGE, savedRowsPager } from '@/lib/profitLoss/savedRowsPages';
import { DEBUG_TOOLS } from '@/lib/debugTools';
import { useToast } from '@/components/admin/Toast';
import { requireLogin } from '@/lib/authGate';
import BillingGateModal from '@/components/billing/BillingGateModal';
import FreeTierLimitModal from '@/components/billing/FreeTierLimitModal';

import DashboardTabBar from './DashboardTabBar';
import DashboardToolbar from './DashboardToolbar';
import DashboardHeaderBar from './DashboardHeaderBar';
import TableSearchBox from './TableSearchBox';
import { TableSearchContext } from './TableSearchContext';
import TabView from './TabView';
import OverviewTab from './OverviewTab';
import DetailsTable from './DetailsTable';
import NoMarketplaces from './NoMarketplaces';
import NoTemplateTabBar from './NoTemplateTabBar';
import TemplatesLoadError from './TemplatesLoadError';
import { orderUploads } from '@/lib/profitLoss/sortUpload';
import UploadProgress, { SavingRowsLine } from './UploadProgress';
import TitleCardDrillBar from './TitleCardDrillBar';
import { TitleCardLinkContext } from './titleCardLink';
import { ShowFormulasContext } from './showFormulas';
import MissingCostNotice from './MissingCostNotice';
const HistoryDrawer = dynamic(() => import('./HistoryDrawer'));
const RulesPage = dynamic(() => import('./RulesPage'));
const MergedCommonHeadersTable = dynamic(() => import('./MergedCommonHeadersTable'));
const NextLevelSheetDebugger = dynamic(() => import('@/components/templateSettings/NextLevelSheetDebugger'));

const DEFAULT_RANGE = { preset: '1m', ...rangeForPreset('1m') }; // the dashboard opens (and Reset returns) to the last 1 month
// The tabs that show no date switch / NEFT button (plainDatesTab, below).
const PLAIN_DATE_TABS = /upload|low settlement|pending settlement|banking/i;
// The Banking tab filters by the day the money was paid (Payment Date),
// not the Order Date — asked for on 2026-12-24 (rowDateReader 'payment').
const PAYMENT_DATE_TABS = /banking/i;
// The picked date range in words for the dashboard's alerts —
// "01/11/2026 – 30/11/2026", "from 01/11/2026", "all dates".
const dmy = (iso) => (/^\d{4}-\d{2}-\d{2}/.test(String(iso || '')) ? String(iso).slice(0, 10).split('-').reverse().join('/') : '');
function rangeText(range) {
  const from = dmy(range?.from);
  const to = dmy(range?.to);
  if (from && to) return from === to ? from : `${from} – ${to}`;
  if (from) return `from ${from}`;
  if (to) return `up to ${to}`;
  return 'all dates';
}
const emptyResolved = { headers: [], tableRows: [], titleCardValues: {}, graphSeries: {}, overviews: {}, aggregate: {}, companyOptions: [], rowCount: 0, platforms: [] };
const EMPTY_ROWS = [];
const NO_COLUMNS = [];
const EMPTY_VIEW = { resolved: emptyResolved, transactionResolved: { headers: [], rows: [], rowCount: 0 } };
// The synthetic `uploads` entry a signed-in user's own previously-saved
// rows (GET /api/profit-loss/rows) land in on load — never a real file
// slot id, so it's easy to tell apart from an actual upload. Must equal
// mergeRows.js RESTORED_SLOT_ID: a new upload of the same item replaces
// these saved copies there (not imported — the merge runs in the worker).
const RESTORED_SLOT_ID = 'restored';
// Sentinel activeTabId for the always-available "Transactions" view (one
// row per Order Id + Transaction Id, see resolveTransactionRows) — never a
// real Tab/Overview Tab id, so it can share the same activeTabId plumbing
// without colliding with anything Template Settings defines.
const TRANSACTIONS_TAB_ID = '__transactions__';

// The tab that owns the toolbar's upload controls (see uploadTab).
const UPLOAD_TAB_NAME = 'upload';
const normTabName = (s) => String(s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
// Saved rows come 1000 at a time (savedRowsPages.js, the hub's own cap) so pulling this user's ENTIRE saved history takes as few round trips
// as possible. No page-count ceiling: every page gets fetched, however many
// there are — Date/Company/Platform narrow the DASHBOARD (resolveTemplate
// below), not what gets loaded, so title cards/graphs/table and the table's
// own sort/search always see the complete dataset.
// How many of those pages are in flight at once, after the first.
const RESTORE_CONCURRENCY = 4;
// Same suffix app/layout.js's metadata title template adds — the browser tab
// follows whichever page (Tab / Overview Tab / Transactions) is open.
const DOC_TITLE_SUFFIX = ' | Barmeto Profit & Loss';

// The Market Place last picked on this device (localStorage) — null when
// none, or no storage (a private window, the server).
const PICKED_MARKETPLACE_KEY = 'pl-picked-marketplace';
function readPickedMarketplace() {
  try {
    return typeof window === 'undefined' ? null : window.localStorage.getItem(PICKED_MARKETPLACE_KEY) || null;
  } catch {
    return null;
  }
}
function rememberPickedMarketplace(id) {
  try {
    if (id) window.localStorage.setItem(PICKED_MARKETPLACE_KEY, String(id));
    else window.localStorage.removeItem(PICKED_MARKETPLACE_KEY);
  } catch { /* no storage — just not remembered */ }
}

export default function DashboardWorkspace({ canManageTemplates = false }) {
  const { addToast } = useToast();
  const router = useRouter();
  const [calculations] = useState(() => createCalculationClient());
  useEffect(() => () => calculations.dispose(), [calculations]);

  // ── templates ───────────────────────────────────────────────────────────
  // Starts empty and stays empty unless a real marketplace template is
  // published — no built-in fallback config, so a fresh install with nothing
  // configured shows "No marketplaces" instead of a fake dashboard.
  // Headers/Title Cards/Graphs/Tabs/Overview Tabs are global (`global`,
  // shared, fetched once) — switching marketplace only changes `templates`'
  // per-marketplace fileSlots/mappings, never the dashboard's shape.
  // Loading them — drawn from the last visit's copy first, then checked
  // against the server — is lib/profitLoss/useLiveTemplates.js. A failed
  // load (hub unreachable / restarting, server error) with no copy to show
  // is its own state there (templatesError) — never treated as "zero
  // marketplaces" — so the page can say why and offer Try again
  // (TemplatesLoadError) instead of "No marketplaces yet".
  const {
    templates, globalConfig, headerGroups, templatesReady, templatesChecked, templatesCurrent, templatesError, retryTemplates,
  } = useLiveTemplates({ addToast });

  // Each SKU's DEFAULT costs ({ [sku]: { cogs, costGst, finalCost,
  // otherExpense } } — lib/profitLoss/skuCosts.js): the live copy, its home
  // in the hub's profit_loss_sku_costs table, and the tables' cost inputs —
  // the four cost headers' own columns on a SKU's row (CostCell), one cost
  // at a time: `onCostChange(sku, field, text)` makes it live at once and
  // saves it as a request of its own. `dirtyCostCells` / `dirtySkuKeys` mark
  // the box and its row light blue ("unsaved") until that cost's own save
  // has landed — signed out that never happens, so the highlight correctly
  // stays on. See lib/profitLoss/useSkuCosts.js.
  const {
    skuCosts, onCostChange, onCostFill, applyCostSheet, adoptLegacyCosts, legacyMoved, dirtyCostCells, dirtySkuKeys,
  } = useSkuCosts({ addToast });

  // ── filters (pending vs applied) ────────────────────────────────────────
  // dateRange is a "getting data" bound — Download PDF/Excel ignores it (see
  // resolveEverything below) but still respects company/platform. All three feed
  // resolveTemplate directly, in-browser (see `resolved` below) —
  // there's no server round-trip left to protect, so nothing here caps how
  // many rows feed the calculation anymore; every saved row is always in
  // play. Column sort/search/pagination of the RESULT stays entirely inside
  // DetailsTable, which never re-fetches or re-resolves anything.
  // The search box over every table (TableSearchBox) — kept when the tab
  // changes, so one search works across all tabs.
  const [tableSearch, setTableSearch] = useState('');
  const [pending, setPending] = useState({ dateRange: DEFAULT_RANGE, company: 'all', platform: 'all', dateBasis: DATE_BASIS.settlement });
  const [applied, setApplied] = useState({ dateRange: DEFAULT_RANGE, company: 'all', platform: 'all', dateBasis: DATE_BASIS.settlement });
  const dirty = JSON.stringify(pending) !== JSON.stringify(applied);

  // No Apply button — what is picked goes into effect on its own after a short
  // pause; resetFilters (below) sets both at once. `applied` is only replaced when something in it really
  // differs — a new object with the same values would recalculate the whole
  // dashboard for nothing.
  const applyFilters = useCallback((next) => setApplied((cur) => (JSON.stringify(cur) === JSON.stringify(next) ? cur : next)), []);
  useEffect(() => {
    const t = setTimeout(() => applyFilters(pending), 500);
    return () => clearTimeout(t);
  }, [pending, applyFilters]);
  // Goes up with every Reset: the open tab is drawn afresh, so its own column
  // filters, sort, page and opened rows are gone too.
  const [resetCount, setResetCount] = useState(0);

  // My Details column ticks (per tab) + the user's own arrangement (tabs /
  // title cards / graphs / columns, shown + in order — set on the Position
  // Settings page, /profit-loss/position-settings) — one per-user settings
  // row, see lib/profitLoss/useDashboardSettings.js.
  const {
    loggedIn, settingsLoaded, reconcile, myColumnsFor,
    layout,
    dropLegacySkuCosts,
    minFromDate,
  } = useDashboardSettings({
    dateRange: pending.dateRange,
    addToast,
    onLoadedPreferences: (p) => {
      // The saved defaultDatePreset is NOT put back: it is just whatever was
      // picked when settings last saved, and it only ever reached the Date
      // button, not the filter applied — the button read "7 Days" over a
      // table of another range. The dashboard always opens on DEFAULT_RANGE.
      // SKU costs used to be saved in this settings row; whatever an account
      // still has there is handed to the costs table's hook, which moves it
      // across (once) and then says so — `legacyMoved`, below.
      adoptLegacyCosts(normalizeSkuCosts(p.skuCosts));
    },
  });
  // The range in effect: the Date filter's, never before this user's
  // Default From Date (Position Settings › Default Date — dateRanges.js
  // clampRangeToMin). Every tab, card, graph, export and saved report uses it.
  const shownRange = useMemo(() => clampRangeToMin(applied.dateRange, minFromDate), [applied.dateRange, minFromDate]);
  useEffect(() => {
    if (legacyMoved) dropLegacySkuCosts();
  }, [legacyMoved, dropLegacySkuCosts]);
  // The marketplaces in the user's own order, without the ones they took
  // off (Position Settings — layout.marketplaces) — what the toolbar's
  // Market Place picker offers; every one of them if none is left.
  const myMarketplaces = useMemo(() => {
    const mine = applyLayout(templates, layout.marketplaces || emptySection());
    return mine.length ? mine : templates;
  }, [templates, layout]);
  const marketplaceIds = useMemo(() => templates.map((t) => t.id), [templates]);

  // The marketplace picked in the toolbar; until one is (or once it's gone
  // from the list) the first one is the active one. Remembered on this
  // device, so a refresh stays on it — it used to go back to the first one,
  // and the rows just uploaded to another were then read the first one's way.
  const [activeTemplateId, setPickedTemplateId] = useState(readPickedMarketplace);
  const setActiveTemplateId = useCallback((id) => {
    setPickedTemplateId(id);
    rememberPickedMarketplace(id);
  }, []);

  const activeMarketplace = useMemo(
    () => myMarketplaces.find((t) => t.id === activeTemplateId) || myMarketplaces[0],
    [myMarketplaces, activeTemplateId],
  );

  // Every header is common to every marketplace; the picked Market Place only
  // decides what an upload WRITES: `writeConfig` = Global Settings + its files
  // and mappings (lib/profitLoss/effectiveConfig.js) — the upload, the file
  // check and the Sheet Debugger. Rows are READ with `config`, the same
  // whichever marketplace is picked: each row by its own marketplace's
  // mappings (readingConfig). Every header carries its Show / Hide switch as
  // `isHidden`: a hidden one is worked out, never a column (headerGroups.js).
  const writeConfig = useMemo(
    () => effectiveConfig(globalConfig, activeMarketplace?.config || (activeMarketplace ? {} : null), headerGroups, activeMarketplace?.id ?? null),
    [globalConfig, activeMarketplace, headerGroups],
  );
  const config = useMemo(() => readingConfig(writeConfig, globalConfig, templates), [writeConfig, globalConfig, templates]);

  // Every tab the template defines, in template order.
  const allTabsSorted = useMemo(
    () => [...(config.tabs || [])].sort((a, b) => (a.order ?? 0) - (b.order ?? 0)),
    [config],
  );

  // Overview tabs each have their own globally-unique id, so they slot into
  // the same activeTabId as a regular Tab — no magic '__overview__' string.
  const allOverviewTabsSorted = useMemo(
    () => [...(config.overviewTabs || [])].sort((a, b) => (a.order ?? 0) - (b.order ?? 0)),
    [config],
  );

  // ── uploads ─────────────────────────────────────────────────────────────
  const [uploads, setUploads] = useState([]); // { id, slotId, fileName, platform, rows }
  const [busy, setBusy] = useState(false);
  const [restorePaging, setRestorePaging] = useState(null);
  // The header bar's spot before its filters (DashboardHeaderBar
  // leadingSlotRef) — an Overview tab puts its Open all / Close all there.
  const [headerLeadSlot, setHeaderLeadSlot] = useState(null);
  const [restoreFetching, setRestoreFetching] = useState(true);
  // Saved rows fetched but not handed to the calculation yet (see
  // addRestoredRows / the flush effect below the view calculation).
  const restoreBuffer = useRef([]);
  const [restoreBuffered, setRestoreBuffered] = useState(0);
  // Still loading saved data: pages being fetched, or fetched ones not shown yet.
  const restoring = restoreFetching || restoreBuffered > 0;
  const [restoreError, setRestoreError] = useState(null);
  const [restoreAttempt, setRestoreAttempt] = useState(0);
  // The most recently uploaded raw File (any slot, or the SKU Cost button) —
  // fed to the embedded SheetDebugger below the toolbar so it always shows
  // the real upload just made, no picker of its own needed there. debugSlotId
  // (null for a SKU Cost upload, which isn't a marketplace file slot) travels
  // WITH that file — SheetDebugger captures it onto that file's own tab the
  // moment the tab is created, not as a single value applied to whichever
  // tab happens to be showing, so uploading a second file to a different
  // slot afterward can't retroactively change what the first file's tab is
  // checked against.
  const [debugFile, setDebugFile] = useState(null);
  const [debugSlotId, setDebugSlotId] = useState(null);

  // Cross-sheet match + merge: keyed off the two reserved global headers
  // (Order Id + Transaction Id), not the platform mapper's own canonical
  // `orderId`. Uploading several files for one marketplace (e.g. a Payment
  // file + an Order file, each mapped to its own headers) is meant to
  // enrich one row per transaction, not produce two disconnected ones — so
  // a row from a DIFFERENT file slot with the same Order Id (and Transaction
  // Id too, when both sheets have one) gets merged into whichever row for
  // that transaction was seen first (mergeCanonicalRows — every mapped
  // header's value carried over from both sheets). Within the SAME file,
  // Order Id alone never merges/collapses anything — one order can
  // legitimately repeat across separate line items in a single sheet, and
  // without a Transaction Id to confirm it there's no safe way to tell that
  // apart from a real duplicate re-upload, so it's always kept as its own
  // row. An identical Order Id + Transaction Id pair from the SAME slot (a
  // literal re-upload of overlapping data) is the one case actually treated
  // as a duplicate and dropped.
  const orderIdHeader = useMemo(
    () => (config.headers || []).find((h) => h.id === RESERVED_HEADER_IDS.orderId) || null,
    [config],
  );
  const transactionIdHeader = useMemo(
    () => (config.headers || []).find((h) => h.id === RESERVED_HEADER_IDS.transactionId) || null,
    [config],
  );
  // The fixed Size header — with the SKU, what keeps rows and prices apart
  // (lib/profitLoss/rowIdentity.js).
  const sizeHeader = useMemo(
    () => (config.headers || []).find((h) => h.fixedKey === SIZE_KEY) || null,
    [config],
  );
  // The full logic (normalized cross-file enrichment, then exact Order Id
  // + Transaction Id match/de-dupe) lives in mergeUploadsAcrossSlots — the
  // Sheet Debugger's "Merged" preview tab runs that exact same function
  // against whatever files are open there, so the two can never disagree.
  const mergeInput = useMemo(
    () => ({ uploads, orderIdHeader, transactionIdHeader, headers: config.headers }),
    [uploads, orderIdHeader, transactionIdHeader, config.headers],
  );
  const merged = useCalculation(calculations, 'merge', mergeInput, EMPTY_ROWS);
  const canonicalRows = useMemo(() => {
    const originals = merged.input?.uploads.flatMap((upload) => upload.rows) || EMPTY_ROWS;
    return merged.value.map((row) => typeof row === 'number' ? originals[row] : row);
  }, [merged.value, merged.input]);
  // Pricing is applied in the calculation worker; these canonical rows stay
  // unmodified for persistence. Untouched rows retain their original identity.

  // Review / Reason picked on the Transactions page this session
  // (onReviewChange — lib/profitLoss/reviewOverrides.js): kept apart from
  // `uploads` so a pick re-merges and re-resolves nothing. `reviewedRows`
  // = the rows with them applied — what is saved, exported and shown on
  // every page but Transactions, which patches its own rows on screen.
  const [reviewOverrides, setReviewOverrides] = useState(() => new Map());
  const reviewedRows = useMemo(
    () => applyReviewOverrides(canonicalRows, reviewOverrides, orderIdHeader, transactionIdHeader),
    [canonicalRows, reviewOverrides, orderIdHeader, transactionIdHeader],
  );
  const reviewHeaders = useMemo(() => ({
    // One switched to a formula shows the formula's result — no pick to patch in.
    review: (config.headers || []).find((h) => h.fixedKey === REVIEW_KEY && isReviewField(h)) || null,
    reason: (config.headers || []).find((h) => h.fixedKey === REVIEW_REASON_KEY && isReviewField(h)) || null,
  }), [config]);
  // A formula that reads Review / Reason has to be worked out again on a
  // pick, even on the Transactions page.
  const reviewInFormulas = useMemo(
    () => [reviewHeaders.review, reviewHeaders.reason].some((h) => h && formulaUsages(config, h).length),
    [config, reviewHeaders],
  );


  // ── brand (toolbar setup step, not a view filter) ───────────────────────
  // Market Place, then Brand — picking/creating one here is what unlocks the
  // file upload buttons and tags every row of the next upload as
  // "MarketPlace_Brand" (Company). Unlike the filters above this takes effect
  // immediately, no Apply needed — it has to be live the moment an upload
  // button is clicked. The brand *list* is this user's accounts (below);
  // which one is currently picked is not saved. A brand is the user's, not a
  // marketplace's: switching marketplace keeps it (lib/profitLoss/brands.js).
  const [selectedBrand, setSelectedBrand] = useState(null);

  // ── view ────────────────────────────────────────────────────────────────
  const [historyOpen, setHistoryOpen] = useState(false);


  // A version that went Live since this user last saved their arrangement:
  // what it added (tabs, title cards, graphs, headers) joins their saved
  // positions and My Details ticks, what it deleted leaves them, and the row
  // is saved (reconcileLayout.js). Only against the version the server says
  // is live — never the last visit's copy.
  useEffect(() => {
    if (settingsLoaded && templatesCurrent && activeMarketplace) reconcile(config, marketplaceIds);
  }, [settingsLoaded, templatesCurrent, activeMarketplace, config, marketplaceIds, reconcile]);

  // Automatic, unmetered per-ROW persistence (Task: "save all my headers
  // data user-wise... one row one json") — distinct from the deliberate,
  // coin-metered Save to History. Whenever the rows change, the ones not stored yet go to the
  // hub in parts; `rowSave` says how far along that is (the upload window
  // and SavingRowsLine show it). Only once something was uploaded this
  // session: what was just fetched back from that same table is stored
  // already (markRowsStored, in addRestoredRows). See useRowSaver.
  // A Review / Reason set on the Transactions page (onReviewChange) changes
  // already-saved rows — those need saving too, upload or not.
  const [reviewEdited, setReviewEdited] = useState(false);
  // A cost edited (repriceOrders, below) re-prices orders already saved — those need saving too.
  const [costEdited, setCostEdited] = useState(false);
  const {
    status: rowSave, retry: retryRowSave, reset: resetRowSave, markStored: markRowsStored,
  } = useRowSaver({
    enabled: loggedIn && !restoring && !restoreError && !merged.pending && !merged.error && (reviewEdited || costEdited || uploads.some((u) => u.slotId !== RESTORED_SLOT_ID)),
    rows: reviewedRows,
    orderIdHeader,
    transactionIdHeader,
    sizeHeader,
  });

  // Coins per new order and per Marketplace + Brand account a month — every
  // upload is counted here and charged by the admin panel (signed in,
  // nothing free), or held to the guest limit (signed out), before any of
  // its rows go onto the dashboard. See lib/profitLoss/useUploadBilling.js.
  const {
    checkUpload, billed: uploadBilled, gate: billingGate, closeGate: closeBillingGate,
    freeLimit, closeFreeLimit,
  } = useUploadBilling({ loggedIn, orderIdHeader, addToast });

  // This user's accounts — Marketplace x Brand ("company") — from the
  // market_place_companies table: the one list, the same one Position
  // Settings › Account Names shows and edits. A brand belongs to the user,
  // not to a marketplace: the Brand picker offers every brand of every
  // marketplace's accounts (each name once), and switching marketplace keeps
  // the brand picked — uploading with it adds that marketplace's account
  // (onUpload › saveCompany). Creating one adds an account for the active
  // marketplace (createBrand). The old preferences.brands list isn't read —
  // it kept showing brands deleted in Account Names.
  const [savedCompanies, setSavedCompanies] = useState([]);
  // true once the list has really loaded — only then may an account missing
  // from it be treated as deleted (SKU Cost download, stale cost cleanup).
  const [companiesLoaded, setCompaniesLoaded] = useState(false);
  useEffect(() => {
    if (!loggedIn) return;
    listCompanies().then(({ ok, data }) => {
      if (ok && Array.isArray(data?.companies)) { setSavedCompanies(data.companies); setCompaniesLoaded(true); }
    });
  }, [loggedIn]);
  const activeMarketplaceName = config.marketplace?.name || activeMarketplace?.marketplaceName || '';
  const effectiveBrands = useMemo(() => userBrands(savedCompanies), [savedCompanies]);
  // This marketplace's own accounts — what "All Companies" lists.
  const accountBrands = useMemo(() => marketplaceBrands(savedCompanies, activeMarketplaceName), [savedCompanies, activeMarketplaceName]);
  // The picked brand, whatever marketplace is active — gone only once it's
  // no longer one of the user's (deleted in Account Names).
  const brand = pickedBrand(selectedBrand, effectiveBrands);
  // "Create" in the Brand picker: a new account for the active marketplace,
  // picked at once — exactly what Account Names' Add Account makes.
  const createBrand = useCallback(async (name) => {
    const trimmed = String(name || '').trim();
    if (!trimmed || !activeMarketplaceName) return;
    const { ok, data } = await saveCompany({ marketplace: activeMarketplaceName, brand: trimmed });
    if (!ok || !data?.company) { addToast(data?.error || 'Could not add that brand', 'error'); return; }
    setSavedCompanies((prev) => [...prev.filter((c) => c.id !== data.company.id), data.company]);
    setSelectedBrand(data.company.brand);
  }, [activeMarketplaceName, addToast]);

  // Every previously-saved row (GET /api/profit-loss/rows) for this user —
  // ALL of it, every page, auto-loaded on load before any fresh upload. No
  // page-count ceiling: Date/Company/Platform are scoping filters that
  // resolveTemplate applies AFTER everything is already in memory (see
  // `resolved` below), not a way to limit what gets fetched — narrowing them
  // changes what's shown, never what's loaded. It becomes just another
  // `uploads` entry (RESTORED_SLOT_ID) feeding the exact same canonicalRows
  // pipeline a real file would. Loading EVERY page (not just one) matters
  // specifically for the table's own per-column sort/search and for title
  // cards/graphs: all of that is local, in-browser computation over
  // whatever's already in canonicalRows — it only ever looked "wrong" once
  // rows started living in the database instead of entirely in memory,
  // because it was silently computing off just the one loaded page. Sorted
  // newest-saved-first by the API; covers every company for this user, not
  // just the active marketplace.
  // How the pages are fetched and added (page 1 at once, the rest a few at a
  // time, in order) is lib/profitLoss/loadAllPages.js.
  //
  // Progressive: fetched rows wait in `restoreBuffer` and go on screen one
  // batch at a time — the next batch only once the merge + view calculation
  // of the previous one has finished (flushRestoredRows, below). Handing every
  // page straight over restarted the calculation on each one and threw the
  // unfinished result away, so nothing showed until the very last page.
  const addRestoredRows = useCallback((rows) => {
    markRowsStored(rows); // they came from the hub — nothing to save back
    const buffer = restoreBuffer.current;
    for (const row of rows) buffer.push(row);
    setRestoreBuffered(buffer.length);
  }, [markRowsStored]);
  const flushRestoredRows = useCallback(() => {
    const rows = restoreBuffer.current;
    if (!rows.length) return;
    restoreBuffer.current = [];
    setRestoreBuffered(0);
    setUploads((prev) => (prev.some((u) => u.slotId === RESTORED_SLOT_ID)
      ? prev.map((u) => (u.slotId === RESTORED_SLOT_ID ? { ...u, rows: u.rows.concat(rows) } : u))
      : [...prev, { id: 'restored', slotId: RESTORED_SLOT_ID, fileName: 'Saved from your account', platform: 'restored', rows }]));
  }, []);
  useEffect(() => {
    if (!loggedIn) {
      Promise.resolve().then(() => setRestoreFetching(false));
      return;
    }
    let cancelled = false;
    const controller = new AbortController();
    // One page as the API sends it (raw — kept as-is for the device cache).
    const fetchRawPage = (since) => savedRowsPager({
      list: (ask) => listExtractedRows({ ...ask, signal: controller.signal, since }),
      stopped: () => cancelled,
    });
    // Every page (of everything, or of what changed `since`) → the raw rows,
    // or null when a page failed. `onPart` sees each batch as it lands.
    const downloadRaw = async (since, onPart = null) => {
      const raw = [];
      let totalAll = null;
      const fetchPage = fetchRawPage(since);
      const result = await loadAllPages({
        fetchPage: async (page) => {
          const data = await fetchPage(page);
          if (data && page === 1 && Number.isInteger(data.totalAll)) totalAll = data.totalAll;
          return data;
        },
        onRows: (rows) => { for (const r of rows) raw.push(r); onPart?.(rows); },
        onProgress: since ? () => {} : setRestorePaging,
        cancelled: () => cancelled,
        concurrency: RESTORE_CONCURRENCY,
      });
      return result.complete ? { raw, totalAll } : null;
    };
    // The restored rows swapped for `rows` in one go (the copy shown first,
    // then the synced list) — no blank screen in between.
    const replaceRestored = (rows) => {
      markRowsStored(rows);
      restoreBuffer.current = [];
      setRestoreBuffered(0);
      setUploads((prev) => [
        ...prev.filter((u) => u.slotId !== RESTORED_SLOT_ID),
        ...(rows.length ? [{ id: 'restored', slotId: RESTORED_SLOT_ID, fileName: 'Saved from your account', platform: 'restored', rows }] : []),
      ]);
    };
    (async () => {
      setRestoreFetching(true);
      setRestoreError(null);
      setRestorePaging(null);
      restoreBuffer.current = [];
      setRestoreBuffered(0);
      setUploads((prev) => prev.filter((upload) => upload.slotId !== RESTORED_SLOT_ID));
      const userKey = cacheUserKey();
      try {
        // 1. The device copy (lib/profitLoss/rowCache.js), on screen at once.
        const cached = await readRowCache(userKey);
        if (cancelled) return;
        if (cached?.rows.length && cached.syncedAt) {
          replaceRestored(rowsFromExtractedPayload(cached.rows));
          setRestorePaging({ page: 1, totalPages: 1, totalCount: cached.rows.length });
          // 2. Only what was saved since — a minute's overlap so a save on
          // another server clock isn't missed (a row seen twice is one row).
          const since = new Date(Date.parse(cached.syncedAt) - 60_000).toISOString();
          const changed = await downloadRaw(since);
          if (cancelled) return;
          if (changed) {
            const merged = mergeChanged(cached.rows, changed.raw);
            // Same count as the server → nothing was deleted elsewhere.
            if (changed.totalAll == null || merged.length === changed.totalAll) {
              if (changed.raw.length) replaceRestored(rowsFromExtractedPayload(merged));
              setRestorePaging({ page: 1, totalPages: 1, totalCount: merged.length });
              writeRowCache(userKey, merged);
              return;
            }
          }
          // 3. Rows deleted on another device (or the check failed): the
          // whole list again — the copy stays on screen until it's here.
          const full = await downloadRaw(null);
          if (cancelled) return;
          if (!full) { setRestoreError('Saved data could not be refreshed. Retry to get complete totals and enable uploads and exports.'); return; }
          replaceRestored(rowsFromExtractedPayload(full.raw));
          writeRowCache(userKey, full.raw);
          return;
        }
        // No copy yet: everything, shown batch by batch as it lands, then
        // kept on the device for the next visit.
        const full = await downloadRaw(null, (rows) => addRestoredRows(rowsFromExtractedPayload(rows)));
        if (cancelled) return;
        if (!full) { setRestoreError('Some saved rows could not be loaded. Retry to get complete totals and enable uploads and exports.'); return; }
        writeRowCache(userKey, full.raw);
      } catch {
        if (!cancelled) setRestoreError('Saved data could not be loaded. Retry before uploading or exporting.');
      } finally {
        if (!cancelled) setRestoreFetching(false);
      }
    })();
    return () => { cancelled = true; controller.abort(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loggedIn, restoreAttempt]);

  // The tab strip — Tabs and Overview Tabs in ONE list, in the user's own
  // order and without the ones they took off (Position Settings —
  // layout.strip, or a row saved while they were two lists:
  // positionDraft.js stripSectionOf). The version's own order: Tabs first.
  const visibleStrip = useMemo(
    () => applyLayout([...allTabsSorted, ...allOverviewTabsSorted], stripSectionOf(layout, allTabsSorted, allOverviewTabsSorted)),
    [allTabsSorted, allOverviewTabsSorted, layout],
  );
  const overviewIds = useMemo(() => new Set(allOverviewTabsSorted.map((o) => o.id)), [allOverviewTabsSorted]);
  const visibleTabs = useMemo(() => visibleStrip.filter((t) => !overviewIds.has(t.id)), [visibleStrip, overviewIds]);
  const visibleOverviewTabs = useMemo(() => visibleStrip.filter((t) => overviewIds.has(t.id)), [visibleStrip, overviewIds]);

  // The tab the user last picked; the *actual* active tab is derived from it so
  // switching templates (or hiding the current tab in edit mode) can't leave a
  // dangling id (no setState-in-effect).
  const [preferredTabId, setPreferredTabId] = useState(null);
  // A Title Card that opens a tab (titleCardLinks.js), clicked: { cardId,
  // name, tabId, fromTabId, main, sub, format, signed } — that tab is open
  // with the tab strip hidden, under a bar with the card and a Back button.
  // Its tab may be one the strip doesn't show. Gone (its tab deleted) → off.
  const [drill, setDrill] = useState(null);
  // The Rules page (tab strip › Rules): how every filter, tab and header
  // works. It stands in place of the open tab, which stays the active one —
  // its live check (rulesCheck.js) is worked out for that tab.
  const [rulesOpen, setRulesOpen] = useState(false);
  const drillTab = useMemo(
    () => (drill ? [...(config.tabs || []), ...(config.overviewTabs || [])].find((t) => t.id === drill.tabId) || null : null),
    [drill, config.tabs, config.overviewTabs],
  );
  const activeTabId = useMemo(() => {
    if (drillTab) return drillTab.id;
    if (preferredTabId === TRANSACTIONS_TAB_ID) return TRANSACTIONS_TAB_ID;
    if (visibleTabs.some((t) => t.id === preferredTabId)) return preferredTabId;
    if (visibleOverviewTabs.some((o) => o.id === preferredTabId)) return preferredTabId;
    return visibleStrip[0]?.id ?? null;
  }, [drillTab, preferredTabId, visibleTabs, visibleOverviewTabs, visibleStrip]);
  const showTransactions = activeTabId === TRANSACTIONS_TAB_ID;
  // On a marketplace's tab only its own accounts count: the Account Names
  // filter lists just those, and an account picked elsewhere that isn't one of
  // them doesn't empty the tab (tabMarketplace.js).
  const accountsMp = useMemo(() => accountsMarketplace(config, activeTabId), [config, activeTabId]);
  // The header bar's Columns dropdown: the columns hidden for now on the open
  // page (lib/profitLoss/hiddenColumns.js). Never saved — opening another
  // page, and coming back, shows every column again.
  const [hiddenCols, setHiddenCols] = useState({ page: activeTabId, ids: NO_COLUMNS });
  if (hiddenCols.page !== activeTabId) setHiddenCols({ page: activeTabId, ids: NO_COLUMNS });
  const hiddenColumnIds = hiddenCols.page === activeTabId ? hiddenCols.ids : NO_COLUMNS;
  const setHiddenColumnIds = useCallback((ids) => setHiddenCols({ page: activeTabId, ids: ids.length ? ids : NO_COLUMNS }), [activeTabId]);

  // A (visible) Tab / Overview Tab named "Upload Sheet & Cost" — compared in
  // lower case, extra spaces ignored — becomes the home of the toolbar's
  // upload controls (Market Place, Brand, the file uploads, SKU Cost): shown
  // only while that tab is open. Without such a tab they show everywhere.
  // The toolbar itself — with the filters at its end — is on every tab.
  const uploadTab = useMemo(
    () => visibleStrip.find((t) => normTabName(t.name).includes(UPLOAD_TAB_NAME)) || null,
    [visibleStrip],
  );

  // ── resolve (in the calculation worker) ────────────────────────────────
  // Preserve the full dataset and the existing formula/filter semantics, but
  // compute only the active tab's outputs. useCalculation discards obsolete
  // results after a filter change. Failed work is visible and blocks exports;
  // it must never silently turn financial results into zeros.
  //
  // Which headers each Overview tab shows — its My Details ticks, else its
  // own picks (overviewShownHeaders). resolveTemplate builds an overview's
  // tree for exactly these, so this is an input of `resolved` — held as a
  // string, so ticking a column on some OTHER tab (a new myColumnsFor, the
  // same ids here) doesn't recompute the whole dashboard.
  const overviewHeaderKey = useMemo(() => JSON.stringify(Object.fromEntries(
    (config.overviewTabs || []).map((ov) => [ov.id, overviewShownHeaders(ov, config.headers || [], myColumnsFor(ov.id, ov.headerIds || [], false)).map((h) => h.id)]),
  )), [config, myColumnsFor]);
  const overviewHeaderIds = useMemo(() => JSON.parse(overviewHeaderKey), [overviewHeaderKey]);

  // How the open normal tab's rows are told apart: SKU + Size, plus the id
  // columns the tab SHOWS — its Transaction-Id (else its Order-Id) when it
  // shows one. A tab showing neither has one row per SKU + Size, its orders
  // added up (resolveTemplate.js rowKeyIds). Held as a string — only a change
  // in those two columns recomputes.
  //
  // And which headers it works out: the columns it shows (its key column, its
  // arranged columns, My Details ticks), its own picks and ticks (a column
  // switched on in edit mode is there at once), and what its Total row
  // formulas read — resolveTransactionRows `tableHeaderIds` adds what those
  // read in turn. A normal tab used to work out every header for every row.
  const tableKey = useMemo(() => {
    const tab = (config.tabs || []).find((t) => t.id === activeTabId);
    if (!tab) return '';
    const headers = config.headers || [];
    const ticks = myColumnsFor(tab.id, tab.headerIds || []);
    // (Account Name is always part of a row's identity — rowIdentity.js.)
    const shown = new Set(tabShownHeaders({ tab, headers, config, layout, myColumns: ticks }).map((h) => h.id));
    const names = headers.map((h) => h.name);
    const byName = new Map(headers.map((h) => [String(h.name).trim().toLowerCase(), h.id]));
    const ruleReads = Object.values(tab.totals || {})
      .flatMap((r) => (r?.mode === 'formula' ? formulaRefs(r.formula, names) : []))
      .map((n) => byName.get(String(n).trim().toLowerCase()))
      .filter(Boolean);
    const rowKeyIds = [
      shown.has(RESERVED_HEADER_IDS.transactionId) && 'txn',
      shown.has(RESERVED_HEADER_IDS.orderId) && 'order',
    ].filter(Boolean);
    return JSON.stringify({
      rowKeyIds: rowKeyIds.length ? rowKeyIds : ['none'],
      ids: [...new Set([...shown, ...(tab.headerIds || []), ...(ticks || []), ...ruleReads])].sort(),
    });
  }, [config, layout, activeTabId, myColumnsFor]);
  const tableView = useMemo(() => (tableKey ? JSON.parse(tableKey) : null), [tableKey]);

  // Tabs with no date switch and no NEFT Wise Deductions button (asked for
  // on 2026-12-18 — by name, like the NEFT button finds its tab): Upload,
  // (Claim &) Low Settlement, Pending Settlement, Banking. They always work
  // Settlement Date Wise — a switch they don't show never changes them.
  const activeTabName = useMemo(() => {
    const tab = [...(config.tabs || []), ...(config.overviewTabs || [])].find((t) => t.id === activeTabId);
    return String(tab?.name || '');
  }, [config.tabs, config.overviewTabs, activeTabId]);
  const plainDatesTab = !!activeTabName && PLAIN_DATE_TABS.test(activeTabName);
  const paymentDatesTab = !!activeTabName && PAYMENT_DATE_TABS.test(activeTabName);

  // Meesho's Order File button ids — its Upload tab lines come from those
  // rows only (meeshoRules.js). Held as a string: only a change recomputes.
  const meeshoOrderSlotKey = useMemo(() => meeshoOrderSlots(templates).join('\u0000'), [templates]);
  const meeshoUpload = useMemo(
    () => (uploadTab && activeTabId === uploadTab.id ? { orderSlots: meeshoOrderSlotKey ? meeshoOrderSlotKey.split('\u0000') : [] } : null),
    [uploadTab, activeTabId, meeshoOrderSlotKey],
  );
  const viewOptions = useMemo(() => ({
    dateFrom: shownRange.from,
    dateTo: shownRange.to,
    platform: applied.platform,
    company: accountsOnTab(applied.company, accountsMp),
    // Settlement / Order Date Wise (resolveTemplate.js rowDateReader).
    dateBasis: paymentDatesTab ? DATE_BASIS.payment : plainDatesTab ? DATE_BASIS.settlement : applied.dateBasis,
    overviewHeaderIds,
    rowKeyIds: tableView ? tableView.rowKeyIds : [],
    // The open normal tab's headers — only they are worked out for its rows.
    tableHeaderIds: tableView ? tableView.ids : null,
    // The Upload tab: Meesho lines from Order File rows with a Size only.
    meeshoUpload,
    // Meesho's Order File buttons — which status is the Order File's, for
    // its Lost orders (meeshoRules.js Rules 2 and 3), on every tab.
    meeshoOrderSlots: meeshoOrderSlotKey ? meeshoOrderSlotKey.split('\u0000') : [],
  }), [applied, shownRange, overviewHeaderIds, tableView, plainDatesTab, paymentDatesTab, accountsMp, meeshoUpload, meeshoOrderSlotKey]);
  // The Title Cards / Graphs the open tab shows — its own plus any the user
  // added on Position Settings (tabParts.js) — the only ones worked out.
  // Held as a string so an unrelated layout change doesn't recompute.
  const partsKey = useMemo(() => {
    const tab = [...(config.tabs || []), ...(config.overviewTabs || [])].find((t) => t.id === activeTabId);
    return tab ? JSON.stringify({ titleCards: partShownIds(tab, config, layout, 'titleCards'), graphs: partShownIds(tab, config, layout, 'graphs') }) : '';
  }, [config, layout, activeTabId]);
  const viewParts = useMemo(() => (partsKey ? JSON.parse(partsKey) : null), [partsKey]);
  const viewInput = useMemo(() => ({
    // Transactions shows a Review pick by patching its own rows (below), so
    // the pick doesn't make it resolve everything again.
    config, rows: showTransactions && !reviewInFormulas ? canonicalRows : reviewedRows, skuCosts, options: viewOptions,
    activeTabId, parts: viewParts, transactions: showTransactions, rules: rulesOpen && canManageTemplates,
  }), [config, canonicalRows, reviewedRows, reviewInFormulas, skuCosts, viewOptions, activeTabId, viewParts, showTransactions, rulesOpen, canManageTemplates]);
  const computed = useCalculation(calculations, 'view', viewInput, EMPTY_VIEW, !merged.pending && !merged.error);
  const { resolved } = computed.value;
  // Above the table: orders with no Product Cost.
  const costNotice = <MissingCostNotice info={computed.value.costInfo || null} />;
  // The worker sends Transactions back column by column (packedRows.js).
  const transactionResolved = useMemo(() => unpackRows(computed.value.transactionResolved), [computed.value]);
  // The Transactions rows with this session's Review picks swapped in.
  const transactionRows = useMemo(() => patchTransactionRows(transactionResolved.rows, reviewOverrides, {
    orderId: RESERVED_HEADER_IDS.orderId,
    txnId: RESERVED_HEADER_IDS.transactionId,
    review: reviewHeaders.review?.id,
    reason: reviewHeaders.reason?.id,
  }), [transactionResolved, reviewOverrides, reviewHeaders]);
  // The Transactions table's columns — every header not switched to Hidden.
  const transactionHeaders = useMemo(() => (transactionResolved.headers || []).filter(isShown), [transactionResolved]);
  const calculating = merged.pending || computed.pending;
  // Hand the saved rows over: the first batch at once (the page is never
  // empty while the rest downloads), then everything else in ONE go when the
  // download has finished. Putting each batch on screen as it landed made the
  // whole dashboard work itself out again for every batch — about twice the
  // work of doing it once, for a big history.
  const savedOnScreen = uploads.some((u) => u.slotId === RESTORED_SLOT_ID);
  useEffect(() => {
    // (A failed merge never lets the view run — don't wait on it forever.)
    if (!restoreBuffered || merged.pending || (computed.pending && !merged.error)) return;
    if (restoreFetching && savedOnScreen) return; // the rest waits for the download to finish
    Promise.resolve().then(flushRestoredRows);
  }, [restoreBuffered, merged.pending, merged.error, computed.pending, flushRestoredRows, restoreFetching, savedOnScreen]);
  // Saved rows on screen so far (for the loading bar).
  const restoredShown = useMemo(() => uploads.find((u) => u.slotId === RESTORED_SLOT_ID)?.rows.length || 0, [uploads]);
  // Saved data streaming in — shown right above the open tab's table header
  // (TabView / OverviewTab `aboveTable`, Transactions inline). What's on
  // screen already works; the bar shows rows on screen (solid) and rows
  // downloaded (faint).
  const savedLoadingBar = (() => {
    if (!restoring || restoreError) return null;
    const total = restorePaging?.totalCount || 0;
    const fetched = total ? Math.min(Math.round((restorePaging.page / (restorePaging.totalPages || 1)) * total), total) : 0;
    const pct = (n) => (total ? Math.min(100, Math.round((n / total) * 100)) : 0);
    const fmt = (n) => n.toLocaleString('en-IN');
    return (
      <div role="status" aria-live="polite" className="shrink-0 overflow-hidden rounded-lg bg-action-soft text-[13px] text-action">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 px-3 py-1.5">
          <Loader2 size={14} className="shrink-0 animate-spin" />
          <span className="font-medium">
            {!total
              ? 'Fetching your saved data…'
              : restoredShown
                ? `Fetching data — showing ${fmt(restoredShown)} of ${fmt(total)} rows`
                : `Fetching data — preparing the first ${fmt(Math.min(SAVED_ROWS_PAGE, total))} of ${fmt(total)} rows…`}
          </span>
          {total > 0 && restoredShown > 0 && (
            <span className="text-[12px] opacity-80">· title cards and totals update once every row is in</span>
          )}
          {total > 0 && <span className="ml-auto text-[12px] font-semibold tabular-nums">{pct(restoredShown)}%</span>}
        </div>
        {total > 0 && (
          <div className="relative h-1 w-full bg-action/15">
            <div className="absolute inset-y-0 left-0 bg-action/35 transition-[width] duration-300" style={{ width: `${pct(fetched)}%` }} />
            <div className="absolute inset-y-0 left-0 bg-action transition-[width] duration-300" style={{ width: `${pct(restoredShown)}%` }} />
          </div>
        )}
      </div>
    );
  })();
  const calculationError = merged.error || computed.error;
  const [exporting, setExporting] = useState(false);

  // Export resolves ALL tabs and all dates explicitly. A single active view
  // is deliberately incomplete for export, even when its date filter is empty.
  const resolveEverything = useCallback(() => calculations.run('export', {
    config, rows: reviewedRows, skuCosts,
    options: { ...viewOptions, dateFrom: minFromDate || null, dateTo: null }, // every row — from the Default From Date on
    transactions: !!orderIdHeader,
  }), [calculations, config, reviewedRows, skuCosts, viewOptions, orderIdHeader, minFromDate]);

  // A table row's own transactions — opening a "+N more" cell (DetailsTable)
  // shows them under it, one row each, worked out in the worker on demand
  // with the same filters as the table.
  // A row's own transactions ("+N more" opened). Rows asked for in the same
  // moment — a whole page opening by itself — go to the worker as ONE
  // 'childrenMany' job instead of a job per row.
  const childBatch = useRef(null);
  const loadRowChildren = useCallback((groupKey) => new Promise((resolve, reject) => {
    if (!childBatch.current) {
      const batch = { waiting: new Map() };
      childBatch.current = batch;
      queueMicrotask(() => {
        childBatch.current = null;
        const groupKeys = [...batch.waiting.keys()];
        calculations.run('childrenMany', { config, rows: reviewedRows, skuCosts, options: viewOptions, groupKeys }).then(
          (byKey) => batch.waiting.forEach((ends, key) => ends.forEach((e) => e.resolve(unpackRows(byKey[key]).rows))),
          (error) => batch.waiting.forEach((ends) => ends.forEach((e) => e.reject(error))),
        );
      });
    }
    const key = String(groupKey);
    const ends = childBatch.current.waiting.get(key) || [];
    ends.push({ resolve, reject });
    childBatch.current.waiting.set(key, ends);
  }), [calculations, config, reviewedRows, skuCosts, viewOptions]);

  const hasData = uploads.length > 0;

  // "All Companies" always lists every saved account of the active
  // marketplace as "MarketPlace_Brand" — not just the ones with uploaded rows
  // yet (a brand with no account on it isn't one of them) — plus
  // any company tag already present in the data (belt-and-braces in case a
  // row was tagged with a brand no longer in the saved list). On a
  // marketplace's tab: that marketplace's accounts only.
  const companyOptions = useMemo(() => {
    if (accountsMp) {
      const own = marketplaceBrands(savedCompanies, accountsMp.name).map((b) => `${accountsMp.name}_${b}`);
      const inData = (resolved.companyOptions || []).filter((c) => accountInMarketplace(c, accountsMp.name));
      return [...new Set([...own, ...inData])].sort();
    }
    const marketplaceName = config.marketplace?.name || 'Marketplace';
    const fromBrands = accountBrands.map((b) => `${marketplaceName}_${b}`);
    return [...new Set([...fromBrands, ...(resolved.companyOptions || [])])].sort();
  }, [accountBrands, config, resolved.companyOptions, accountsMp, savedCompanies]);

  // Right after an upload: if NONE of its rows fall inside the date filter
  // in effect (settlement exports are usually older than the default 7
  // days), switch the filter to the uploaded rows' own date span so the
  // dashboard shows what was just loaded — and say so. A filter that
  // already shows some of them is left alone.
  const fitDateRangeTo = useCallback((rows) => {
    const all = rows.map((r) => r.orderDate).filter(Boolean).sort();
    // Days before the Default From Date are never shown — they can't be fitted to.
    const dates = minFromDate ? all.filter((d) => d >= minFromDate) : all;
    if (!dates.length) {
      if (all.length) addToast(`The uploaded rows are dated before your Default From Date (${minFromDate}) — saved, but not shown. Change it in Position Settings › Default Date.`);
      return;
    }
    const { from, to } = shownRange;
    if (dates.some((d) => (!from || d >= from) && (!to || d <= to))) return;
    const today = todayISO();
    const range = { preset: 'custom', from: dates[0] > today ? today : dates[0], to: dates[dates.length - 1] > today ? today : dates[dates.length - 1] };
    setPending((s) => ({ ...s, dateRange: range }));
    setApplied((s) => ({ ...s, dateRange: range }));
    addToast(`Date filter set to ${range.from} → ${range.to} to show the uploaded rows`);
  }, [shownRange, minFromDate, addToast]);

  // ── ingest ──────────────────────────────────────────────────────────────
  // Every upload is checked against the slot's saved headers (extracted in
  // Template Settings when its sample sheet was mapped) before it's parsed —
  // a sheet missing a column the template uses (mapped) is rejected with an error
  // instead of silently producing a table with holes in it.
  //
  // Any number of files of any type, on any button: each goes to its own type
  // (lib/profitLoss/sortUpload.js), and all of them are added in one go — so
  // they are joined first, then saved once. `uploadStage.report` lists what
  // was added, what was not and why, and files picked twice.
  //
  // Parsing and calculation run in the worker while the upload reports progress
  // in a progress window (UploadProgress): `uploadStage` is the step it is
  // on, set — and painted (nextPaint) — BEFORE each piece of work starts.
  // The last step, saving the rows to the account in parts, is useRowSaver's
  // (`rowSave`); the rows are on the dashboard by then, so the window can be
  // hidden while it runs.
  const [uploadStage, setUploadStage] = useState(null); // { step: 'reading' | 'adding' | 'saving' | 'done', fileIndex, fileCount, fileName, rows, hidden }
  const onUpload = useCallback(async (slotId, files) => {
    if (restoring || restoreError || merged.pending || merged.error) { addToast('Wait for your saved data to finish loading, or retry the failed load', 'error'); return; }
    if (!brand) { addToast('Pick or create a brand first', 'error'); return; }
    // The file slots + mappings on screen may still be the last visit's copy
    // (useLiveTemplates) — a sheet isn't read against them until the server
    // has confirmed they're current.
    if (!templatesChecked) { addToast('Still checking the marketplace setup — try again in a moment', 'error'); return; }
    setBusy(true);
    resetRowSave(); // the window's last step must be THIS upload's save, not the one before
    setUploadStage({ step: 'reading', fileIndex: 0, fileCount: files.length, fileName: files[0]?.name || '', rows: 0 });
    await nextPaint();
    let landed = false;
    let stopped = false; // the coins were refused — that alert says why
    let report = null;
    try {
      const slots = writeConfig.fileSlots || [];
      const others = templates.filter((t) => t.id !== activeMarketplace?.id).map((t) => ({ name: t.marketplaceName || t.config?.marketplace?.name || t.name, slots: t.config?.fileSlots || [] }));
      const marketplaceName = config.marketplace?.name || 'Marketplace';
      const tag = { brand, company: `${marketplaceName}_${brand}` };
      // Record this Marketplace x Brand combo in the backend the moment it's
      // actually used — fire-and-forget, never blocks the upload; a brand
      // already-known to this table just gets its updated_at bumped.
      // Added to the list here too, so its costs are never taken for a
      // deleted account's (staleAccountCosts).
      if (loggedIn) {
        saveCompany({ marketplace: marketplaceName, brand })
          .then(({ ok, data }) => { if (ok && data?.company) setSavedCompanies((prev) => [...prev.filter((c) => c.id !== data.company.id), data.company]); })
          .catch(() => {});
      }
      const many = files.length > 1;
      const read = []; // files that fit, each with its own type
      const refused = []; // { name, why }
      const repeated = []; // the very same file picked twice
      const prints = new Set();
      for (const [fileIndex, file] of [...files].entries()) {
        if (fileIndex) {
          setUploadStage((s) => s && { ...s, fileIndex, fileName: file.name });
          await nextPaint();
        }
        let res;
        try {
          // PDF.js already uses its own worker; only the mapping goes to ours.
          const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
          res = await calculations.run('sortUpload', {
            file: isPdf ? null : file, workbook: isPdf ? await readAnyFile(file, null) : null, fileName: file.name,
            slots, clickedId: slotId, config: writeConfig, tag, others,
          });
        } catch (error) {
          res = { ok: false, why: `Could not be read (${error.message})` };
        }
        if (!res.ok) {
          refused.push({ name: file.name, why: res.why });
          if (!many) addToast(`${file.name}: ${res.why}`, 'error');
          continue;
        }
        if (res.print && prints.has(res.print)) { repeated.push(file.name); continue; }
        if (res.print) prints.add(res.print);
        setDebugFile(file);
        setDebugSlotId(res.slotId);
        read.push({ ...res, name: file.name, modified: file.lastModified || 0 });
      }
      const added = [];
      for (const f of orderUploads(read, slots)) {
        const fileId = crypto.randomUUID();
        for (const part of f.parts) {
          // Every row is added — no date filter at upload.
          const partRows = part.rows;
          if (!partRows?.length) continue;
          added.push({
            id: `${fileId}:${part.sheetName}`,
            slotId: f.slotId,
            // one merge source per sheet — sheets of one file match by Order Id like separate files
            mergeKey: f.parts.length > 1 ? `${f.slotId}::${part.sheetName}` : f.slotId,
            fileName: f.parts.length > 1 ? `${f.name} › ${part.sheetName}` : f.name,
            platform: part.platform,
            rows: partRows,
          });
        }
      }
      const typeName = (id) => { const slot = slots.find((s) => s.id === id); return slot?.label || slot?.name || 'File'; };
      const hasRows = (f) => f.parts.some((x) => x.rows?.length);
      report = many ? {
        total: files.length,
        types: slots.map((s) => ({ name: typeName(s.id), count: read.filter((f) => f.slotId === s.id && hasRows(f)).length })).filter((t) => t.count),
        refused,
        noOrder: read.filter((f) => !hasRows(f)).map((f) => ({ name: f.name, why: f.note })),
        repeated,
      } : null;
      if (!many && read.length && read[0].slotId !== slotId && slotId) addToast(`${read[0].name} is a ${typeName(read[0].slotId)} — added there`);
      if (!many && read.length && !hasRows(read[0])) addToast(`${read[0].name}: ${read[0].note}`, 'error');
      setUploadStage((s) => s && { ...s, report });
      if (added.length) {
        // Refused (not enough coins, past the guest limit) → its alert says
        // why and nothing from this upload is added.
        const newRows = added.flatMap((a) => a.rows);
        if (uploadBilled) {
          setUploadStage((s) => s && { ...s, step: 'charging', rows: newRows.length });
          await nextPaint();
        }
        const billing = await checkUpload({
          rows: newRows, existingRows: canonicalRows, savedCompanies: savedCompanies.map((c) => c.company), company: tag.company,
        });
        if (!billing.ok) { stopped = true; return; }
        const coinsUsed = billing.charge?.coins || 0;
        if (billing.charge) setUploadStage((s) => s && { ...s, charged: chargeSummary(billing.charge) });
        // The price an order is uploaded at: its SKU's default costs as they
        // stand right now are written onto the new rows — and onto the older
        // rows of those same SKUs that had no price yet (stampSkuCosts). A
        // cost edited later prices them again (repriceOrders).
        const skus = new Set(added.flatMap((a) => a.rows.map((r) => r.sku)));
        const readSize = sizeReader(sizeHeader, readHeaderFromRow); // priced by SKU + Size
        const priced = added.map((a) => ({ ...a, rows: stampSkuCosts(a.rows, skuCosts, null, readSize) }));
        const fresh = priced.flatMap((a) => a.rows);
        // The worker merges and calculates the new rows after they are queued.
        setUploadStage((s) => s && { ...s, step: 'adding', rows: fresh.length });
        await nextPaint();
        setUploads((prev) => [
          ...prev.map((u) => {
            const rows = stampSkuCosts(u.rows, skuCosts, skus, readSize);
            return rows === u.rows ? u : { ...u, rows };
          }),
          ...priced,
        ]);
        const sheets = added.length > files.length ? ` from ${added.length} sheets` : '';
        const coins = coinsUsed ? ` · ${coinsUsed} coin${coinsUsed === 1 ? '' : 's'} used` : '';
        addToast(fresh.length ? `Loaded ${fresh.length} rows${sheets}${coins}` : 'File loaded but no rows matched — check the sheet', fresh.length ? 'success' : 'error');
        fitDateRangeTo(fresh);
        landed = fresh.length > 0;
      }
    } finally {
      setBusy(false);
      // Rows went in: on to saving them (signed in), else that's it. Nothing
      // went in (every file was turned down — the toasts say why): no window.
      // Many files and none fitted: the window stays and says why.
      setUploadStage((s) => (s && landed ? { ...s, step: loggedIn ? 'saving' : 'done' } : s && report && !stopped ? { ...s, step: 'none' } : null));
    }
  }, [addToast, config, writeConfig, templates, activeMarketplace, brand, loggedIn, fitDateRangeTo, templatesChecked, skuCosts, resetRowSave, calculations, restoring, restoreError, merged.pending, merged.error, uploadBilled, checkUpload, canonicalRows, savedCompanies, sizeHeader]);

  // The window closes by itself a moment after its last step is done — a
  // failed save keeps it open (it offers Try again), and so does one still
  // running.
  // Many files: it stays until closed, so its list can be read (unless hidden).
  const keepWindow = !!uploadStage?.report && !uploadStage.hidden;
  const uploadDone = uploadStage?.step === 'done' || (uploadStage?.step === 'saving' && rowSave?.phase === 'saved');
  useEffect(() => {
    if (!uploadDone || keepWindow) return undefined;
    const t = setTimeout(() => setUploadStage(null), 1400);
    return () => clearTimeout(t);
  }, [uploadDone, keepWindow]);

  // A cost edited — typed in a box, filled down, or brought by an uploaded
  // SKU Cost sheet (`edit` = { before, after } from useSkuCosts, undefined
  // when nothing changed): the orders already on the dashboard that it
  // covers take it at once (skuCosts.js repriceRows), so Product Cost, Final
  // Product Cost and every P&L figure are worked out again — an order used
  // to keep the price it was uploaded at whatever the box said. Those orders
  // are saved again with their new price (costEdited → useRowSaver). An
  // order with a more exact price of its own (its size's, its account's)
  // keeps it.
  const repriceOrders = useCallback((edit) => {
    if (!edit) return;
    const readSize = sizeReader(sizeHeader, readHeaderFromRow); // priced by SKU + Size, as at upload
    setUploads((prev) => {
      let changed = false;
      const next = prev.map((u) => {
        const rows = repriceRows(u.rows, edit.before, edit.after, readSize);
        if (rows === u.rows) return u;
        changed = true;
        return { ...u, rows };
      });
      return changed ? next : prev;
    });
    setCostEdited(true);
  }, [sizeHeader]);
  const onCostEdit = useCallback((sku, field, text) => repriceOrders(onCostChange(sku, field, text)), [onCostChange, repriceOrders]);
  // `all` = the Apply all button: every row, so wait until they're all here —
  // and say what was done, most of those rows being on other pages.
  const onCostFillEdit = useCallback((field, skus, text, { all = false } = {}) => {
    if (all && (restoring || restoreError)) { addToast('Your saved data is still loading — use Apply all once it finishes', 'error'); return; }
    repriceOrders(onCostFill(field, skus, text));
    if (all) addToast(`${String(text).trim()} applied to all ${skus.length} row${skus.length === 1 ? '' : 's'}`);
  }, [onCostFill, repriceOrders, restoring, restoreError, addToast]);

  // Costs still saved for an account that is gone (deleted before deleting
  // an account took its costs along) are deleted once both lists are here —
  // skuCosts.js staleAccountCosts. An empty account list deletes nothing.
  useEffect(() => {
    // Wait for the saved rows too: an account that still has orders here
    // (one just uploaded, before its account row is back) keeps its costs.
    if (!companiesLoaded || restoring || restoreError || !savedCompanies.length) return;
    const inRows = new Set(canonicalRows.map((r) => String(r?.company ?? '').trim()).filter(Boolean));
    const stale = staleAccountCosts(skuCosts, [...savedCompanies.map((c) => c.company), ...inRows]);
    if (Object.keys(stale).length) repriceOrders(applyCostSheet(stale));
  }, [companiesLoaded, savedCompanies, skuCosts, applyCostSheet, repriceOrders, restoring, restoreError, canonicalRows]);

  const onUploadSkuCost = useCallback(async (file) => {
    if (!file) return;
    setDebugFile(file);
    setDebugSlotId(null); // not a marketplace file slot — nothing to match against
    setBusy(true);
    try {
      const { costs, fields, count, unread } = await calculations.run('skuCosts', { file });
      if (!fields.length) { addToast('No SKU cost columns found — the sheet needs a SKU column and the cost columns from Download SKU Cost', 'error'); return; }
      // Laid over what's already there, not swapped for it: a SKU the sheet
      // doesn't list keeps its costs, an emptied cell clears that one cost.
      // Saved for a signed-in user, the same as a typed cost — and the
      // orders those costs cover are priced again (repriceOrders).
      // Only what the sheet really changes (sheetCostChanges): a row left
      // showing the price it already uses saves nothing.
      const changes = sheetCostChanges(costs, skuCosts);
      const changed = Object.keys(changes).length;
      repriceOrders(applyCostSheet(changes));
      const skipped = unread ? ` · ${unread} cell${unread === 1 ? ' isn’t a number' : 's aren’t numbers'} — left as before` : '';
      if (changed) addToast(`Prices changed for ${changed} row${changed === 1 ? '' : 's'}${skipped}`, 'success');
      else addToast(count ? `SKU Cost sheet read — no price was changed${skipped}` : `SKU Cost sheet read — it has no costs filled in${skipped}`, count ? 'success' : 'error');
    } catch (error) {
      addToast(`Could not read SKU costs: ${error.message}`, 'error');
    } finally {
      setBusy(false);
    }
  }, [addToast, applyCostSheet, repriceOrders, calculations, skuCosts]);

  const onDownloadSkuTemplate = useCallback(async () => {
    // The active marketplace's part only: one row per SKU + Size + Account
    // Name its orders have, each with the price it uses now; accounts no
    // longer in Account Names are left out — skuCosts.js marketplaceCostSheet.
    const marketplaceName = config.marketplace?.name || 'Marketplace';
    const readSize = sizeReader(sizeHeader, readHeaderFromRow);
    const accounts = companiesLoaded ? savedCompanies.map((c) => c.company) : null;
    // Meesho: the same lines as its Upload tab — Order File rows with a Size (meeshoRules.js).
    const meeshoRows = meeshoUploadRows(canonicalRows, { orderSlots: meeshoOrderSlotKey ? meeshoOrderSlotKey.split('\u0000') : [], sizeOf: readSize });
    // Flipkart: no line for a Cancelled / Returned / Return Requested order (flipkartRules.js Rule 2).
    const read = rowValueReader(config.headers || []);
    const statusHeader = (config.headers || []).find((h) => String(h.name ?? '').trim().toLowerCase() === 'status') || null;
    const flipkartRows = flipkartUploadRows(meeshoRows, {
      statusOf: statusHeader ? (row) => read(statusHeader, row) : null,
      orderIdOf: orderIdHeader ? (row) => read(orderIdHeader, row) : null,
    });
    // Myntra: Seller Orders Report rows only (myntraRules.js Rule 1).
    const sheetRows = myntraUploadRows(flipkartRows, { sizeOf: readSize });
    const { keys, costs } = marketplaceCostSheet(sheetRows, skuCosts, marketplaceName, readSize, { accounts });
    try { await downloadSkuCostTemplate(keys, costs, { marketplace: marketplaceName }); }
    catch { addToast('Could not download the SKU cost template', 'error'); }
  }, [canonicalRows, skuCosts, addToast, sizeHeader, config, companiesLoaded, savedCompanies, meeshoOrderSlotKey, orderIdHeader]);

  const resetFilters = () => {
    const fresh = { dateRange: DEFAULT_RANGE, company: 'all', platform: 'all', dateBasis: DATE_BASIS.settlement };
    setPending(fresh);
    applyFilters(fresh);
    setTableSearch('');
    setHiddenColumnIds(NO_COLUMNS);
    setResetCount((n) => n + 1);
  };

  const openTemplateSettings = () => { window.location.href = '/profit-loss/template-settings'; };
  // The Position Settings page arranges this user's dashboard; ?m= tells it
  // which marketplace is open here (a tab's key column can depend on it).
  const openPositionSettings = () => {
    router.push(`/profit-loss/position-settings${activeMarketplace ? `?m=${encodeURIComponent(activeMarketplace.id)}` : ''}`);
  };

  // A Title Card that opens a tab (titleCardLinks.js): open it, remembering
  // the tab it was clicked on and the value it showed there; Back returns.
  const cardLink = useMemo(() => ({
    config,
    onOpen: (card, value) => setDrill({
      cardId: card.id,
      name: card.name,
      tabId: card.openTabId,
      fromTabId: activeTabId,
      value,
      format: card.mainValue?.format || 'money',
      signed: !!card.mainValue?.signed,
    }),
  }), [config, activeTabId]);
  // The header bar's red "NEFT Wise Deductions" button (asked for on
  // 2026-12-17 — hard-coded to that tab, by name): opens it the way a Title
  // Card does — the Back bar, with the "NEFT Wise Deduction" card's value
  // when the tab shows that card. Not shown on that tab itself, or when the
  // template has no such tab.
  const neftTab = useMemo(
    () => [...(config.tabs || []), ...(config.overviewTabs || [])].find((t) => /^neft wise deductions?$/i.test(String(t.name || '').trim())) || null,
    [config.tabs, config.overviewTabs],
  );
  const neftQuickOpen = useMemo(() => {
    if (!neftTab || activeTabId === neftTab.id) return null;
    const card = (config.titleCards || []).find((c) => /^neft wise deductions?$/i.test(String(c.name || '').trim())) || null;
    return {
      label: 'NEFT Wise Deductions',
      onClick: () => setDrill({
        cardId: card?.id ?? null,
        name: 'NEFT Wise Deductions',
        tabId: neftTab.id,
        fromTabId: activeTabId,
        value: {},
        format: card?.mainValue?.format || 'money',
        signed: !!card?.mainValue?.signed,
      }),
    };
  }, [neftTab, activeTabId, config.titleCards]);
  const backFromCard = useCallback(() => {
    if (drill?.fromTabId) setPreferredTabId(drill.fromTabId);
    setDrill(null);
  }, [drill]);

  const activeOverview = resolved.overviews?.[activeTabId] || null;
  const showOverview = (config.overviewTabs || []).some((tab) => tab.id === activeTabId);
  const activeTab = visibleTabs.find((t) => t.id === activeTabId) || (drillTab && !showOverview ? drillTab : null);
  const activeOverviewTab = (config.overviewTabs || []).find((o) => o.id === activeTabId) || null;
  // What the Columns dropdown lists: the open page's table columns as shown
  // — an Overview's without its hierarchy levels, a table's without its
  // first (pinned) column; those always stay.
  const columnChoices = useMemo(() => {
    if (showTransactions) return hideableColumns(transactionHeaders, 1);
    if (activeOverviewTab) {
      const ov = resolved.overviews?.[activeOverviewTab.id];
      return hideableColumns(applyLayout(ov?.headers || [], layout.perTab?.[activeOverviewTab.id]?.headers || emptySection()));
    }
    if (activeTab) {
      const myColumns = myColumnsFor(activeTab.id, activeTab.headerIds || []);
      return hideableColumns(tabShownHeaders({ tab: activeTab, headers: resolved.headers || [], config, layout, myColumns }), 1);
    }
    return NO_COLUMNS;
  }, [showTransactions, transactionHeaders, activeOverviewTab, activeTab, resolved, layout, config, myColumnsFor]);
  // The open page's own name — the header bar's title, the browser tab, and
  // the export's active-tab label all follow it.
  const activePageName = (showTransactions ? 'Transactions' : (activeOverviewTab?.name || activeTab?.name)) || 'Dashboard';
  useEffect(() => {
    document.title = `${activePageName}${DOC_TITLE_SUFFIX}`;
  }, [activePageName]);

  // Review / Reason (data/fixedHeaders.js) on one Transactions row, kept as
  // an override (see reviewedRows): the row on screen changes at once, and
  // the automatic row save stores that transaction's rows with it. `cells`
  // = the Transactions row's cells; `patch` = { review: 'yes' | 'no' } or
  // { reviewReason }. A reason survives a No → Yes in the same session.
  const onReviewChange = useCallback((cells, patch) => {
    const orderId = String(cells[RESERVED_HEADER_IDS.orderId]?.raw ?? '').trim();
    if (!orderId || !orderIdHeader) return;
    if (restoring) { addToast('Your saved data is still loading — set Review once it finishes', 'error'); return; }
    const txnId = String(cells[RESERVED_HEADER_IDS.transactionId]?.raw ?? '').trim();
    setReviewOverrides((prev) => {
      const before = reviewOverrideOf(prev, orderId, txnId);
      const shownYes = cells[reviewHeaders.review?.id]?.raw === 'Yes';
      const state = {
        review: patch.review ?? before?.review ?? (shownYes ? 'yes' : 'no'),
        reviewReason: patch.reviewReason ?? before?.reviewReason ?? (shownYes ? String(cells[reviewHeaders.reason?.id]?.raw ?? '') : ''),
      };
      return withReviewOverride(prev, orderId, txnId, state);
    });
    setReviewEdited(true);
  }, [orderIdHeader, reviewHeaders, restoring, addToast]);

  // The same for an Overview row — a group of orders (`txns` — its node's
  // [{ orderId, txnId }], resolveTemplate transactionsOf): a Yes / No picked
  // there is set on every one of them, and so is a Reason typed there.
  const onReviewManyChange = useCallback((txns, patch) => {
    if (!orderIdHeader || !txns?.length) return;
    // A group's Yes / No covers every order in it — wait until they're all here.
    if (restoring) { addToast('Your saved data is still loading — set Review once it finishes', 'error'); return; }
    setReviewOverrides((prev) => {
      let next = prev;
      for (const { orderId, txnId } of txns) {
        const before = reviewOverrideOf(next, orderId, txnId);
        next = withReviewOverride(next, orderId, txnId, {
          // a Reason box only opens on a row that is all Yes
          review: patch.review ?? before?.review ?? 'yes',
          reviewReason: patch.reviewReason ?? before?.reviewReason ?? '',
        });
      }
      return next;
    });
    setReviewEdited(true);
  }, [orderIdHeader, restoring, addToast]);

  // ── build the "current tab" view for export + save ──────────────────────
  // Takes which resolved snapshot to read from — `resolved` (the live,
  // date-filtered view) by default, or every uploaded row with no date
  // bound (resolveEverything) when Download PDF/Excel calls it.
  // One tab's export view — exactly what that page shows: its Position
  // Settings arrangement (hidden / reordered cards, graphs and columns),
  // then its "My Details" ticks (lib/profitLoss/exportView.js). Shared by the
  // Save-to-History label (buildView, below) and the PDF/Excel downloads
  // (doExport) — "what you're looking at is what gets downloaded".
  const buildTabView = useCallback((tabDef, isOverview, source) => tabExportView({
    tab: tabDef,
    isOverview,
    source,
    config,
    layout,
    myColumns: myColumnsFor(tabDef?.id, tabDef?.headerIds || [], !isOverview),
    hidden: hiddenColumnIds,
  }), [config, layout, myColumnsFor, hiddenColumnIds]);

  // Transactions has no Template Settings config of its own (no title
  // cards, no My Details subset) — always every header, one row per Order
  // Id + Transaction Id, straight off whichever resolved-transactions
  // source is passed in.
  const buildTransactionsView = useCallback((source) => transactionsExportView(source, hiddenColumnIds), [hiddenColumnIds]);

  const buildView = useCallback((source = resolved) => ({
    label: config.marketplace?.name || 'Dashboard',
    ...(showTransactions ? buildTransactionsView({ ...transactionResolved, rows: transactionRows }) : buildTabView(showOverview ? activeOverviewTab : activeTab, showOverview, source)),
  }), [showTransactions, buildTransactionsView, transactionResolved, transactionRows, buildTabView, showOverview, activeOverviewTab, activeTab, config, resolved]);

  // Excel/PDF download the page that is open — that Tab, that Overview Tab
  // (in Excel a sheet per hierarchy level) or Transactions — with only the
  // columns shown on it. They always pull "all data": every uploaded row, no
  // date bound (resolveEverything, worked out here, when asked for).
  const doExport = async (kind) => {
    if (restoring || restoreError || calculating || calculationError || exporting || busy) { addToast('Wait for complete data and calculations before exporting', 'error'); return; }
    setExporting(true);
    try {
      const { full, fullTransactions } = await resolveEverything();
      const tab = showTransactions
        ? buildTransactionsView(unpackRows(fullTransactions))
        : buildTabView(showOverview ? activeOverviewTab : activeTab, showOverview, full);
      if (!tab.table.columns.length) { addToast('Nothing to export on this tab', 'error'); return; }
      await downloadTab(kind, { label: config.marketplace?.name || 'Dashboard', tab });
    } catch (err) {
      console.error('Export error:', err);
      addToast(`${kind.toUpperCase()} export failed`, 'error');
    } finally {
      setExporting(false);
    }
  };

  const buildSavePayload = useCallback(() => {
    const view = buildView();
    return {
      label: `${view.label}${shownRange.from ? ` · ${shownRange.from}→${shownRange.to || ''}` : ''}`,
      platforms: resolved.platforms,
      dateFrom: shownRange.from || null,
      dateTo: shownRange.to || null,
      // The hub's history record still has these fields — no ads any more.
      adsMode: 'percent',
      adsValue: 0,
      rowCount: canonicalRows.length,
      summary: showTransactions ? {} : Object.fromEntries((viewParts?.titleCards || []).map((id) => {
        const c = (config.titleCards || []).find((x) => x.id === id);
        return [c?.name || id, resolved.titleCardValues[id]?.main?.raw ?? null];
      })),
      // Whichever table is actually on screen — the per-SKU one normally,
      // or (same profit_loss_history.sku_rows column, just a different
      // shape of flat record) the per-transaction one while Transactions
      // is the active view. "Save what I'm looking at", same rule buildView
      // already applies to the label/cards above.
      skuRows: (showTransactions ? transactionRows : resolved.tableRows).map((r) => {
        const o = {};
        for (const h of (showTransactions ? transactionResolved.headers : resolved.headers)) { if (r.cells[h.id]) o[h.name] = r.cells[h.id].raw; }
        return o;
      }),
      sourceFiles: uploads.map((u) => ({ kind: u.slotId, platform: u.platform, name: u.fileName, sizeBytes: 0, rowCount: u.rows.length, contentBase64: null })),
    };
  }, [buildView, shownRange, resolved, canonicalRows, viewParts, config, uploads, showTransactions, transactionResolved, transactionRows]);

  if (!templatesReady) {
    return (
      <div className="flex flex-1 items-center justify-center">
        <Loader2 className="animate-spin text-muted" size={28} />
      </div>
    );
  }
  if (templatesError) {
    return (
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <NoTemplateTabBar showTemplateSettings={canManageTemplates} onOpenTemplateSettings={openTemplateSettings} />
        <TemplatesLoadError message={templatesError} onRetry={retryTemplates} />
      </div>
    );
  }
  if (templates.length === 0) {
    return (
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <NoTemplateTabBar showTemplateSettings={canManageTemplates} onOpenTemplateSettings={openTemplateSettings} />
        <NoMarketplaces showTemplateSettings={canManageTemplates} onOpenTemplateSettings={openTemplateSettings} />
      </div>
    );
  }

  return (
    <ShowFormulasContext.Provider value={canManageTemplates}>
    <TitleCardLinkContext.Provider value={cardLink}>
    <div className="flex min-h-0 min-w-0 flex-1">
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden px-2">
        {drillTab ? (
          <TitleCardDrillBar
            name={drill.name}
            tabName={drillTab.name}
            value={resolved.titleCardValues?.[drill.cardId]?.main ? resolved.titleCardValues[drill.cardId] : drill.value}
            format={drill.format}
            signed={drill.signed}
            onBack={backFromCard}
          />
        ) : (
          <DashboardTabBar
            strip={visibleStrip}
            overviewIds={overviewIds}
            activeKey={rulesOpen && canManageTemplates ? null : activeTabId}
            onSelect={(id) => { setRulesOpen(false); setPreferredTabId(id); }}
            rulesActive={rulesOpen && canManageTemplates}
            onOpenRules={canManageTemplates ? () => setRulesOpen(true) : null}
            showTemplateSettings={canManageTemplates}
            onOpenTemplateSettings={openTemplateSettings}
            showPositions={loggedIn}
            onOpenPositions={openPositionSettings}
          />
        )}

        {/* On every tab: the filters are needed everywhere — the upload
            controls only where uploadTab says (showUploads). */}
        <DashboardToolbar
          templates={myMarketplaces}
          activeTemplateId={activeMarketplace?.id ?? null}
          onSelectTemplate={setActiveTemplateId}
          brands={effectiveBrands}
          brand={brand}
          onBrandChange={setSelectedBrand}
          onCreateBrand={(name) => { if (loggedIn) createBrand(name); else requireLogin(); }}
          canCreateBrand={loggedIn}
          onCreateBrandBlocked={requireLogin}
          fileSlots={config.fileSlots || []}
          onUpload={onUpload}
          onUploadSkuCost={onUploadSkuCost}
          onDownloadSkuTemplate={onDownloadSkuTemplate}
          hasData={hasData}
          busy={busy || restoring || !!restoreError || merged.pending || !!merged.error}
          showUploads={!uploadTab || activeTabId === uploadTab.id}
          search={<TableSearchBox key={resetCount} value={tableSearch} onChange={setTableSearch} />}
          filters={(
            <DashboardHeaderBar
              title={activePageName}
              onReset={resetFilters}
              resetCount={resetCount}
              showSetting={canManageTemplates}
              onOpenSetting={openTemplateSettings}
              companyOptions={companyOptions}
              company={accountsOnTab(pending.company, accountsMp)}
              onCompanyChange={(company) => setPending((s) => ({ ...s, company }))}
              dateRange={pending.dateRange}
              minFromDate={minFromDate}
              onDateChange={(dr) => setPending((s) => ({ ...s, dateRange: dr }))}
              updating={dirty || calculating || exporting}
              actionsDisabled={busy || restoring || !!restoreError || calculating || !!calculationError || exporting}
              hasData={hasData}
              onExportExcel={() => doExport('xlsx')}
              onExportPdf={() => doExport('pdf')}
              onOpenHistory={() => setHistoryOpen(true)}
              saveProps={{ buildPayload: buildSavePayload, rowCount: canonicalRows.length, disabled: busy || restoring || !!restoreError || calculating || !!calculationError }}
              leadingSlotRef={setHeaderLeadSlot}
              quickOpen={hasData && !drillTab && !plainDatesTab ? neftQuickOpen : null}
              dateBasis={pending.dateBasis}
              onDateBasisChange={plainDatesTab ? null : (dateBasis) => {
                // At once, like Show all dates — a switch, nothing to type.
                setPending((s) => ({ ...s, dateBasis }));
                setApplied((s) => ({ ...s, dateBasis }));
              }}
              columns={hasData && columnChoices.length ? { options: columnChoices, hidden: hiddenColumnIds, onChange: setHiddenColumnIds } : null}
            />
          )}
        />

     
        {/* A flex column so the active tab's table can stretch into whatever
            height is left (fillHeight) — its pager sits on the bottom edge, no
            padding under it. That height is the page's full visible height
            (useFillHeight): the page scrolls the cards / graphs out of view,
            then the table fills the screen and only its rows scroll, under
            its pinned header and Total rows. Nothing else on the page scrolls
            sideways (overflow-x-hidden). */}
        <main className="flex w-full min-h-0 min-w-0 flex-1 flex-col overflow-y-auto overflow-x-hidden px-0 pt-2">
         

          {/* Rows were uploaded and mapped fine, but every one of them falls
              outside the selected date range — the table would otherwise
              look identical to "nothing was ever uploaded", with no clue
              why. Settlement exports are almost always older than the
              default 7-day window. */}
          {/* A tab set to a marketplace (tabMarketplace.js) counts only that
              marketplace's rows — and says so when it has none at all. */}
          {!calculating && !restoring && !calculationError && hasData && canonicalRows.length > 0 && !showTransactions && resolved.tabMarketplace?.rowCount === 0 && (
            <div className="mt-4 rounded-lg bg-card px-3 py-2 text-[13px] text-muted">
              No {resolved.tabMarketplace.name} data in the selected date range ({rangeText(shownRange)}, {viewOptions.dateBasis === DATE_BASIS.payment ? 'Payment Date Wise' : viewOptions.dateBasis === DATE_BASIS.order ? 'Order Date Wise' : 'Settlement Date Wise'}) — none uploaded yet. This tab shows only {resolved.tabMarketplace.name} accounts ({resolved.tabMarketplace.name}_Brand).
            </div>
          )}
          {!calculating && !restoring && !calculationError && hasData && canonicalRows.length > 0 && !showTransactions && resolved.rowCount === 0 && resolved.tabMarketplace?.rowCount !== 0 && (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-neg/10 px-3 py-2 text-[13px] text-neg">
              <span>
                {(() => {
                  const mp = resolved.tabMarketplace;
                  const n = mp ? mp.rowCount : canonicalRows.length;
                  return `${n}${mp ? ` ${mp.name}` : ''} row${n === 1 ? '' : 's'} uploaded, but none fall in the selected date range (${rangeText(shownRange)}, ${viewOptions.dateBasis === DATE_BASIS.payment ? 'Payment Date Wise' : viewOptions.dateBasis === DATE_BASIS.order ? 'Order Date Wise' : 'Settlement Date Wise'}).`;
                })()}
              </span>
              <button
                type="button"
                onClick={() => {
                  const wide = { preset: 'custom', from: null, to: null };
                  setPending((s) => ({ ...s, dateRange: wide }));
                  setApplied((s) => ({ ...s, dateRange: wide }));
                }}
                className="shrink-0 rounded-full bg-neg px-3 py-1 text-[12px] font-semibold text-white hover:opacity-90"
              >
                Show all dates
              </button>
            </div>
          )}



          {restoreError && (
            <div role="alert" className="mt-4 flex items-center justify-between gap-3 rounded-lg bg-neg/10 px-3 py-2 text-sm text-neg">
              <span>{restoreError}</span>
              <button type="button" className="font-semibold underline" onClick={() => setRestoreAttempt((attempt) => attempt + 1)}>Retry</button>
            </div>
          )}
          {calculationError && <p role="alert" className="mt-4 text-sm text-neg">Could not calculate this view: {calculationError.message}. Change the filters or reload to retry.</p>}

          {/* The save of an upload whose window was hidden, or of rows written back outside one. */}
          {(!uploadStage || uploadStage.hidden) && <SavingRowsLine saving={rowSave} onRetry={retryRowSave} />}

          {/* A recalculation runs in the background: the table stays as it is —
              not dimmed, never locked — so a cost or a Review typed in a cell
              keeps its focus while the save and the new numbers come in, and
              the new numbers simply replace the old ones when they are ready.
              The header bar's "Updating…" says it is working (exports /
              uploads / save stay disabled above until it is done). Only a
              failed calculation or load locks the table. */}
          <TableSearchContext.Provider value={tableSearch}>
          <div key={resetCount} aria-busy={calculating || restoring} inert={!!calculationError || !!restoreError || undefined} className="mt-2 flex flex-1 flex-col">
            {/* Even with nothing uploaded yet, the active tab's title cards /
                graphs / table headers render from the template config in
                their zero/empty state — only the rows are empty. */}
            {rulesOpen && canManageTemplates && !drillTab ? (
              <RulesPage
                config={config}
                marketplaces={templates}
                strip={visibleStrip}
                overviewIds={overviewIds}
                tabId={activeTabId}
                onSelectTab={setPreferredTabId}
                columnIds={overviewHeaderIds[activeTabId] || null}
                check={hasData ? computed.value.rules || null : null}
                calculating={calculating}
                cards={viewParts?.titleCards || []}
                cardValues={resolved.titleCardValues || {}}
                rangeText={rangeText(shownRange)}
                orderBasis={viewOptions.dateBasis === DATE_BASIS.order}
              />
            ) : showTransactions ? (
              <div className="flex flex-1 flex-col gap-3">
                {/* "Transactions" itself is the header bar's title now. */}
                <p className="text-sm text-muted">
                  One row per Order-Id{transactionIdHeader ? ' + Transaction-Id' : ''} — every mapped header at its own raw value, not summed across a SKU&rsquo;s whole history.
                </p>
                {savedLoadingBar}
                {costNotice}
                <DetailsTable
                  columns={withoutHidden(transactionHeaders, hiddenColumnIds, 1)}
                  rows={transactionRows}
                  disableCostColumn
                  totalCount={canonicalRows.length}
                  review={orderIdHeader ? { onChange: onReviewChange, headerId: reviewHeaders.review?.id } : null}
                  fillHeight
                />
              </div>
            ) : showOverview ? (
              <OverviewTab
                key={activeOverviewTab?.id}
                config={config}
                tab={activeOverviewTab}
                resolved={resolved}
                layout={layout}
                skuCosts={skuCosts}
                onCostChange={onCostEdit}
                onCostFill={onCostFillEdit}
                dirtyKeys={dirtySkuKeys}
                dirtyCostCells={dirtyCostCells}
                myColumns={myColumnsFor(activeOverviewTab?.id, activeOverviewTab?.headerIds || [], false)}
                hiddenColumnIds={hiddenColumnIds}
                review={orderIdHeader ? { onChangeMany: onReviewManyChange } : null}
                expandSlot={headerLeadSlot}
                aboveTable={<>{savedLoadingBar}{costNotice}</>}
                fillHeight
              />
            ) : (
              <TabView
                config={config}
                tab={activeTab}
                resolved={resolved}
                myColumns={myColumnsFor(activeTab?.id, activeTab?.headerIds || [])}
                hiddenColumnIds={hiddenColumnIds}
                layout={layout}
                skuCosts={skuCosts}
                onCostChange={onCostEdit}
                onCostFill={onCostFillEdit}
                dirtyKeys={dirtySkuKeys}
                dirtyCostCells={dirtyCostCells}
                totalCount={canonicalRows.length}
                myDetailsInline={false}
                allHeaders
                fillHeight
                aboveTable={<>{savedLoadingBar}{costNotice}</>}
                loadChildren={loadRowChildren}
              />
            )}
          </div>
          </TableSearchContext.Provider>

          {/* The two diagnostic screens below are development-only — a
              production build hides both (lib/debugTools.js). */}

          {/* Merged Extracted Common Headers Data Table */}
          {DEBUG_TOOLS && canonicalRows.length > 0 && (
            <MergedCommonHeadersTable canonicalRows={canonicalRows} config={config} uploads={uploads} />
          )}

          {/* Right below the upload toolbar — template builders can inspect
              exactly what any file (including one they haven't mapped yet)
              parses to without leaving the dashboard. Same gate as Template
              Settings; a regular seller never sees it. */}
          {DEBUG_TOOLS && canManageTemplates && (
            <div className="mt-6 max-h-[60vh] shrink-0 overflow-y-auto border-t border-divider bg-surface p-4 rounded-xl">
              <NextLevelSheetDebugger
                externalFile={debugFile}
                externalSlotId={debugSlotId}
                showPicker={false}
                fileSlots={writeConfig.fileSlots || []}
                headers={writeConfig.headers || []}
              />
            </div>
          )}
        </main>
      </div>

      {historyOpen && <HistoryDrawer open onClose={() => setHistoryOpen(false)} onOpenRun={() => {}} />}

      <UploadProgress
        stage={uploadStage}
        saving={rowSave}
        signedIn={loggedIn}
        billed={uploadBilled}
        onHide={() => setUploadStage((s) => (rowSave?.phase === 'failed' || uploadDone || s?.step === 'none' ? null : s && { ...s, hidden: true }))}
        onRetry={retryRowSave}
      />

      <BillingGateModal gate={billingGate} onClose={closeBillingGate} />
      <FreeTierLimitModal limit={freeLimit} onClose={closeFreeLimit} />


    </div>
    </TitleCardLinkContext.Provider>
    </ShowFormulasContext.Provider>
  );
}
