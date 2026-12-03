'use client';

import { useMemo, useState } from 'react';
import { Check, FileSpreadsheet, Loader2, Upload, X } from 'lucide-react';
import { ACCEPT } from '@/lib/sheet/readAnyFile';
import {
  extractSheetHeaders, headerBoxText, lineLabel, parseHeaderBox, readSheetsForHeaders,
  valueBoxText, valueSpecFromBox, withOrientation,
} from '@/lib/sheet/sheetHeaders';
import { rowOverrideFor } from '@/lib/sheet/rowOverride';
import { slotExtractedHeaders } from '@/lib/profitLoss/marketplaceHeaders';
import { keepHeaderIds } from '@/lib/profitLoss/headerIds';
import { templateLayoutFor } from '@/lib/profitLoss/paymentTemplates';
import { useToast } from '@/components/admin/Toast';
import SheetListRow from './SheetListRow';
import HeaderColumns from './HeaderColumns';

// "Header row 2 · Value rows 4–212 · 38 headers" for one saved sheet.
function savedSheetSummary(s) {
  const isCol = s.orientation === 'column';
  const unit = isCol ? 'column' : 'row';
  const lines = (s.headerIndexes?.length ? s.headerIndexes : [s.headerIndex]).filter(Boolean);
  const values = s.valueSpec ? valueBoxText(s.valueSpec) + (/-\s*(end)?\s*$/i.test(s.valueSpec) ? ' to end' : '')
    : s.valueFrom ? `${lineLabel(s.valueFrom, isCol)}–${lineLabel(s.valueTo, isCol)}` : 'none';
  return `Header ${unit}${lines.length > 1 ? 's' : ''} ${lines.map((n) => lineLabel(n, isCol)).join(', ') || '—'} · Value ${unit}s ${values} · ${(s.headers || []).length} headers`;
}

// A sheet's box texts → what extractSheetHeaders reads and what is saved.
function settingsOf(c = {}) {
  const header = parseHeaderBox(c.headerText);
  return { orientation: c.orientation || 'row', headerOk: header.ok, headerIndexes: header.indexes, valueSpec: valueSpecFromBox(c.valueText) };
}

// Step 1 of a marketplace file: upload it and see EVERY sheet in it on one
// line each, like the listing tool's sheet pickers but for as many sheets as
// the file has — tick the ones to read, and per sheet its direction (Row /
// Column) and its Header Row and Value Row (empty = auto-detect; see
// SheetListRow). Below the sheets, every ticked sheet's headers are listed
// sheet by sheet (HeaderColumns — a header in two sheets shows under both).
// "Save All Sheets" hands the result to `onSave` — per-sheet settings, each
// with its own headers, which MarketPlaceSection stores
// on the slot (in the Global Settings draft — Save New Version keeps it, and
// the version switched Live is what the dashboard uses); it reads every ticked
// sheet of an upload with exactly these settings (rowOverrideFor →
// parseAllTabs → ingestWorkbook). Nothing is kept until then; re-uploading
// replaces the pending review.
export default function SheetHeadersUploader({ slot, onSave, saving = false }) {
  const { addToast } = useToast();
  const [reading, setReading] = useState(false);
  const [pending, setPending] = useState(null); // { fileName, isPdf, sheets }
  const [cfg, setCfg] = useState({}); // { [sheetName]: { include, orientation, headerText, valueText } }
  const defaults = useMemo(() => rowOverrideFor({ ...slot, sheets: [] }), [slot]);

  async function onFile(file) {
    if (!file) return;
    setReading(true);
    try {
      const wb = await readSheetsForHeaders(file);
      if (!wb.sheets.length) { addToast(`No sheets found in ${file.name}`, 'error'); return; }
      // A known report (payment templates — e.g. Meesho's Payment file): its
      // sheets start from the settings that report needs — Disclaimer not
      // read, header row 2, values from row 4 past Meesho's formula row.
      let known = null;
      if (!wb.isPdf && wb.sheets.length > 1) {
        try {
          const seed = (await import('@/data/paymentTemplates.json')).default;
          known = templateLayoutFor(wb.sheets.map((s) => s.name), seed);
        } catch { /* no template — every sheet on auto */ }
      }
      // Start from what this slot saved last time for a same-named sheet —
      // when that was set by hand (not read, or its own rows). A sheet left
      // on auto takes the known report's settings instead.
      const prev = Object.fromEntries((slot.sheets || []).map((s) => [s.name, s]));
      const next = {};
      let fromReport = 0;
      let sheets = wb.sheets;
      for (const s of wb.sheets) {
        const own = prev[s.name];
        const ownIsSet = own && (own.include === false || own.headerIndexAuto === false || !!own.valueSpec);
        const t = known?.sheets.get(String(s.name).trim().toLowerCase());
        const p = ownIsSet || !t ? own : t;
        if (p === t && t) fromReport += 1;
        const orientation = p?.orientation === 'column' && !wb.isPdf ? 'column' : 'row';
        const savedHeaders = p && p.headerIndexAuto === false ? (p.headerIndexes?.length ? p.headerIndexes : [p.headerIndex].filter(Boolean)) : null;
        next[s.name] = {
          include: p ? p.include !== false : true,
          orientation,
          headerText: savedHeaders?.length ? headerBoxText(savedHeaders, orientation === 'column') : '',
          valueText: valueBoxText(p?.valueSpec || ''),
        };
        if (orientation === 'column') sheets = sheets.map((x) => (x.name === s.name ? withOrientation(x, 'column') : x));
      }
      setPending({ ...wb, sheets, known: fromReport ? { ...known, count: fromReport } : null });
      setCfg(next);
    } catch {
      addToast('Could not read that file', 'error');
    } finally {
      setReading(false);
    }
  }

  const results = useMemo(() => {
    if (!pending) return {};
    return Object.fromEntries(pending.sheets.map((s) => [s.name, extractSheetHeaders(s, settingsOf(cfg[s.name]), defaults)]));
  }, [pending, cfg, defaults]);

  const includedNames = pending ? pending.sheets.filter((s) => cfg[s.name]?.include !== false).map((s) => s.name) : [];
  // Every ticked sheet's own headers, listed sheet by sheet below the sheets
  // — never de-duplicated across sheets (an "Amount" in two sheets is two).
  const sheetLists = includedNames.map((n) => ({
    name: n,
    headers: results[n]?.headers || [],
    filled: new Set([...(results[n]?.filled || [])].map((h) => h.toLowerCase())),
  }));
  const headerCount = sheetLists.reduce((sum, s) => sum + s.headers.length, 0);
  const badLines = includedNames.some((n) => !settingsOf(cfg[n]).headerOk || (results[n] && !results[n].valueSpecOk));
  const allTicked = !!pending && includedNames.length === pending.sheets.length;

  const patchCfg = (name, patch) => setCfg((c) => ({ ...c, [name]: { ...c[name], ...patch } }));
  const tickAll = (include) => setCfg((c) => Object.fromEntries(Object.entries(c).map(([name, v]) => [name, { ...v, include }])));
  // Switching direction re-reads the sheet the other way — old picks don't carry over.
  const setOrientation = (name, orientation) => {
    setPending((p) => ({ ...p, sheets: p.sheets.map((s) => (s.name === name ? withOrientation(s, orientation) : s)) }));
    patchCfg(name, { orientation, headerText: '', valueText: '' });
  };

  async function saveAll() {
    const read = pending.sheets.map((s) => {
      const c = cfg[s.name] || {};
      const { headerIndexes, valueSpec } = settingsOf(c);
      const r = results[s.name];
      return {
        name: s.name,
        include: c.include !== false,
        orientation: c.orientation || 'row',
        headerIndex: r.headerIndexes[0] ?? null, // first header line — kept for older readers
        headerIndexes: r.headerIndexes,
        headerIndexAuto: !headerIndexes?.length,
        valueSpec: valueSpec && r.valueSpecOk ? valueSpec : '',
        valueFrom: r.valueFrom,
        valueTo: r.valueTo,
        headers: r.headers,
        dataCount: r.dataCount,
        // Each header's legend-line formula / description and its column
        // letter (sheetHeaders.js) — the All Marketplaces table shows them.
        formulas: r.formulas || {},
        formulaRows: r.formulaRows || [],
        cells: r.cells || {},
      };
    });
    // Every header still there keeps its Header Id ("ms-12") from this
    // file's last save; new ones are numbered by the draft (withAllHeaderIds).
    const sheets = keepHeaderIds(read, slot.sheets?.length ? slot.sheets : [{ name: slot.sheetNameHint || null, headerIds: slot.headerIds || {} }]);
    const included = sheets.filter((s) => s.include);
    // What the slot is read and mapped by is each sheet's own `headers`
    // (above). extractedHeaders is every included sheet's headers one sheet
    // after another — not de-duplicated either; only older readers of a slot
    // with no sheets fall back on it (through slotExtractedHeaders).
    const extractedHeaders = included.flatMap((s) => s.headers);
    const sampleValues = {};
    for (const s of included) {
      const r = results[s.name];
      for (const h of r.headers) {
        if (!(h in sampleValues) && Object.keys(sampleValues).length < 40 && r.samples[h]?.length) sampleValues[h] = r.samples[h];
      }
    }
    const ok = await onSave({
      sheets,
      extractedHeaders,
      sampleValues,
      sheetNameHint: included[0]?.name || '',
      sourceFileName: pending.fileName,
    });
    if (ok) setPending(null);
  }

  const saved = Array.isArray(slot.sheets) ? slot.sheets : [];
  // What was saved, sheet by sheet (a slot saved before sheets existed: its one list).
  const savedLists = saved.length
    ? saved.filter((s) => s.include !== false).map((s) => ({ name: s.name, headers: s.headers || [] }))
    : [{ name: null, headers: slotExtractedHeaders(slot) }];
  const savedCount = savedLists.reduce((sum, s) => sum + s.headers.length, 0);
  const th ='px-2 py-2 text-left text-[11px] font-semibold uppercase tracking-wide text-muted';

  return (
    <div className="mt-3 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <label className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-action px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-action-hover ${reading ? 'pointer-events-none opacity-70' : ''}`}>
          {reading ? <Loader2 size={13} className="animate-spin" /> : <Upload size={13} />} {saved.length || slot.extractedHeaders?.length ? 'Upload New File' : 'Upload File'}
          <input type="file" hidden accept={ACCEPT} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; onFile(f); }} />
        </label>
        {!pending && (saved.length > 0 || slot.extractedHeaders?.length > 0) && (
          <span className="text-[11.5px] text-subtle">
            {slot.sourceFileName ? `${slot.sourceFileName} · ` : ''}
            {saved.length ? `${saved.filter((s) => s.include !== false).length} of ${saved.length} sheets · ` : `sheet “${slot.sheetNameHint || '—'}” · `}
            {savedCount} header{savedCount === 1 ? '' : 's'}
          </span>
        )}
      </div>

      {pending ? (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <p className="min-w-0 truncate text-[12.5px] font-semibold text-foreground">
              {pending.fileName} <span className="font-normal text-subtle">· {pending.sheets.length} sheet{pending.sheets.length === 1 ? '' : 's'} — tick the ones to read</span>
            </p>
            <button type="button" onClick={() => setPending(null)} className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11.5px] text-subtle hover:bg-card-hover hover:text-foreground">
              <X size={12} /> Cancel
            </button>
          </div>

          {pending.known && (
            <p className="rounded-lg border border-action/30 bg-action-soft/40 px-3 py-2 text-[12px] text-foreground">
              Looks like the <span className="font-semibold">{pending.known.marketplace} {pending.known.label}</span> report — {pending.known.count} sheet
              {pending.known.count === 1 ? '' : 's'} set the way it needs: which sheets to read
              {pending.sheets.some((s) => cfg[s.name]?.include === false)
                ? ` (not read: ${pending.sheets.filter((s) => cfg[s.name]?.include === false).map((s) => s.name).join(', ')})`
                : ''}
              , Header Row and Value Row. Change any box if this file is different.
            </p>
          )}

          <div className="overflow-x-auto rounded-lg border border-divider bg-background">
            <table className="w-full min-w-[640px]">
              <thead className="bg-card">
                <tr>
                  <th className="w-8 px-3 py-2 text-left">
                    <input type="checkbox" checked={allTicked} onChange={(e) => tickAll(e.target.checked)} aria-label="Read every sheet" className="accent-[var(--color-action)]" />
                  </th>
                  <th className={th}>Sheet</th>
                  <th className={th}>{pending.isPdf ? '' : 'Direction'}</th>
                  <th className={th}>{pending.isPdf ? '' : 'Header Row'}</th>
                  <th className={th}>{pending.isPdf ? '' : 'Value Row'}</th>
                  <th className={`${th} text-right`}>Headers</th>
                </tr>
              </thead>
              <tbody>
                {pending.sheets.map((s) => {
                  const c = cfg[s.name] || {};
                  return (
                    <SheetListRow
                      key={s.name}
                      sheet={s}
                      c={c}
                      r={results[s.name] || { headers: [] }}
                      headerOk={settingsOf(c).headerOk}
                      isPdf={pending.isPdf}
                      onPatch={(patch) => patchCfg(s.name, patch)}
                      onOrientation={(o) => setOrientation(s.name, o)}
                    />
                  );
                })}
              </tbody>
            </table>
          </div>
          {!pending.isPdf && (
            <p className="text-[11px] text-subtle">
              Empty boxes are auto-detected (shown in grey). Header Row: e.g. <span className="font-medium text-muted">2</span>, or{' '}
              <span className="font-medium text-muted">1, 2</span> for two header rows. Value Row: the first data row, e.g.{' '}
              <span className="font-medium text-muted">4</span> (to the end), or <span className="font-medium text-muted">4-200</span>. Column sheets use letters (A, B).
            </p>
          )}

          <HeaderColumns sheets={sheetLists} file={slot.label || 'File'} />

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-divider bg-card px-3 py-2">
            <span className="text-[12px] text-muted">
              {includedNames.length} of {pending.sheets.length} sheets · <span className="font-semibold text-foreground">{headerCount} header{headerCount === 1 ? '' : 's'}</span>
            </span>
            <button
              type="button"
              onClick={saveAll}
              disabled={saving || !headerCount || badLines}
              title={badLines ? 'Fix the red Header Row / Value Row box first' : undefined}
              className="inline-flex items-center gap-1.5 rounded-full bg-action px-4 py-1.5 text-[12.5px] font-semibold text-white hover:bg-action-hover disabled:opacity-50"
            >
              {saving ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />} Save All Sheets
            </button>
          </div>
        </div>
      ) : saved.length > 0 || slot.extractedHeaders?.length > 0 ? (
        <div className="space-y-1.5">
          {saved.length > 0 && (
            <ul className="divide-y divide-divider rounded-lg border border-divider bg-background">
              {saved.map((s) => (
                <li key={s.name} className={`flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 text-[12px] ${s.include === false ? 'text-subtle' : 'text-foreground'}`}>
                  <span className={`flex min-w-0 items-center gap-1.5 truncate ${s.include === false ? 'line-through' : ''}`}><FileSpreadsheet size={12} className="shrink-0 text-subtle" /> {s.name}</span>
                  <span className="text-[11px] text-subtle">
                    {s.include === false ? 'not read' : savedSheetSummary(s)}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <HeaderColumns sheets={savedLists} file={slot.label || 'File'} />
        </div>
      ) : null}
    </div>
  );
}
