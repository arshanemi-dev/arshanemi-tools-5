// A formula and the admin's note on it, as one piece of text — the note on
// its own line starting with //, then the formula (Template Settings ›
// Header › New, the Reads From · Formula cell):
//   // Counts the orders Meesho marks Cancelled
//   COUNT([Meesho_Status], "Cancelled")
// The note is kept on the header as `formulaNote` — the admin's own, never
// shown on the dashboard. Pure.

const isNoteLine = (line) => /^\s*\/\//.test(line);

// → { note, formula } — every // line is the note, the rest the formula
// (each joined into one line).
export function splitFormulaText(text) {
  const lines = String(text ?? '').split(/\r?\n/);
  return {
    note: lines.filter(isNoteLine).map((l) => l.replace(/^\s*\/\/\s?/, '').trim()).filter(Boolean).join(' '),
    formula: lines.filter((l) => !isNoteLine(l)).map((l) => l.trim()).filter(Boolean).join(' '),
  };
}

export const joinFormulaText = (note, formula) => [
  String(note || '').trim() ? `// ${String(note).trim()}` : '',
  String(formula || '').trim(),
].filter(Boolean).join('\n');

// A note is kept to this many characters.
export const FORMULA_NOTE_MAX = 500;
