// What a Text header shows of the sheet a value was read from — its
// `sheetLabel` (Template Settings › Header › Edit › "Sheet name"):
//
//   ''       — the value as it is ("SPWT2606…"): Site Id (siteIdAmount.js);
//   'prefix' — the sheet's name in front of it ("Ads-SPWT2606…");
//   'name'   — only the sheet's name ("Ads");
//   'column' — the sheet's name and the column it was read from
//              ("Ads-Campaign / Transaction ID"): Site Type.
//
// 'name' and 'column' show it for a line with a value in the mapped column,
// so each sheet's Site Type is mapped to its id column. Headers saved before
// `sheetLabel` carry `sheetPrefix` / `sheetName` (true) instead: still read.
// All pure.

export const SHEET_LABELS = [
  { value: '', label: 'No — the value as it is' },
  { value: 'prefix', label: '[sheet]-[value]' },
  { value: 'name', label: '[sheet] only' },
  { value: 'column', label: '[sheet]-[column name]' },
];
const MODES = new Set(SHEET_LABELS.map((o) => o.value));

const oneLine = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

// The header's mode — '' when it has none.
export function sheetLabelOf(header) {
  if (!header) return '';
  if (typeof header.sheetLabel === 'string') return MODES.has(header.sheetLabel) ? header.sheetLabel : '';
  if (header.sheetName) return 'name';
  if (header.sheetPrefix) return 'prefix';
  return '';
}

// Whether the mode was chosen (by the admin or an Apply) — not only left
// over from the older `sheetPrefix` / `sheetName`, or never set.
export const sheetLabelChosen = (header) => typeof header?.sheetLabel === 'string';

// The header with `mode`, without the older flags.
export function withSheetLabel(header, mode) {
  const out = { ...header, sheetLabel: MODES.has(mode) ? mode : '' };
  delete out.sheetPrefix;
  delete out.sheetName;
  return out;
}

// A value `v` read from `source` ({ sheet, column }) as `header` shows it.
export function sheetLabelled(header, source, v) {
  const mode = sheetLabelOf(header);
  if (!mode || !source?.sheet) return v;
  if (mode === 'name') return source.sheet;
  if (mode === 'column') return `${source.sheet}-${oneLine(source.column)}`;
  const text = String(v).trim();
  const prefix = `${source.sheet}-`;
  return text.startsWith(prefix) ? text : prefix + text;
}
