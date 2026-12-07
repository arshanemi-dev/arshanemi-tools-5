'use client';

import { Fragment, useEffect, useMemo, useState } from 'react';
import {
  Check, ChevronDown, ChevronRight, Copy, Download, ExternalLink, FileSpreadsheet, Loader2, Pencil, Plus, Search, Sigma, Store, Trash2, Upload, Wand2, X,
} from 'lucide-react';
import { useToast } from '@/components/admin/Toast';
import Modal from '@/components/admin/Modal';
import ConfirmDialog from '@/components/admin/ConfirmDialog';
import { isDuplicateName, makeFileSlot } from '@/data/templateSchema';
import { makeMarketplace, withMarketplaceAdded, withMarketplaceConfig } from '@/lib/profitLoss/versionMarketplaces';
import { formulasBySheet, headerIdTable, headerPath, withAllHeaderIds } from '@/lib/profitLoss/headerIds';
import { marketplaceTableOptions, marketplaceTableView } from '@/lib/profitLoss/marketplaceTableView';
import ColumnFilterButton from '@/components/dashboard/ColumnFilterButton';
import { withPaymentTemplates } from '@/lib/profitLoss/paymentTemplates';
import { parseFolded, toggledFold, withFolds } from '@/lib/profitLoss/foldedRows';
import SheetHeadersUploader from './SheetHeadersUploader';

// Template Settings › All Marketplaces — every marketplace, its files and
// every sheet header in ONE table, the way the admins lay it out in Excel:
//
//   Marketplace name | File Name | Formula               | Header Id
//   Meesho           | Payment   | how every sheet is    | ms-1  (short id, never changes)
//   (merged down)    | File      | formula its sheets    |   Meesho › Payment File › Order Payments › Sub Order No
//                    | (merged)  | give (merged)         | …
//
// Add / rename / delete marketplaces and files, upload a file (the same
// "Upload File → every sheet → Save All Sheets" flow as a marketplace's own
// page), see how every sheet of it is read, and fill everything in one click
// from the `payment tamplate/` sample reports. Header Ids are made from the
// path (lib/profitLoss/headerIds.js). Like every Template Settings edit,
// it all goes into the Global Settings draft — Save New Version keeps it.
//
// Every marketplace has a Show / Hide button in its cell: Hide folds its
// files and headers into one line, Show opens them again; Show all / Hide
// all beside the Marketplaces chips do every marketplace shown. Only the
// view changes — remembered in this browser (lib/profitLoss/foldedRows.js).

const LATER = ' — Save New Version to keep it';
const LIMIT = 10; // headers shown per file before "Show all"
const FOLD_KEY = 'pl-template-all-marketplaces-folded'; // the marketplaces whose files are folded away

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// A text box that only saves on Enter / leaving it (each draft edit re-checks
// the whole config, so it isn't done per key press). Escape puts it back.
function CommitInput({ value, onCommit, placeholder, className = '', inputClass = '', autoFocus = false, onDone, ...rest }) {
  const [text, setText] = useState(value ?? '');
  const [prev, setPrev] = useState(value ?? '');
  if ((value ?? '') !== prev) { setPrev(value ?? ''); setText(value ?? ''); }
  const commit = () => {
    if (text !== (value ?? '')) onCommit(text);
    onDone?.();
  };
  return (
    <span className={className}>
      <input
        value={text}
        autoFocus={autoFocus}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
          if (e.key === 'Escape') { setText(value ?? ''); onDone?.(); }
        }}
        placeholder={placeholder}
        className={`w-full rounded-md border border-divider bg-background px-2 py-1 text-[12px] focus:border-accent focus:outline-none ${inputClass}`}
        {...rest}
      />
    </span>
  );
}

// A name shown as text, with a pencil that turns it into a box.
function EditableName({ value, onCommit, className = '' }) {
  const [editing, setEditing] = useState(false);
  if (editing) {
    return <CommitInput autoFocus value={value} onCommit={onCommit} onDone={() => setEditing(false)} inputClass="font-semibold" />;
  }
  return (
    <span className={`group/name flex min-w-0 items-center gap-1 ${className}`}>
      <span className="min-w-0 break-words">{value}</span>
      <button type="button" onClick={() => setEditing(true)} title="Rename" className="shrink-0 rounded p-0.5 text-subtle opacity-0 hover:text-foreground group-hover/name:opacity-100 focus:opacity-100">
        <Pencil size={11} />
      </button>
    </span>
  );
}

function SmallButton({ onClick, title, tone = 'plain', children }) {
  const tones = {
    plain: 'border border-divider text-muted hover:bg-card-hover hover:text-foreground',
    action: 'bg-action text-white hover:bg-action-hover',
    danger: 'border border-divider text-subtle hover:border-neg/40 hover:text-neg',
  };
  return (
    <button type="button" onClick={onClick} title={title} className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${tones[tone]}`}>
      {children}
    </button>
  );
}

function HeaderIdCell({ h, onCopy }) {
  const path = headerPath(h);
  const formula = [h.formula, h.note].filter(Boolean).join(' · ');
  return (
    <div className="group/id min-w-0">
      <div className="flex min-w-0 items-center gap-1.5">
        {h.hid ? (
          <>
            <code className="min-w-0 truncate rounded bg-action-soft px-1.5 py-0.5 font-mono text-[11.5px] font-semibold text-action" title={h.hid}>{h.hid}</code>
            <button type="button" onClick={() => onCopy(h.hid)} title="Copy Header Id" className="shrink-0 rounded p-0.5 text-subtle opacity-0 hover:text-foreground group-hover/id:opacity-100 focus:opacity-100">
              <Copy size={11} />
            </button>
          </>
        ) : (
          <span className="rounded border border-dashed border-divider-light px-1.5 py-0.5 text-[11px] text-subtle" title="Saved before Header Ids existed — use Generate Ids above">No id yet</span>
        )}
      </div>
      <p className="mt-0.5 truncate text-[11px] text-subtle" title={`${path}${h.cell ? ` · column ${h.cell}` : ''}`}>
        {path}{h.cell ? <span className="text-subtle/80"> · col {h.cell}</span> : null}
      </p>
      {formula && (
        <p className="mt-0.5 flex min-w-0 items-start gap-1 text-[11px] text-foreground" title={formula}>
          <Sigma size={11} className="mt-[2px] shrink-0 text-subtle" />
          <span className="min-w-0 truncate font-mono">{formula}</span>
        </p>
      )}
    </div>
  );
}

function Auto() {
  return <span className="ml-1 text-[9px] font-normal uppercase text-subtle" title="Found by auto-detect">auto</span>;
}

// A file's whole reading, nothing folded away (lib/sheet/sheetSummary.js):
//   - one line: how many sheets the file has, read, skipped; headers; formulas
//   - a table of EVERY sheet: Header row, Formula row, Value rows, the value
//     rows the sample really had, and how many headers (in which columns)
//   - one short sentence per read sheet
//   - every formula, sheet by sheet, with its Header Id.
function FileDetails({ file }) {
  if (!file.reading.length) {
    return (
      <p className="text-[11px] text-subtle">
        {file.headers.length
          ? 'Saved before sheet settings were kept — re-upload the file to see how each sheet is read.'
          : 'Upload the file to see how each of its sheets is read.'}
      </p>
    );
  }
  const read = file.reading.filter((r) => r.include);
  const skipped = file.reading.length - read.length;
  const groups = formulasBySheet(file);
  const formulaCount = groups.reduce((n, g) => n + g.list.length, 0);
  const at = (r, text) => (text && r.unit === 'column' ? `col ${text}` : text);
  const mth = 'px-1.5 py-1 text-left font-semibold text-muted';
  const mtd = 'px-1.5 py-1 align-top';

  return (
    <div className="space-y-2">
      <p className="flex flex-wrap items-center gap-x-1 text-[11px] text-muted">
        <FileSpreadsheet size={11} />
        <span className="font-semibold text-foreground">{plural(file.reading.length, 'sheet')} in the file</span>
        · {read.length} read · {skipped} skipped · {plural(file.headers.length, 'header')} · {plural(formulaCount, 'formula')}
      </p>

      <div className="overflow-x-auto rounded-md border border-divider bg-background">
        <table className="w-full text-[10.5px] tabular-nums">
          <thead className="bg-card">
            <tr>
              <th className={mth}>Sheet</th>
              <th className={mth}>Header row</th>
              <th className={mth}>Formula row</th>
              <th className={mth}>Value rows</th>
              <th className={mth}>In sample</th>
              <th className={`${mth} text-right`}>Headers</th>
            </tr>
          </thead>
          <tbody>
            {file.reading.map((r, i) => (r.include ? (
              <tr key={`${r.name}:${i}`} className="border-t border-divider">
                <td className={`${mtd} font-semibold text-foreground`} title="Read">
                  <Check size={10} className="mr-1 inline text-action" />{r.name ?? 'Sheet'}
                </td>
                <td className={mtd}>{at(r, r.headerAt) || '—'}{r.auto.header && <Auto />}</td>
                <td className={mtd}>{at(r, r.formulaAt) || '—'}</td>
                <td className={mtd}>{at(r, r.dataAt) || '—'}{r.auto.data && r.dataAt && <Auto />}</td>
                <td className={`${mtd} text-subtle`}>
                  {r.sampleAt
                    ? `${r.sampleAt} (${r.dataCount.toLocaleString('en-IN')})`
                    : <span title="This sample file has no data rows in this sheet. The sheet is still read every time — a month with data is read in full.">empty this time</span>}
                </td>
                <td className={`${mtd} text-right`}>
                  <span className="font-semibold text-foreground">{r.headerCount}</span>
                  {r.span && <span className="block text-subtle">{r.span.replace(/^(columns|rows) /, '')}</span>}
                </td>
              </tr>
            ) : (
              <tr key={`${r.name}:${i}`} className="border-t border-divider text-subtle">
                <td className={mtd}>
                  <X size={10} className="mr-1 inline" /><span className="line-through">{r.name ?? 'Sheet'}</span>
                </td>
                <td className={mtd} colSpan={5}>not read (skipped)</td>
              </tr>
            )))}
          </tbody>
        </table>
      </div>

      <ul className="space-y-0.5">
        {read.map((r, i) => (
          <li key={`${r.name}:${i}`} className="text-[11px] leading-snug text-subtle">
            <span className="font-semibold text-muted">{r.name ?? 'Sheet'}:</span> {r.summary}
          </li>
        ))}
      </ul>

      {groups.length > 0 && (
        <div>
          <p className="mb-1 flex items-center gap-1 text-[11px] font-semibold text-muted">
            <Sigma size={11} /> {plural(formulaCount, 'formula')} from the sheets
          </p>
          <div className="space-y-1.5">
            {groups.map((g) => (
              <div key={g.sheet ?? '—'}>
                <p className="text-[10.5px] font-semibold uppercase tracking-wide text-subtle">{g.sheet ?? 'Sheet'} · {g.list.length}</p>
                <ul className="space-y-0.5">
                  {g.list.map((h) => (
                    <li key={h.key} className="text-[11px] leading-snug">
                      {h.hid && <code className="mr-1 rounded bg-action-soft px-1 font-mono text-[10px] text-action">{h.hid}</code>}
                      <span className="text-muted">{h.label}:</span>{' '}
                      <span className="font-mono text-foreground">{[h.formula, h.note].filter(Boolean).join(' · ')}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// `seed` = data/paymentTemplates.json (loaded when the button is clicked —
// it isn't needed anywhere else), null while loading.
function PaymentTemplatesModal({ open, seed, error, config, onApply, onClose }) {
  const result = useMemo(() => (open && seed ? withPaymentTemplates(config, seed) : null), [open, seed, config]);
  const toAdd = result ? result.counts.add + result.counts.fill + result.counts.update : 0;
  const badge = {
    add: ['New file', 'bg-action-soft text-action'],
    fill: ['Fill in headers', 'bg-accent/10 text-foreground'],
    update: ['Add missing sheets', 'bg-accent/10 text-foreground'],
    keep: ['Reads every sheet — kept', 'bg-card-hover text-subtle'],
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Add from Payment Templates"
      maxWidth="max-w-2xl"
      footer={(
        <>
          <button type="button" onClick={onClose} className="flex-1 rounded-full border border-divider px-4 py-2 text-sm font-medium text-muted hover:bg-card-hover">Cancel</button>
          <button
            type="button"
            disabled={!toAdd}
            onClick={() => onApply(seed, result.counts)}
            className="flex-1 rounded-full bg-action px-4 py-2 text-sm font-semibold text-white hover:bg-action-hover disabled:opacity-50"
          >
            {!result ? 'Loading…' : toAdd ? `Add ${plural(toAdd, 'file')}` : 'Nothing to add'}
          </button>
        </>
      )}
    >
      <p className="text-[13px] text-muted">
        Marketplaces, files and every sheet&rsquo;s headers, read from the sample reports in <span className="font-medium text-foreground">payment tamplate/</span> with
        the right Header Row / Value Row for each sheet (Meesho&rsquo;s formula row, Flipkart&rsquo;s two header rows) — every sheet each
        report needs for profit &amp; loss. It only adds: a file you already have that reads fewer sheets gets the missing ones; the sheets it
        already reads, its mappings and Header Ids stay as they are.
      </p>
      {error ? (
        <p className="text-sm text-neg">The payment templates could not be loaded — reload the page to try again.</p>
      ) : !result ? (
        <div className="flex justify-center py-6 text-muted"><Loader2 size={20} className="animate-spin" /></div>
      ) : (
        <ul className="space-y-3">
          {result.plan.map((m) => (
            <li key={m.name} className="rounded-lg border border-divider bg-background p-3">
              <p className="mb-1.5 flex items-center gap-2 text-[13px] font-semibold text-foreground">
                <Store size={13} /> {m.name}
                <span className={`rounded-full px-2 py-0.5 text-[10.5px] font-medium ${m.isNew ? 'bg-action-soft text-action' : 'bg-card-hover text-subtle'}`}>
                  {m.isNew ? 'New marketplace' : 'Already here'}
                </span>
              </p>
              <ul className="space-y-1">
                {m.files.map((f) => (
                  <li key={f.label} className="text-[12px]">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-foreground">{f.label} <span className="text-subtle">· {plural(f.sheets, 'sheet')} · {plural(f.headers, 'header')}</span></span>
                      <span className={`rounded-full px-2 py-0.5 text-[10.5px] font-medium ${badge[f.action][1]}`}>
                        {f.action === 'update' ? `Add ${plural(f.missing.length, 'missing sheet')}` : badge[f.action][0]}
                      </span>
                    </div>
                    {f.missing.length > 0 && (
                      <p className="mt-0.5 text-[11px] text-subtle">
                        {f.action === 'update' ? 'Adds: ' : 'Sheets: '}{f.missing.join(', ')}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}

export default function MarketplaceFilesSection({ draft, onRenameMarketplace, onDeleteMarketplace, onOpenMarketplace }) {
  const { addToast } = useToast();
  const { config, setConfig } = draft;
  const marketplaces = useMemo(() => config.marketplaces || [], [config.marketplaces]);
  const table = useMemo(() => headerIdTable(marketplaces), [marketplaces]);

  const [q, setQ] = useState('');
  // The marketplaces shown (the chips above the table; null = all), each
  // column's filter + sort (the funnel in its head — like the other tables):
  // lib/profitLoss/marketplaceTableView.js.
  const [mpIds, setMpIds] = useState(null);
  const [filters, setFilters] = useState({}); // { mp | file | formula | header: { values } | null }
  const [sort, setSort] = useState(null); // { key, dir: 'asc' | 'desc' }
  const [menuOpen, setMenuOpen] = useState(false); // a funnel menu is open — the table makes room for it
  const [openFiles, setOpenFiles] = useState(() => new Set()); // files showing every header
  // The marketplaces whose files are folded away (their Show / Hide button,
  // Show all / Hide all) — all open by default, remembered in this browser.
  const [folded, setFolded] = useState(() => new Set());
  useEffect(() => {
    try { setFolded(parseFolded(window.localStorage.getItem(FOLD_KEY))); } catch { /* keep the default */ } // eslint-disable-line react-hooks/set-state-in-effect
  }, []);
  const changeFolds = (change) => setFolded((prev) => {
    const next = change(prev);
    if (next !== prev) {
      try { window.localStorage.setItem(FOLD_KEY, JSON.stringify([...next])); } catch { /* ignore */ }
    }
    return next;
  });
  const toggleFold = (id) => changeFolds((prev) => toggledFold(prev, id));
  const [uploadFor, setUploadFor] = useState(null); // { mpId, slotId }
  const [deletingFile, setDeletingFile] = useState(null); // { mpId, slotId, label, mpName }
  const [seedOpen, setSeedOpen] = useState(false);
  const [seed, setSeed] = useState(null);
  const [seedError, setSeedError] = useState(false);
  const [downloading, setDownloading] = useState(false);

  function openSeed() {
    setSeedOpen(true);
    if (seed) return;
    setSeedError(false);
    import('@/data/paymentTemplates.json')
      .then((m) => setSeed(m.default || m))
      .catch(() => setSeedError(true));
  }

  const toggleIn = (setter, id) => setter((s) => {
    const next = new Set(s);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  // ── edits (all into the draft) ────────────────────────────────────────────
  const patchSlots = (mpId, fn) => setConfig((c) => withMarketplaceConfig(c, mpId, (mc) => ({ ...mc, fileSlots: fn(mc.fileSlots || []) })));
  const slotsOf = (mpId) => marketplaces.find((m) => m.id === mpId)?.fileSlots || [];

  function addMarketplace() {
    const taken = new Set(marketplaces.map((m) => String(m.name || '').trim().toLowerCase()));
    let n = marketplaces.length + 1;
    while (taken.has(`marketplace ${n}`)) n += 1;
    const entry = makeMarketplace(`Marketplace ${n}`);
    setConfig((c) => withMarketplaceAdded(c, entry));
    addToast(`“${entry.name}” added — rename it, then add its files${LATER}`);
  }

  function addFile(mpId) {
    const slots = slotsOf(mpId);
    const taken = new Set(slots.map((s) => String(s.label || '').trim().toLowerCase()));
    let n = slots.length + 1;
    while (taken.has(`file ${n}`)) n += 1;
    patchSlots(mpId, (list) => [...list, makeFileSlot(`File ${n}`, 'aux')]);
    changeFolds((prev) => withFolds(prev, [mpId], false)); // the new file is in view
  }

  function renameFile(mpId, slotId, label) {
    const name = label.trim();
    if (!name) return;
    if (isDuplicateName(slotsOf(mpId), slotId, name, 'label')) { addToast(`This marketplace already has a file named “${name}”`, 'error'); return; }
    patchSlots(mpId, (list) => list.map((s) => (s.id === slotId ? { ...s, label: name } : s)));
  }


  function confirmDeleteFile() {
    const d = deletingFile;
    if (!d) return;
    patchSlots(d.mpId, (list) => list.filter((s) => s.id !== d.slotId));
    addToast(`“${d.label}” deleted from ${d.mpName}${LATER}`);
    setDeletingFile(null);
  }

  // Same as a marketplace's own page: the slot takes every sheet's settings
  // and headers; nothing is mapped automatically.
  function saveSheets(slotPatch) {
    const u = uploadFor;
    if (!u) return false;
    patchSlots(u.mpId, (list) => list.map((s) => (s.id === u.slotId ? { ...s, ...slotPatch } : s)));
    const read = (slotPatch.sheets || []).filter((s) => s.include);
    const n = read.reduce((sum, s) => sum + (s.headers || []).length, 0);
    addToast(`${plural(n, 'header')} from ${plural(read.length, 'sheet')} kept${LATER}`);
    setUploadFor(null);
    return true;
  }

  function applySeed(templates, counts) {
    setConfig((c) => withPaymentTemplates(c, templates).config);
    setSeedOpen(false);
    const bits = [
      counts.marketplaces ? plural(counts.marketplaces, 'marketplace') : '',
      counts.add ? plural(counts.add, 'file') : '',
      counts.fill ? `${plural(counts.fill, 'file')} filled in` : '',
      counts.update ? `missing sheets added to ${plural(counts.update, 'file')}` : '',
    ].filter(Boolean).join(', ');
    addToast(`Added from Payment Templates: ${bits}${LATER}`);
  }

  async function download() {
    setDownloading(true);
    try {
      const { downloadHeaderIdsWorkbook } = await import('@/lib/sheet/headerIdsWorkbook');
      await downloadHeaderIdsWorkbook(table);
    } catch {
      addToast('Could not make the Excel file', 'error');
    } finally {
      setDownloading(false);
    }
  }

  const copy = (text) => {
    navigator.clipboard?.writeText(text).then(() => addToast(`Copied ${text}`)).catch(() => addToast('Could not copy', 'error'));
  };

  // ── what's shown (marketplaces picked, column filters + sorts, search) ───
  const s = q.trim().toLowerCase();
  // (A marketplace deleted while picked drops out of the pick.)
  const picked = useMemo(() => {
    if (!mpIds) return null;
    const ids = new Set(table.filter((m) => mpIds.has(m.id)).map((m) => m.id));
    return ids.size ? ids : null;
  }, [mpIds, table]);
  const view = useMemo(() => marketplaceTableView(table, { mpIds: picked, filters, sort, search: q }), [table, picked, filters, sort, q]);
  const filterCount = Object.values(filters).filter((x) => x?.values).length;
  const foldable = view.filter((m) => m.files.length > 0).map((m) => m.id); // what Show all / Hide all do
  // A header / sheet filter shows every header it keeps — no "Show all" row.
  const narrowedHeaders = !!(s || filters.header?.values || filters.formula?.values);
  const shownCount = {
    mp: view.length,
    file: view.reduce((n, m) => n + m.files.length, 0),
    formula: new Set(view.flatMap((m) => m.files.flatMap((f) => f.matched.map((h) => `${f.id}|${h.sheet}`)))).size,
    header: view.reduce((n, m) => n + m.files.reduce((k, f) => k + f.matched.length, 0), 0),
  };
  const togglePick = (id) => setMpIds((prev) => {
    const next = new Set(prev || []);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next.size ? next : null;
  });
  const clearFilters = () => { setFilters({}); setSort(null); setMpIds(null); };
  // One column head: its name, how many it shows, and its funnel (sort A → Z
  // / Z → A, then search + tick the values to keep).
  const head = (key, label, countTitle, extra = null) => (
    <div className="flex min-w-0 items-center gap-1.5">
      <span className="min-w-0 truncate">{label}</span>
      <span className="text-[10.5px] font-normal normal-case tabular-nums tracking-normal text-subtle" title={countTitle}>· {shownCount[key]}</span>
      {extra}
      <ColumnFilterButton
        label={label}
        filter={filters[key]}
        getOptions={() => marketplaceTableOptions(table, key, { mpIds: picked })}
        onChange={(next) => setFilters((prev) => ({ ...prev, [key]: next }))}
        onOpenChange={setMenuOpen}
        size={13}
        sortDir={sort?.key === key ? sort.dir : null}
        onSort={(dir) => setSort(dir ? { key, dir } : null)}
        wide={key === 'header' || key === 'formula'}
      />
    </div>
  );

  const totals = useMemo(() => {
    const files = table.flatMap((m) => m.files);
    const headers = files.flatMap((f) => f.headers);
    return {
      marketplaces: table.length,
      files: files.length,
      sheets: files.reduce((n, f) => n + f.sheetCount, 0),
      headers: headers.length,
      formulas: headers.filter((h) => h.formula || h.note).length,
      noId: headers.filter((h) => !h.hid).length,
    };
  }, [table]);

  // Headers saved before Header Ids existed get theirs here, in one go.
  function generateIds() {
    const n = totals.noId;
    setConfig((c) => withAllHeaderIds(c));
    addToast(`${plural(n, 'Header Id')} made${LATER}`);
  }

  const uploadSlot = uploadFor ? slotsOf(uploadFor.mpId).find((x) => x.id === uploadFor.slotId) : null;
  const uploadMp = uploadFor ? marketplaces.find((m) => m.id === uploadFor.mpId) : null;

  const td = 'border border-divider px-3 py-2 align-top';
  const th = 'border border-divider bg-card px-3 py-2 text-left text-[11.5px] font-semibold uppercase tracking-wide text-muted';

  return (
    <div id="section-all-marketplaces" className="scroll-mt-24 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg font-bold text-foreground">All Marketplaces</h2>
          <p className="mt-0.5 max-w-3xl text-[12.5px] text-subtle">
            Every marketplace, its files and each sheet header with its own Header Id — short and made automatically (Meesho ms-1, ms-2 …,
            Flipkart fl-1 …), it never changes — and its path Marketplace › File › Sheet › Header.
            Add, rename or delete marketplaces and files here, and upload a file to read its sheets.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={openSeed} className="inline-flex items-center gap-1.5 rounded-full border border-divider px-3 py-1.5 text-[12.5px] font-medium text-foreground hover:bg-card-hover">
            <Wand2 size={14} /> Add from Payment Templates
          </button>
          <button type="button" onClick={download} disabled={downloading || !totals.marketplaces} className="inline-flex items-center gap-1.5 rounded-full border border-divider px-3 py-1.5 text-[12.5px] font-medium text-foreground hover:bg-card-hover disabled:opacity-50">
            {downloading ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />} Download Excel
          </button>
          <button type="button" onClick={addMarketplace} className="inline-flex items-center gap-1.5 rounded-full bg-action px-3 py-1.5 text-[12.5px] font-semibold text-white hover:bg-action-hover">
            <Plus size={14} /> Add Marketplace
          </button>
        </div>
      </div>

      {totals.noId > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-action/30 bg-action-soft/40 px-3 py-2">
          <p className="min-w-0 flex-1 text-[12px] text-foreground">
            <span className="font-semibold">{plural(totals.noId, 'header')}</span> {totals.noId === 1 ? 'was' : 'were'} saved before Header Ids existed and {totals.noId === 1 ? 'has' : 'have'} no id yet.
          </p>
          <button type="button" onClick={generateIds} className="rounded-full bg-action px-3 py-1 text-[12px] font-semibold text-white hover:bg-action-hover">
            Generate Ids
          </button>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[12px] text-subtle">
          {plural(totals.marketplaces, 'marketplace')} · {plural(totals.files, 'file')} · {plural(totals.sheets, 'sheet')} ·{' '}
          <span className="font-semibold text-foreground">{plural(totals.headers, 'header')}</span> · {plural(totals.formulas, 'formula')}
        </p>
        <div className="relative w-full max-w-xs">
          <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-subtle" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search marketplace, file, header, id, formula…"
            className="w-full rounded-full border border-divider bg-background py-1.5 pl-8 pr-8 text-[12.5px] focus:border-accent focus:outline-none"
          />
          {q && (
            <button type="button" onClick={() => setQ('')} aria-label="Clear search" className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-subtle hover:text-foreground">
              <X size={13} />
            </button>
          )}
        </div>
      </div>

      {table.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Marketplaces shown">
          <span className="mr-1 text-[11.5px] font-semibold uppercase tracking-wide text-subtle">Marketplaces</span>
          <button
            type="button"
            onClick={() => setMpIds(null)}
            aria-pressed={!picked}
            className={`rounded-full border px-3 py-1 text-[12px] font-medium ${!picked ? 'border-action bg-action text-white' : 'border-divider text-muted hover:bg-card-hover'}`}
          >
            All · {table.length}
          </button>
          {table.map((m) => {
            const on = !!picked?.has(m.id);
            const headers = m.files.reduce((n, f) => n + f.headers.length, 0);
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => togglePick(m.id)}
                aria-pressed={on}
                title={`${m.name}: ${plural(m.files.length, 'file')} · ${plural(headers, 'header')}`}
                className={`rounded-full border px-3 py-1 text-[12px] font-medium ${on ? 'border-action bg-action text-white' : 'border-divider text-foreground hover:bg-card-hover'}`}
              >
                {m.name} <span className={`tabular-nums ${on ? 'text-white/80' : 'text-subtle'}`}>· {headers}</span>
              </button>
            );
          })}
          {foldable.length > 0 && (
            <span className="ml-auto inline-flex items-center gap-0.5 rounded-full border border-divider p-0.5" title="Open or fold the files of every marketplace shown">
              <span className="pl-2.5 pr-1 text-[12px] font-semibold text-foreground">Files</span>
              <button
                type="button"
                onClick={() => changeFolds((prev) => withFolds(prev, foldable, false))}
                disabled={!foldable.some((id) => folded.has(id))}
                className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[12px] font-medium text-foreground hover:bg-card-hover disabled:opacity-40"
              >
                <ChevronDown size={13} /> Show all
              </button>
              <button
                type="button"
                onClick={() => changeFolds((prev) => withFolds(prev, foldable, true))}
                disabled={foldable.every((id) => folded.has(id))}
                className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[12px] font-medium text-foreground hover:bg-card-hover disabled:opacity-40"
              >
                <ChevronRight size={13} /> Hide all
              </button>
            </span>
          )}
        </div>
      )}

      {(filterCount > 0 || sort || picked) && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-link/30 bg-link/5 px-3 py-1.5 text-[12px] text-foreground">
          <span>
            Showing {plural(shownCount.mp, 'marketplace')} · {plural(shownCount.file, 'file')} · {plural(shownCount.header, 'header')}
            {filterCount > 0 && <span className="text-subtle"> — {plural(filterCount, 'column filter')} on</span>}
            {sort && <span className="text-subtle"> — sorted {sort.dir === 'asc' ? 'A → Z' : 'Z → A'}</span>}
          </span>
          <button type="button" onClick={clearFilters} className="inline-flex items-center gap-1 rounded-full border border-divider px-2.5 py-0.5 text-[11.5px] font-medium text-muted hover:bg-card-hover">
            <X size={12} /> Clear all
          </button>
        </div>
      )}

      {!table.length ? (
        <div className="flex flex-col items-center gap-4 rounded-xl border border-dashed border-divider-light bg-background px-6 py-12 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-action-soft text-action"><Store size={22} /></div>
          <div>
            <h3 className="text-base font-bold text-foreground">No marketplaces yet</h3>
            <p className="mt-1 max-w-md text-sm text-muted">Add one, or add Meesho, Flipkart, Myntra and Amazon with all their files and headers from the payment templates.</p>
          </div>
          <div className="flex flex-wrap justify-center gap-2">
            <button type="button" onClick={openSeed} className="inline-flex items-center gap-1.5 rounded-full border border-divider px-4 py-2 text-sm text-foreground hover:bg-card-hover">
              <Wand2 size={15} /> Add from Payment Templates
            </button>
            <button type="button" onClick={addMarketplace} className="inline-flex items-center gap-1.5 rounded-full bg-action px-4 py-2 text-sm font-semibold text-white hover:bg-action-hover">
              <Plus size={15} /> Add Marketplace
            </button>
          </div>
        </div>
      ) : !view.length ? (
        <p className="rounded-lg border border-divider bg-background py-8 text-center text-[13px] text-subtle">
          Nothing matches{q ? ` “${q}”` : ' these filters'}.{' '}
          <button type="button" onClick={() => { clearFilters(); setQ(''); }} className="font-medium text-action hover:underline">Clear</button>
        </p>
      ) : (
        <div data-table-scroll className={`max-h-[75vh] overflow-auto rounded-xl border border-divider bg-background ${menuOpen ? 'min-h-[32rem]' : ''}`}>
          <table className="w-full min-w-[1250px] table-fixed border-collapse text-[12.5px]">
            <colgroup>
              <col className="w-[12%]" />
              <col className="w-[13%]" />
              <col className="w-[45%]" />
              <col className="w-[30%]" />
            </colgroup>
            <thead className="sticky top-0 z-10">
              <tr>
                <th className={th}>{head('mp', 'Marketplace name', 'Marketplaces shown')}</th>
                <th className={th}>{head('file', 'File Name', 'Files shown')}</th>
                <th className={th}>{head('formula', 'Formula', 'Sheets shown — the funnel picks sheets')}</th>
                <th className={th}>{head('header', 'Header Id', 'Headers shown — the funnel picks header names', <span className="truncate font-normal normal-case tracking-normal text-subtle">— Marketplace › File › Sheet › Header</span>)}</th>
              </tr>
            </thead>
            <tbody>
              {view.map((m) => {
                // Each file's rows: its shown headers, plus a "Show all" row.
                const fileRows = m.files.map((f) => {
                  const all = narrowedHeaders || openFiles.has(f.id);
                  const shown = all ? f.matched : f.matched.slice(0, LIMIT);
                  const toggle = !narrowedHeaders && f.matched.length > LIMIT;
                  return { f, shown, toggle, count: Math.max(1, shown.length + (toggle ? 1 : 0)) };
                });
                const isFolded = fileRows.length > 0 && folded.has(m.id);
                const mpSpan = isFolded ? 1 : fileRows.reduce((n, x) => n + x.count, 0) || 1;
                const full = table.find((x) => x.id === m.id); // every file, not only the ones the search shows
                const mpHeaders = (full?.files || []).reduce((n, f) => n + f.headers.length, 0);

                const mpCell = (
                  <td rowSpan={mpSpan} className={`${td} bg-card/40`}>
                    <div className="sticky top-11 space-y-2">
                      <EditableName value={m.name} onCommit={(v) => v.trim() && onRenameMarketplace(m.id, v.trim())} className="text-[13.5px] font-bold text-foreground" />
                      <p className="text-[11px] text-subtle">{plural(full?.files.length || 0, 'file')} · {plural(mpHeaders, 'header')}</p>
                      {fileRows.length > 0 && (
                        <button
                          type="button"
                          onClick={() => toggleFold(m.id)}
                          aria-expanded={!isFolded}
                          title={isFolded ? `Show ${m.name}'s files and headers` : `Hide ${m.name}'s files and headers`}
                          className="inline-flex w-fit items-center gap-1 rounded-full border border-divider px-2 py-0.5 text-[11px] font-medium text-foreground hover:bg-card-hover"
                        >
                          {isFolded ? <ChevronRight size={12} /> : <ChevronDown size={12} />} {isFolded ? 'Show' : 'Hide'} {plural(fileRows.length, 'file')}
                        </button>
                      )}
                      <div className="flex flex-wrap gap-1">
                        <SmallButton tone="action" onClick={() => addFile(m.id)} title="Add a file to this marketplace"><Plus size={11} /> File</SmallButton>
                        {onOpenMarketplace && (
                          <SmallButton onClick={() => onOpenMarketplace(m.id)} title="Open this marketplace's page (row settings, mapping)"><ExternalLink size={11} /> Open</SmallButton>
                        )}
                        <SmallButton tone="danger" onClick={() => onDeleteMarketplace(m.id)} title="Delete marketplace"><Trash2 size={11} /></SmallButton>
                      </div>
                    </div>
                  </td>
                );

                if (isFolded) {
                  const hiddenHeaders = fileRows.reduce((n, x) => n + x.f.matched.length, 0);
                  return (
                    <tr key={m.id}>
                      {mpCell}
                      <td colSpan={3} className={`${td} text-[12px] text-subtle`}>
                        <span className="mr-2">{plural(fileRows.length, 'file')} · {plural(hiddenHeaders, 'header')} hidden: {fileRows.map((x) => x.f.label).join(', ')}</span>
                        <button type="button" onClick={() => toggleFold(m.id)} className="inline-flex items-center gap-1 font-medium text-action hover:underline">
                          <ChevronRight size={12} /> Show
                        </button>
                      </td>
                    </tr>
                  );
                }

                if (!fileRows.length) {
                  return (
                    <tr key={m.id}>
                      {mpCell}
                      <td colSpan={3} className={`${td} text-center text-[12px] text-subtle`}>
                        No files yet —{' '}
                        <button type="button" onClick={() => addFile(m.id)} className="font-medium text-action hover:underline">add one</button>
                      </td>
                    </tr>
                  );
                }

                return (
                  <Fragment key={m.id}>
                    {fileRows.map(({ f, shown, toggle, count }, fi) => Array.from({ length: count }, (_, i) => {
                      const h = shown[i];
                      return (
                        <tr key={`${f.id}:${i}`} className="hover:bg-card-hover/40">
                          {fi === 0 && i === 0 && mpCell}
                          {i === 0 && (
                            <td rowSpan={count} className={td}>
                              <div className="sticky top-11 space-y-1.5">
                                <EditableName value={f.label} onCommit={(v) => renameFile(m.id, f.id, v)} className="text-[12.5px] font-semibold text-foreground" />
                                <p className="break-all text-[11px] text-subtle" title={f.sourceFileName || undefined}>
                                  {f.sourceFileName || 'No file uploaded yet'}
                                </p>
                                <p className="text-[11px] text-subtle">
                                  {f.reading.length > f.sheetCount ? `${f.sheetCount} of ${plural(f.reading.length, 'sheet')} read` : plural(f.sheetCount, 'sheet')} · {plural(f.headers.length, 'header')}
                                </p>
                                <div className="flex flex-wrap gap-1">
                                  <SmallButton tone="action" onClick={() => setUploadFor({ mpId: m.id, slotId: f.id })} title="Upload a sample of this file to read its sheets">
                                    <Upload size={11} /> {f.sheetCount ? 'Re-upload' : 'Upload'}
                                  </SmallButton>
                                  <SmallButton tone="danger" onClick={() => setDeletingFile({ mpId: m.id, slotId: f.id, label: f.label, mpName: m.name })} title="Delete file">
                                    <Trash2 size={11} />
                                  </SmallButton>
                                </div>
                              </div>
                            </td>
                          )}
                          {i === 0 && (
                            <td rowSpan={count} className={td}>
                              <div className="sticky top-11">
                                <FileDetails file={f} />
                              </div>
                            </td>
                          )}
                          <td className={td}>
                            {h ? (
                              <HeaderIdCell h={h} onCopy={copy} />
                            ) : toggle && i === shown.length ? (
                              <button type="button" onClick={() => toggleIn(setOpenFiles, f.id)} className="text-[11.5px] font-medium text-action hover:underline">
                                {openFiles.has(f.id) ? 'Show less' : `Show all ${f.matched.length} headers`}
                              </button>
                            ) : (
                              <span className="text-[11.5px] text-subtle">
                                No headers yet —{' '}
                                <button type="button" onClick={() => setUploadFor({ mpId: m.id, slotId: f.id })} className="font-medium text-action hover:underline">upload the file</button>
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    }))}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <Modal
        open={!!uploadSlot}
        onClose={() => setUploadFor(null)}
        title={uploadSlot ? `${uploadMp?.name || 'Marketplace'} › ${uploadSlot.label} — Upload File` : ''}
        maxWidth="max-w-5xl"
      >
        {uploadSlot && (
          <>
            <p className="-mb-2 text-[12px] text-subtle">
              Pick a sample of this file. Every sheet is listed — tick the ones to read and fix a sheet&rsquo;s Header Row / Value Row if needed
              (e.g. Meesho Payments: header 2, value 4). A formula row between them is kept as each header&rsquo;s formula.
            </p>
            <SheetHeadersUploader key={uploadSlot.id} slot={uploadSlot} onSave={async (payload) => saveSheets(payload)} />
          </>
        )}
      </Modal>

      <PaymentTemplatesModal open={seedOpen} seed={seed} error={seedError} config={config} onApply={applySeed} onClose={() => setSeedOpen(false)} />

      <ConfirmDialog
        open={!!deletingFile}
        title={`Delete file “${deletingFile?.label || ''}” from ${deletingFile?.mpName || ''}?`}
        description="Its sheets, headers and column mappings go with it. Save New Version keeps the change; versions saved before still have it."
        onConfirm={confirmDeleteFile}
        onCancel={() => setDeletingFile(null)}
      />
    </div>
  );
}
