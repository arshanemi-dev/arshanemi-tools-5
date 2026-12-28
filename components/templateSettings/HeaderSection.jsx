'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, Columns3, Download, Link2, Loader2, Pencil, Plus, Sparkles, Trash2, Upload } from 'lucide-react';
import { marketplaceColumns, withAddedMappings, withoutHeaderMappings, withoutMapping } from '@/lib/profitLoss/marketplaceHeaders';
import { formulaUsages, headerNameProblem, headerUsages, withHeaderUpdate, withoutAutoImported, withoutHeader } from '@/lib/profitLoss/headerUsage';
import { DEFAULT_LIST_SORT, matchesQuery } from '@/lib/profitLoss/listSort';
import { useToast } from '@/components/admin/Toast';
import ConfirmDialog from '@/components/admin/ConfirmDialog';
import SectionHead from './SectionHead';
import HeaderMappingTable, { OURS_ID } from './HeaderMappingTable';
import HeaderEditModal from './HeaderEditModal';
import HeaderFormulaInfoModal from './HeaderFormulaInfoModal';
import HeaderGroupsRow, { Chip, GroupManageControls } from './HeaderGroupsRow';
import MarketplaceFilterRow from './MarketplaceFilterRow';
import { groupIdOf } from '@/lib/profitLoss/headerGroups';
import ListSearchSort from './ListSearchSort';
import { downloadCategoriesWorkbook } from '@/lib/sheet/mappingWorkbook';
import { downloadHeaderHierarchyWorkbook } from '@/lib/sheet/headerHierarchyWorkbook';
import { diffOurHeadersSheet, downloadOurHeadersSheet, readOurHeadersSheet, withAcceptedSheetChanges } from '@/lib/sheet/ourHeadersSheet';
import HeaderImportModal from './HeaderImportModal';
import HeaderMarketplaceTable from './HeaderMarketplaceTable';
import { FullPageButton, SectionViewTabs, sectionBoxClass, useFullPage, useSectionView } from './SectionViewControls';
import { linkOf, linkedHeadersOf, withOurHeaderAdded } from '@/lib/profitLoss/marketplaceHeaderLinks';
import FinalPlFixBanner from './FinalPlFixBanner';
import PendingOrderIdBanner from './PendingOrderIdBanner';
import PendingSettlementTabBanner from './PendingSettlementTabBanner';
import LowSettlementAmountFixBanner from './LowSettlementAmountFixBanner';
import FlipkartLostExchangeFixBanner from './FlipkartLostExchangeFixBanner';

// Header — Our Headers (the global config's own headers) and their mapping
// onto every marketplace's saved sheet headers:
//   - Toolbar: Add (always) → the Add popup; with an Our Header ticked, Edit
//     (the same popup — name, type, format, formula; saved only on Save; a
//     new name is written into every formula that used the old one) and
//     Delete (confirm lists where it's used; also drops it from every Tab /
//     Overview Tab / Graph pick; refused while a formula still uses it).
//     Then Mapped, then the category picker + Assign headers (works like
//     Mapped: tick Our Headers, press it, they move into that category).
//   - HeaderMappingTable: tick ONE Our Header + any marketplace headers,
//     press Mapped, and they merge into it — one row with the mapped headers
//     as boxes on the right; × on a box unmaps it. Every Our Header row also
//     has its own Edit (inline rename → Save ✓ / Cancel ×) and Delete.
//   - Search + Name / Created sort (ListSearchSort) above the table narrow
//     and order the Our Header rows; every column also has its own
//     spreadsheet-style filter (the funnel in its header).
// Marketplace columns are never added to Our Headers automatically; headers
// imported that way before (source 'extracted') get a one-click cleanup.
// Everything here is part of the Global Settings draft — saved with the
// footer's Save New Version (GlobalVersion.jsx): the headers, the mappings
// (per marketplace, into that marketplace's entry of the draft —
// `mappingSaver`), and `headerGroups` = useHeaderGroups (TemplateBuilder) —
// the "Our Groups" row above the table (HeaderGroupsRow; multi-select, all
// ticked by default — the table shows only the ticked groups' headers, with
// one "Our Headers (<group>)" column per ticked group; a header in one of the
// admin's own groups is tagged with it) and every Our Header's Show / Hide switch
// (hidden = never a dashboard column).
// The Current | New tabs before Full Page switch the whole section: Current
// is all of the above; New is HeaderMarketplaceTable — every Our Header
// with one row per marketplace ("Meesho_Cancelled"…), edited in place.
// The old Current view is hidden for now — the section always shows New
// (SectionViewControls.jsx SHOW_CURRENT_VIEW).
const VIEW_KEY = 'pl-template-header-view'; // the Show: Mapped / Unmapped toggles

export default function HeaderSection({ draft, activeId: activeIdProp, onActiveId, marketplaces = null, mappingSaver = null, headerGroups = null }) {
  const { addToast } = useToast();
  const { config, setConfig } = draft;
  const headers = config.headers || [];
  const [localId, setLocalId] = useState(null);
  const activeId = activeIdProp !== undefined ? activeIdProp : localId;
  const setActiveId = onActiveId || setLocalId;
  const active = headers.find((h) => h.id === activeId) || null;
  const [checked, setChecked] = useState(() => new Set()); // colKey(marketplaceId, column.key) — a File › Sheet › Header
  const [modal, setModal] = useState(null); // { mode: 'add' } | { mode: 'edit', id }
  const [infoOpen, setInfoOpen] = useState(false); // Headers Formula Info
  const [deleteId, setDeleteId] = useState(null); // header awaiting the delete confirm (row or toolbar)
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState(DEFAULT_LIST_SORT);
  // The Our Groups row is multi-select: every group starts ticked (so does a
  // new one) — this holds the ones switched OFF.
  const [offGroups, setOffGroups] = useState(() => new Set());
  const groupsReady = !!headerGroups && !headerGroups.loading && !headerGroups.error;
  const allGroups = groupsReady ? headerGroups.groups : [];
  const onGroups = allGroups.filter((g) => !offGroups.has(g.id));
  const allGroupsOn = onGroups.length === allGroups.length;
  const groupOfHeader = (id) => groupIdOf(headerGroups?.headerGroups, id);
  // One "Our Headers (<group>)" column per ticked group, each listing only
  // that group's headers.
  const oursColumns = groupsReady
    ? onGroups.map((g) => ({ id: g.id, name: g.name, ids: new Set(headers.filter((h) => groupOfHeader(h.id) === g.id).map((h) => h.id)) }))
    : null;
  // The first column shows only headers of the ticked groups (null = all).
  const groupFilter = groupsReady && !allGroupsOn
    ? new Set(oursColumns.flatMap((c) => [...c.ids]))
    : null;
  const toggleGroup = (id) => setOffGroups((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  const setAllGroups = (on) => setOffGroups(on ? new Set() : new Set(allGroups.map((g) => g.id)));

  // The Market Places row — multi-select too, every marketplace ticked by
  // default (a new one as well); this holds the ones switched OFF. Hiding one
  // also drops its ticks, so Mapped never maps a header you can't see.
  const [offMarketplaces, setOffMarketplaces] = useState(() => new Set());
  const marketplaceItems = useMemo(() => [...(marketplaces || [])]
    .sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')))
    .map((t) => ({ id: t.id, name: t.marketplaceName || 'Marketplace', count: marketplaceColumns(t.config).length })), [marketplaces]);
  const shownMarketplaceIds = marketplaceItems.filter((m) => !offMarketplaces.has(m.id)).map((m) => m.id);
  const dropTicksOf = (ids) => setChecked((prev) => {
    const next = new Set([...prev].filter((key) => !ids.includes(JSON.parse(key)[0])));
    return next.size === prev.size ? prev : next;
  });
  const toggleMarketplace = (id) => {
    if (!offMarketplaces.has(id)) dropTicksOf([id]);
    setOffMarketplaces((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };
  const setAllMarketplaces = (on) => {
    if (!on) dropTicksOf(marketplaceItems.map((m) => m.id));
    setOffMarketplaces(on ? new Set() : new Set(marketplaceItems.map((m) => m.id)));
  };
  // The group a header is in, shown beside its name — unless it's General.
  const groupTag = (id) => {
    if (!groupsReady) return '';
    const g = headerGroups.groupOf(id);
    return g && g.kind !== 'general' ? g.name : '';
  };
  // Each Our Header's Show / Hide switch — for the dashboard, once the
  // version it's saved in is Live.
  const toggleHidden = async (id) => {
    const h = headers.find((x) => x.id === id);
    const hide = !headerGroups.isHidden(id);
    if (await headerGroups.setHidden([id], hide)) addToast(`“${h?.name || 'Header'}” ${hide ? 'hidden on' : 'shown on'} the dashboard — Save New Version to keep it`);
  };

  const mappedIds = useMemo(() => new Set((marketplaces || []).flatMap(
    (t) => (t.config?.fileSlots || []).flatMap((s) => (s.mappings || []).map((m) => m.headerId)),
  )), [marketplaces]);
  const autoImported = headers.filter((h) => h.source === 'extracted');

  // Show: Mapped / Unmapped — hide a block to give the other its room. At
  // least one stays on; the choice is remembered in this browser.
  const [view, setView] = useState({ mapped: true, unmapped: true });
  useEffect(() => { // after mount, so the server's and the browser's first render match
    try {
      const v = JSON.parse(window.localStorage.getItem(VIEW_KEY) || 'null');
      if (v && (v.mapped || v.unmapped)) setView({ mapped: !!v.mapped, unmapped: !!v.unmapped }); // eslint-disable-line react-hooks/set-state-in-effect
    } catch { /* no storage — keep the default */ }
  }, []);
  const toggleView = (k) => setView((prev) => {
    const next = { ...prev, [k]: !prev[k] };
    if (!next.mapped && !next.unmapped) return prev;
    try { window.localStorage.setItem(VIEW_KEY, JSON.stringify(next)); } catch { /* ignore */ }
    return next;
  });
  const [pane, setPane] = useSectionView('header'); // Current | New
  // Headers linked by name as this version opened ("&MS Cancelled" →
  // "Meesho_Cancelled") — listed above the table until dismissed.
  const [autoSeen, setAutoSeen] = useState(null);
  const autoLinked = draft.autoLinked?.items || [];
  const autoMade = draft.autoLinked?.made || 0;
  const showAuto = !!draft.autoLinked && autoSeen !== draft.autoLinked;
  const [importDiff, setImportDiff] = useState(null); // the uploaded Our Headers Sheet's changes, under review
  const popupOpen = !!modal || !!deleteId || !!importDiff;
  const [full, setFull] = useFullPage('section-header', popupOpen); // Full Page — SectionViewControls.jsx

  const isMappedHeader = (h) => (h.fromHeaders || []).length > 0 || mappedIds.has(h.id);
  // The table reports how many are Mapped in what is on screen now (shown
  // Categories / Market Places — HeaderMappingTable onViewMapped); until it
  // has, every mapping counts.
  const [viewMapped, setViewMapped] = useState(null); // { mapped, total } | null
  const mappedCount = viewMapped ? viewMapped.mapped : headers.filter(isMappedHeader).length;
  const countTotal = viewMapped ? viewMapped.total : headers.length;
  const deleteTarget = headers.find((h) => h.id === deleteId) || null;
  // An Our Header goes with its marketplace headers ("Meesho_Cancelled"…
  // — marketplaceHeaderLinks.js): they only exist to feed it.
  const deleteFamily = deleteTarget ? [...linkedHeadersOf(headers, deleteTarget.id).values()] : [];
  const deleteAll = deleteTarget ? [deleteTarget, ...deleteFamily] : [];
  const deleteUsages = deleteTarget ? headerUsages(config, deleteTarget) : [];
  // A header a formula still names isn't deleted: the confirm says which
  // formulas to change first (formulaUsages) — a formula of one of the
  // headers going with it doesn't count.
  const familyFormula = new Set(deleteAll.map((h) => `Header “${h.name}” formula`));
  const deleteBlockedBy = [...new Set(deleteAll.flatMap((h) => formulaUsages(config, h)))].filter((u) => !familyFormula.has(u));
  // Marketplaces that map a column to the header being deleted — their
  // mappings go with it (otherwise they'd linger, mapped to nothing).
  const mappedIn = (id) => (marketplaces || []).filter((t) => (t.config?.fileSlots || []).some((s) => (s.mappings || []).some((m) => m.headerId === id)));
  const deleteMappedIn = deleteTarget ? (marketplaces || []).filter((t) => deleteAll.some((h) => mappedIn(h.id).includes(t))) : [];
  // Where the header being edited is used — shown in the Edit popup, so a
  // rename says up front which formulas it rewrites.
  const editTarget = modal?.mode === 'edit' ? headers.find((h) => h.id === modal.id) || null : null;
  const editFormulas = editTarget ? formulaUsages(config, editTarget) : [];
  const editUsages = editTarget ? {
    formulas: editFormulas,
    others: [
      ...headerUsages(config, editTarget).filter((u) => !editFormulas.includes(u)),
      ...mappedIn(editTarget.id).map((t) => `Mapped in “${t.marketplaceName}”`),
    ],
  } : null;

  const onToggleCheck = (key) => setChecked((prev) => {
    const next = new Set(prev);
    if (next.has(key)) next.delete(key); else next.add(key);
    return next;
  });

  // Every Our Header ticked in the table — the one in Our Headers Mapped By
  // and any in the Our Headers columns. Assign headers (GroupManageControls)
  // moves them into the picked category, then their ticks are cleared.
  const oursPicked = [...new Set([
    ...(activeId ? [activeId] : []),
    ...[...checked].map((key) => JSON.parse(key)).filter(([mid]) => mid === OURS_ID).map(([, id]) => id),
  ])];
  const clearOursPicked = () => {
    setChecked((prev) => {
      const next = new Set([...prev].filter((key) => JSON.parse(key)[0] !== OURS_ID));
      return next.size === prev.size ? prev : next;
    });
    setActiveId(null);
  };

  // Mapped — every ticked marketplace column (a File › Sheet › Header)
  // merges into the ticked Our Header, read from that sheet only.
  const mapChecked = async () => {
    if (!active || !checked.size) return;
    // Ticked Our Headers (the Our Headers column) map into it in the draft —
    // saved with the version, like the header itself.
    const ours = [...checked].map((key) => JSON.parse(key)).filter(([mid]) => mid === OURS_ID).map(([, id]) => id).filter((id) => id !== active.id);
    if (ours.length) {
      if (active.type === 'formula' || active.primitive) {
        addToast(`“${active.name}” is ${active.type === 'formula' ? 'a Formula' : 'worked out by the engine'} — map Our Headers into a Number / Text / Date header instead`, 'error');
      } else {
        setConfig((c) => ({
          ...c,
          headers: (c.headers || []).map((h) => (h.id === active.id ? { ...h, fromHeaders: [...new Set([...(h.fromHeaders || []), ...ours])] } : h)),
        }));
        addToast(`${ours.length} Our Header${ours.length === 1 ? '' : 's'} mapped to “${active.name}” — Save New Version to keep it`);
      }
    }
    if (!mappingSaver) { setChecked(new Set()); return; }
    const byMarketplace = new Map();
    for (const key of checked) {
      const [mid, columnKey] = JSON.parse(key);
      if (mid === OURS_ID) continue;
      const t = (marketplaces || []).find((x) => x.id === mid);
      const column = t ? marketplaceColumns(t.config).find((c) => c.key === columnKey) : null;
      if (column) byMarketplace.set(mid, [...(byMarketplace.get(mid) || []), column]);
    }
    setChecked(new Set());
    const results = await Promise.all([...byMarketplace].map(([mid, cols]) => mappingSaver.update(mid, (cfg) => withAddedMappings(cfg, active.id, cols))));
    const done = [...byMarketplace.values()].filter((_, i) => results[i]).flat().length;
    if (done) addToast(`${done} header${done === 1 ? '' : 's'} mapped to “${active.name}”`);
  };
  // × on a mapped box — that one file › sheet › column (`target`).
  // In the Our Headers column, `target` is the Our Header's id.
  const unmap = (mid, headerId, target) => {
    if (mid === OURS_ID) {
      setConfig((c) => ({
        ...c,
        headers: (c.headers || []).map((h) => (h.id === headerId ? { ...h, fromHeaders: (h.fromHeaders || []).filter((id) => id !== target) } : h)),
      }));
      return undefined;
    }
    return mappingSaver?.update(mid, (cfg) => withoutMapping(cfg, headerId, target));
  };

  // A rename (here or in the table) rewrites every formula that named the
  // old name — withHeaderUpdate — so a name another header already has is
  // refused: the two would read as one.
  // Add = marketplaces first, then the name: the Our Header (unless it is
  // there) and a sub header for each ticked marketplace (withOurHeaderAdded).
  const saveModal = (form, { marketplaceIds = [] } = {}) => {
    if (modal?.mode !== 'edit') {
      const made = withOurHeaderAdded(config, form, marketplaceIds);
      if (made.problem) { addToast(made.problem, 'error'); return; }
      setConfig((c) => withOurHeaderAdded(c, form, marketplaceIds).config);
      setActiveId(made.base.id);
      addToast(`${made.existed ? `“${made.base.name}” gets` : `Header “${made.base.name}” added`}${made.subs.length ? `${made.existed ? '' : ' with'} ${made.subs.join(', ')}` : ''}`);
      setModal(null);
      return;
    }
    const problem = headerNameProblem(config, modal.id, form.name);
    if (problem) { addToast(problem, 'error'); return; }
    const usages = renamedIn(modal.id, form.name);
    setConfig((c) => withHeaderUpdate(c, modal.id, form));
    addToast(`Header “${form.name}” updated${usages}`);
    setModal(null);
  };

  const confirmDeleteHeader = () => {
    if (!deleteTarget || deleteTarget.reserved || deleteBlockedBy.length) { setDeleteId(null); return; }
    const ids = deleteAll.map((h) => h.id);
    setConfig((c) => ids.reduce((acc, id) => withoutHeader(acc, id), c));
    for (const t of deleteMappedIn) mappingSaver?.update(t.id, (cfg) => withoutHeaderMappings(cfg, ids));
    addToast(`Header “${deleteTarget.name}” deleted${deleteFamily.length ? ` with ${deleteFamily.length} marketplace header${deleteFamily.length === 1 ? '' : 's'}` : ''}${deleteMappedIn.length ? ` · mappings removed from ${deleteMappedIn.map((t) => t.marketplaceName).join(', ')}` : ''}`);
    if (ids.includes(activeId)) setActiveId(null);
    setDeleteId(null);
  };

  // " · 3 formulas updated" for the toast, when renaming `id` to `name`
  // rewrites any (read before the rename, while they still use the old name).
  const renamedIn = (id, name) => {
    const h = headers.find((x) => x.id === id);
    if (!h || h.name === name.trim()) return '';
    const n = formulaUsages(config, h).length;
    return n ? ` · ${n} formula${n === 1 ? '' : 's'} updated to the new name` : '';
  };

  // Row Edit → Save in the table: rename only (type / formula live in the Edit popup).
  const renameHeader = (id, name) => {
    if (linkOf(headers.find((h) => h.id === id))) { addToast('A marketplace header is named automatically — <Marketplace>_<Our Header>. Rename the marketplace or the Our Header instead.', 'error'); return; }
    const problem = headerNameProblem(config, id, name);
    if (problem) { addToast(problem, 'error'); return; }
    const usages = renamedIn(id, name);
    setConfig((c) => withHeaderUpdate(c, id, { name }));
    addToast(`Header renamed to “${name.trim()}”${usages}`);
  };

  // A main header's Sum / Avg buttons — how it adds up its marketplaces
  // (lib/profitLoss/combineMode.js). Into the draft like any edit.
  const setCombine = (id, mode) => setConfig((c) => withHeaderUpdate(c, id, { combine: mode }));

  const cleanupAutoImported = () => {
    const { config: next, removed, kept } = withoutAutoImported(config, mappedIds);
    setConfig(next);
    if (activeId && !next.headers.some((h) => h.id === activeId)) setActiveId(null);
    addToast(`${removed} auto-imported header${removed === 1 ? '' : 's'} removed${kept ? ` · ${kept} in use kept as your headers` : ''} — Save New Version to keep this`);
  };

  // Our Headers Sheet (lib/sheet/ourHeadersSheet.js) — Download: _id,
  // Header Name, Type, Description, Format (Type / Format as dropdowns).
  // Upload: each row is matched to its header by _id and the changes open
  // for review (HeaderImportModal) — only the accepted ones go into the
  // draft; Save New Version keeps them.
  const sheetInput = useRef(null);
  const [sheetBusy, setSheetBusy] = useState(''); // '' | 'download' | 'upload'
  const downloadSheet = async () => {
    setSheetBusy('download');
    try { await downloadOurHeadersSheet(headers); } catch { addToast('Could not build the Our Headers sheet', 'error'); } finally { setSheetBusy(''); }
  };
  const uploadSheet = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // the same file can be picked again
    if (!file) return;
    setSheetBusy('upload');
    try {
      const sheet = await readOurHeadersSheet(file);
      if (!sheet) {
        addToast('That isn’t an Our Headers sheet — it needs the _id and Header Name columns. Download the sheet, edit it, then upload it.', 'error');
        return;
      }
      const diff = diffOurHeadersSheet(config, sheet.rows);
      if (!diff.items.length) {
        addToast(`Nothing to update — every row matches your headers${diff.ignored.length ? ` (${diff.ignored.length} locked edit${diff.ignored.length === 1 ? '' : 's'} ignored)` : ''}`);
        return;
      }
      setImportDiff({ ...diff, fileName: file.name });
    } catch {
      addToast('Could not read that file', 'error');
    } finally {
      setSheetBusy('');
    }
  };
  const applySheet = (accepted) => {
    const { config: next, applied, skipped } = withAcceptedSheetChanges(config, accepted);
    if (applied) setConfig(next);
    const why = skipped.length ? ` · ${skipped.length} skipped: ${skipped.map((s) => `“${s.name}” (${s.why})`).join(', ')}` : '';
    addToast(applied ? `${applied} header${applied === 1 ? '' : 's'} updated from the sheet — Save New Version to keep it${why}` : `Nothing updated${why}`, applied ? 'success' : 'error');
    setImportDiff(null);
  };

  // Download Categories — the mapping table as Excel, like the screen: a
  // Mapped part and an Unmapped part, a column per category and per
  // marketplace; an "All Categories" sheet, an "All Headers" sheet (every
  // header documented), then one per category (lib/sheet/mappingWorkbook.js).
  // In the section's own sort order; what's on screen, saved or not.
  const [catDownloading, setCatDownloading] = useState(false);
  const downloadCategories = async () => {
    setCatDownloading(true);
    try {
      await downloadCategoriesWorkbook({
        config,
        marketplaces: marketplaces || [],
        headerGroups: groupsReady ? headerGroups.headerGroups : null,
        isHidden: groupsReady ? headerGroups.isHidden : () => false,
        sort,
      });
    } catch {
      addToast('Could not build the categories Excel', 'error');
    } finally {
      setCatDownloading(false);
    }
  };

  // New › Download Excel — the New table Our Header by Our Header, each with
  // its marketplace headers under it, a sheet per marketplace, and how every
  // formula and mapping works (lib/sheet/headerHierarchyWorkbook.js). Every Our Header (whatever the
  // search), the marketplaces ticked in the Market Places row, in the
  // section's sort order; what's on screen, saved or not.
  const [hierarchyDownloading, setHierarchyDownloading] = useState(false);
  const downloadHierarchy = async () => {
    setHierarchyDownloading(true);
    try {
      await downloadHeaderHierarchyWorkbook({
        config,
        marketplaces: marketplaces ? marketplaces.filter((m) => shownMarketplaceIds.includes(m.id)) : null,
        headerGroups: groupsReady ? headerGroups.headerGroups : null,
        isHidden: groupsReady ? headerGroups.isHidden : () => false,
        sort,
      });
    } catch {
      addToast('Could not build the headers Excel', 'error');
    } finally {
      setHierarchyDownloading(false);
    }
  };

  const mpCount = marketplaces?.length ?? 0;
  const saving = !!mappingSaver?.saving;
  const btn = 'inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[13px] font-medium';

  return (
    <div id="section-header" className={sectionBoxClass(full)}>
      <SectionHead
        title="Header"
        right={(
          <div className="flex flex-wrap items-center gap-2">
            <SectionViewTabs value={pane} onChange={setPane} />
            <FullPageButton full={full} onToggle={() => setFull((v) => !v)} />
          </div>
        )}
      />

      {showAuto && (
        <div className="mb-3 flex flex-wrap items-start justify-between gap-2 rounded-lg border border-action/30 bg-action-soft px-3 py-2 text-[12px] text-foreground">
          <p className="min-w-0 flex-1">
            <span className="font-semibold">{autoLinked.length} header{autoLinked.length === 1 ? '' : 's'} became sub headers</span>
            {autoMade > 0 && <> under <span className="font-semibold">{autoMade} new Our Header{autoMade === 1 ? '' : 's'}</span></>} — their name
            says the marketplace (MS = Meesho, FL = Flipkart…) and the rest is their Our Header, so each now sits under it, renamed
            &lt;Marketplace&gt;_&lt;Our Header&gt;, with every formula that used it:{' '}
            <span className="text-muted">{autoLinked.slice(0, 6).map((x) => `${x.from} → ${x.to}`).join(' · ')}{autoLinked.length > 6 ? ` · and ${autoLinked.length - 6} more` : ''}</span>.
            {' '}Save New Version to keep it.
          </p>
          <button type="button" onClick={() => setAutoSeen(draft.autoLinked)} className="shrink-0 rounded-full px-2 py-0.5 font-semibold text-link hover:underline">OK</button>
        </div>
      )}

      {/* The one-time Final P&L update — only while there is something left to do */}
      <FinalPlFixBanner draft={draft} />
      {/* The new Pending Order Id header — Apply only changes the editor */}
      <PendingOrderIdBanner draft={draft} />
      {/* The Pending Settlement tab: Pending Order Id first, only unpaid orders */}
      <PendingSettlementTabBanner draft={draft} />
      {/* Low Settlement Amount: Min Payout, else Final Product Cost */}
      <LowSettlementAmountFixBanner draft={draft} />
      <FlipkartLostExchangeFixBanner draft={draft} />

      {pane === 'new' ? (
        <div className={`space-y-3 rounded-xl border border-divider bg-background py-4 ${full ? 'flex min-h-0 flex-1 flex-col' : ''}`}>
          {/* No Categories here — the New view lists every Our Header (the
              Current view keeps its Categories row and columns) */}
          <MarketplaceFilterRow
            items={marketplaceItems}
            selectedIds={shownMarketplaceIds}
            onToggle={toggleMarketplace}
            onAll={setAllMarketplaces}
            end={(
              <>
                <button
                  type="button"
                  onClick={() => setInfoOpen(true)}
                  title="How to write formulas (with examples), how mapping works, and a check of this template’s formula and mapped headers"
                  className={`${btn} border-accent/40 text-accent hover:bg-accent/5`}
                >
                  <BookOpen size={14} /> Headers Formula Info
                </button>
                <button
                  type="button"
                  onClick={downloadHierarchy}
                  disabled={hierarchyDownloading || !headers.length}
                  title="Download as Excel — Read Me, All Headers (each Our Header with its marketplace headers under it), one sheet per marketplace, Formulas Explained (how and why each formula works), Our Header Mapping, Column Mapping, Title Cards, Tab Total Rows, Formula Guide and Mapping Guide"
                  className={`${btn} border-divider-light text-foreground hover:bg-card-hover disabled:opacity-40`}
                >
                  {hierarchyDownloading ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />} Download Excel
                </button>
              </>
            )}
          />
          <ListSearchSort
            className="px-4"
            query={query}
            onQuery={setQuery}
            sort={sort}
            onSort={setSort}
            placeholder="Search Our Headers and their marketplace names…"
          />
          {(marketplaces === null || !mpCount) && (
            <p className="px-4 text-[11.5px] text-subtle">
              {marketplaces === null ? 'Loading marketplaces…' : 'No marketplaces yet — add one under Market Place to give each Our Header its marketplace rows.'}
            </p>
          )}
          <HeaderMarketplaceTable
            config={config}
            setConfig={setConfig}
            marketplaces={marketplaces || []}
            shownMarketplaceIds={shownMarketplaceIds}
            query={query}
            sort={sort}
            isHiddenOf={groupsReady ? headerGroups.isHidden : () => false}
            onToggleHidden={groupsReady ? toggleHidden : null}
            onDelete={setDeleteId}
            onEdit={(id) => setModal({ mode: 'edit', id })}
            activeId={activeId}
            full={full}
          />
        </div>
      ) : (
      <div className={`space-y-4 rounded-xl border border-divider bg-background py-4 ${full ? 'min-h-0 flex-1 overflow-y-auto' : ''}`}>
        {/* Toolbar — Add always; Edit / Delete once an Our Header is ticked; then Mapped */}
        <div className="flex flex-wrap items-center gap-2 px-4">
          <button type="button" onClick={() => setModal({ mode: 'add' })} className={`${btn} border-dashed border-divider-light text-action hover:bg-action-soft`}>
            <Plus size={14} /> Add
          </button>
          {active && (
            <>
              <button type="button" onClick={() => setModal({ mode: 'edit', id: active.id })} className={`${btn} border-divider-light text-foreground hover:bg-card-hover`}>
                <Pencil size={13} /> Edit
              </button>
              {!active.reserved && (
                <button type="button" onClick={() => setDeleteId(active.id)} className={`${btn} border-neg/40 text-neg hover:bg-neg/10`}>
                  <Trash2 size={13} /> Delete
                </button>
              )}
              <span className="max-w-[14rem] truncate text-[12px] text-subtle" title={active.name}>· {active.name}</span>
            </>
          )}
          <span className="mx-1 hidden h-6 w-px bg-divider sm:block" />
          <button
            type="button"
            onClick={mapChecked}
            disabled={!active || !checked.size || saving}
            title={!active ? 'Tick one Our Header first' : !checked.size ? 'Tick the marketplace headers or Our Headers to map' : undefined}
            className="inline-flex items-center gap-1.5 rounded-full bg-action px-4 py-1.5 text-[13px] font-semibold text-white hover:bg-action-hover disabled:opacity-40"
          >
            {saving ? <Loader2 size={14} className="animate-spin" /> : <Link2 size={14} />} Mapped
          </button>
          {checked.size > 0 && (
            <button type="button" onClick={() => setChecked(new Set())} className="rounded-full px-2 py-1 text-[12px] text-subtle hover:text-foreground">Clear ticks</button>
          )}
          {groupsReady && (
            <>
              <span className="mx-1 hidden h-6 w-px bg-divider sm:block" />
              <GroupManageControls g={headerGroups} headers={headers} pickedIds={oursPicked} onAssigned={clearOursPicked} />
            </>
          )}
          {/* How formulas and mapping work + this template's own (HeaderFormulaInfoModal) */}
          <button
            type="button"
            onClick={() => setInfoOpen(true)}
            title="How to write formulas (with examples), how mapping works, and a check of this template’s formula and mapped headers"
            className={`${btn} ml-auto border-accent/40 text-accent hover:bg-accent/5`}
          >
            <BookOpen size={14} /> Headers Formula Info
          </button>
          {/* Our Headers Sheet — download to edit in Excel, upload to review and apply */}
          <span className="inline-flex items-center gap-0.5 rounded-full border border-divider-light p-0.5">
            <span className="pl-2.5 pr-1 text-[12.5px] font-semibold text-foreground">Our Headers Sheet</span>
            <button
              type="button"
              onClick={downloadSheet}
              disabled={!!sheetBusy || !headers.length}
              title="Download _id, Header Name, Type, Description and Format — edit it in Excel (Type and Format are dropdowns), then Upload it"
              className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[12.5px] font-medium text-foreground hover:bg-card-hover disabled:opacity-40"
            >
              {sheetBusy === 'download' ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />} Download
            </button>
            <button
              type="button"
              onClick={() => sheetInput.current?.click()}
              disabled={!!sheetBusy}
              title="Upload the edited sheet — each row is matched to its header by _id; you accept or decline every change before anything is updated"
              className="inline-flex items-center gap-1 rounded-full bg-action px-2.5 py-1 text-[12.5px] font-semibold text-white hover:bg-action-hover disabled:opacity-40"
            >
              {sheetBusy === 'upload' ? <Loader2 size={13} className="animate-spin" /> : <Upload size={13} />} Upload
            </button>
            <input ref={sheetInput} type="file" accept=".xlsx,.xls,.csv" onChange={uploadSheet} className="hidden" />
          </span>
          <button
            type="button"
            onClick={downloadCategories}
            disabled={catDownloading || !headers.length}
            title="Download as Excel — All Categories (the table like the screen: Mapped and Unmapped, a column per category and per marketplace), All Headers (every header with its type, format, formula, description, mappings and where it's used), then one sheet per category"
            className={`${btn} border-divider-light text-foreground hover:bg-card-hover disabled:opacity-40`}
          >
            {catDownloading ? <Loader2 size={14} className="animate-spin" /> : <Columns3 size={14} />} Download Categories
          </button>
        </div>

        {(marketplaces === null || !mpCount) && (
          <p className="px-4 text-[11.5px] text-subtle">
            {marketplaces === null ? 'Loading marketplaces…' : 'No marketplaces yet — add one under Market Place to map its headers here.'}
          </p>
        )}

        {autoImported.length > 0 && (
          <div className="mx-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-accent/30 bg-accent/5 px-3 py-2">
            <p className="min-w-0 flex-1 text-[12px] text-foreground">
              <span className="font-semibold">{autoImported.length} headers here were copied in automatically from marketplace sheets</span> — they aren&rsquo;t your own headers.
              Remove the unused ones; any already used in a Tab, Overview Tab, Graph, formula or mapping stay as your headers.
            </p>
            <button type="button" onClick={cleanupAutoImported} className="inline-flex items-center gap-1.5 rounded-full bg-accent px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-accent-hover">
              <Sparkles size={13} /> Remove auto-imported headers
            </button>
          </div>
        )}

        {/* Two lines: Categories, then Market Places */}
        <div className="space-y-2">
          {headerGroups && (
            <HeaderGroupsRow
              g={headerGroups}
              headers={headers}
              selectedIds={onGroups.map((g) => g.id)}
              onToggle={toggleGroup}
              onAll={setAllGroups}
            />
          )}
          <MarketplaceFilterRow
            items={marketplaceItems}
            selectedIds={shownMarketplaceIds}
            onToggle={toggleMarketplace}
            onAll={setAllMarketplaces}
            end={(
              <>
                <span className="text-[12.5px] font-semibold text-foreground">Show</span>
                <Chip active={view.mapped} onClick={() => toggleView('mapped')} count={mappedCount}>Mapped</Chip>
                <Chip active={view.unmapped} onClick={() => toggleView('unmapped')} count={countTotal - mappedCount}>Unmapped</Chip>
              </>
            )}
          />
        </div>

        <ListSearchSort
          className="px-4"
          query={query}
          onQuery={setQuery}
          sort={sort}
          onSort={setSort}
          placeholder="Search every column…"
          shown={headers.filter((h) => matchesQuery(h.name, query) && (!groupFilter || groupFilter.has(h.id))).length}
          total={headers.length}
        />

        <HeaderMappingTable
          headers={headers}
          ourQuery={query}
          groupFilter={groupFilter}
          oursColumns={oursColumns}
          shownMarketplaceIds={shownMarketplaceIds}
          showMapped={view.mapped}
          showUnmapped={view.unmapped}
          onViewMapped={setViewMapped}
          full={full}
          groupTag={groupTag}
          isHiddenOf={groupsReady ? headerGroups.isHidden : null}
          onToggleHidden={groupsReady ? toggleHidden : null}
          onCombine={setCombine}
          ourSort={sort}
          onOurSort={setSort}
          marketplaces={marketplaces || []}
          activeId={activeId}
          onSelect={setActiveId}
          checked={checked}
          onToggleCheck={onToggleCheck}
          onUnmap={unmap}
          onRename={renameHeader}
          onDelete={setDeleteId}
          busy={saving}
        />
      </div>
      )}

      {modal && (
        <HeaderEditModal
          key={modal.mode === 'edit' ? `edit:${modal.id}` : 'add'}
          open
          header={editTarget}
          headers={headers}
          usages={editUsages}
          marketplaces={marketplaceItems}
          onClose={() => setModal(null)}
          onSave={saveModal}
        />
      )}

      {infoOpen && (
        <HeaderFormulaInfoModal open headers={headers} groupOf={groupOfHeader} onClose={() => setInfoOpen(false)} />
      )}

      {importDiff && (
        <HeaderImportModal
          key={importDiff.fileName}
          diff={importDiff}
          onClose={() => setImportDiff(null)}
          onApply={applySheet}
        />
      )}

      <ConfirmDialog
        open={!!deleteTarget}
        title={deleteBlockedBy.length ? `“${deleteTarget?.name || ''}” can’t be deleted yet` : `Delete header “${deleteTarget?.name || ''}”?`}
        description={deleteBlockedBy.length
          ? `${deleteFamily.length ? `It or its marketplace headers (${deleteFamily.map((h) => h.name).join(', ')}) are` : 'It\'s'} used in ${deleteBlockedBy.join(', ')}. Change ${deleteBlockedBy.length === 1 ? 'that formula' : 'those formulas'} so ${deleteBlockedBy.length === 1 ? 'it no longer uses' : 'they no longer use'} it, then delete it.`
          : `${deleteFamily.length ? `Its marketplace headers go with it: ${deleteFamily.map((h) => h.name).join(', ')}. ` : ''}${deleteUsages.length
            ? `It's used in ${deleteUsages.join(', ')}. It will be removed from those Tab / Overview Tab / Graph picks.`
            : 'It isn’t used in any Tab, Overview Tab, Graph or formula.'}${deleteMappedIn.length ? ` Its mappings in ${deleteMappedIn.map((t) => t.marketplaceName).join(', ')} are removed too.` : ''}`}
        confirmLabel={deleteBlockedBy.length ? 'OK' : undefined}
        onConfirm={confirmDeleteHeader}
        onCancel={() => setDeleteId(null)}
      />
    </div>
  );
}
