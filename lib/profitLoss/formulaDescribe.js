// A formula in one short line of plain words — what Template Settings' New
// tables show above a formula that has no // note of the admin's own:
//   COUNT([Meesho_Status], "Cancelled")              → Count where Status is Cancelled
//   [Meesho_All Orders]-[Meesho_Cancelled]            → All Orders minus Cancelled
//   ([Meesho_Customer Return]*100)/[Meesho_Dispatch Order]
//                                                     → Customer Return as a % of Dispatch Order
//   TOTAL([Meesho_Final P&L])/[Meesho_Dispatch Order] → Total Final P&L ÷ Dispatch Order
// It reads the formula's shape — a % of, minus, plus, ÷, one SUM / COUNT…,
// the same as another header — and words anything else symbol by symbol.
// Worked out each time, so it always says what the formula does now.
// `prefix` ("Meesho_") is left off the names it reads, for a marketplace's
// own row. Pure.

const AGG = '(?:SUM|COUNT|AVG|MIN|MAX|VALUE)';
const VALUE_RE = '(?:"[^"]*"|“[^”]*”|\'[^\']*\'|[^,()]+)';
// One thing a formula reads: [Header], TOTAL([Header]) or SUM / COUNT…( … ).
const ATOM = `(?:\\[[^\\[\\]]+\\]|TOTAL\\s*\\(\\s*\\[[^\\[\\]]+\\]\\s*\\)|${AGG}\\s*\\(\\s*\\[[^\\[\\]]+\\]\\s*(?:,\\s*${VALUE_RE}\\s*)*\\))`;
const ATOM_RE = new RegExp(ATOM, 'gi');
const whole = (pattern) => new RegExp(`^\\s*${pattern}\\s*$`, 'i');
const P = (x) => `\\(?\\s*${x}\\s*\\)?`; // a part, with or without its own brackets

const PERCENT = [
  whole(`${P(`(${ATOM})\\s*\\*\\s*100`)}\\s*/\\s*(${ATOM})`), // (A*100)/B · A*100/B
  whole(`${P(`(${ATOM})\\s*/\\s*(${ATOM})`)}\\s*\\*\\s*100`), // (A/B)*100
  whole(`100\\s*\\*\\s*${P(`(${ATOM})`)}\\s*/\\s*(${ATOM})`), // 100*A/B
];
const DIVIDE = whole(`(${ATOM})\\s*/\\s*(${ATOM})`);
const TIMES = whole(`(${ATOM})\\s*\\*\\s*(${ATOM})`);
const MINUS_CHAIN = whole(`${ATOM}(?:\\s*-\\s*${ATOM})+`);
const PLUS_CHAIN = whole(`${ATOM}(?:\\s*\\+\\s*${ATOM})+`);
const ONE = whole(`(${ATOM})`);

const unquote = (v) => {
  const t = String(v).trim();
  return /^["'“]/.test(t) ? t.slice(1, -1).trim() : t;
};
// "*Return*" → "…Return…" (any text around it)
const showValue = (v) => unquote(v).replace(/^\*+|\*+$/g, (m, i) => (i === 0 ? '…' : '…'));
const orList = (values) => (values.length > 1 ? `${values.slice(0, -1).join(', ')} or ${values[values.length - 1]}` : values[0] || '');
const andList = (items) => (items.length > 1 ? `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}` : items[0] || '');
const capital = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);

export function describeFormula(formula, { prefix = '' } = {}) {
  const f = String(formula || '').trim().replace(/^=+\s*/, '');
  if (!f) return '';
  const lower = prefix.toLowerCase();
  const short = (name) => {
    const n = String(name).trim();
    return lower && n.toLowerCase().startsWith(lower) && n.length > prefix.length ? n.slice(prefix.length) : n;
  };

  // One part, in words.
  const atom = (text) => {
    const t = text.trim();
    let m = /^\[([^[\]]+)\]$/.exec(t);
    if (m) return short(m[1]);
    m = /^TOTAL\s*\(\s*\[([^[\]]+)\]\s*\)$/i.exec(t);
    if (m) return `total ${short(m[1])}`;
    m = new RegExp(`^(${AGG})\\s*\\(\\s*\\[([^\\[\\]]+)\\]\\s*((?:,\\s*${VALUE_RE}\\s*)*)\\)$`, 'i').exec(t);
    if (!m) return t;
    const fn = m[1].toUpperCase();
    const name = short(m[2]);
    const args = [...m[3].matchAll(new RegExp(`,\\s*(${VALUE_RE})`, 'g'))].map((a) => a[1].trim()).filter(Boolean);
    const whereRef = args.length && /^\[([^[\]]+)\]$/.exec(args[0]);
    const where = whereRef ? short(whereRef[1]) : null;
    const values = (whereRef ? args.slice(1) : args).map(showValue).filter(Boolean);
    const cond = where
      ? (values.length ? ` where ${where} is ${orList(values)}` : ` where ${where} has a value`)
      : '';
    switch (fn) {
      case 'COUNT':
        if (!where && values.length) return `count where ${name} is ${orList(values)}`;
        return `count of ${name}${cond}`;
      case 'SUM': return `sum of ${name}${cond}`;
      case 'AVG': return `average ${name}${cond}`;
      case 'MIN': return `lowest ${name}${cond}`;
      case 'MAX': return `highest ${name}${cond}`;
      default: return `${name}${cond}`; // VALUE
    }
  };
  const parts = (text) => [...text.matchAll(ATOM_RE)].map((m) => atom(m[0]));

  for (const re of PERCENT) {
    const m = re.exec(f);
    if (m) return capital(`${atom(m[1])} as a % of ${atom(m[2])}`);
  }
  let m = ONE.exec(f);
  if (m) {
    const t = atom(m[1]);
    return /^\[/.test(m[1].trim()) ? `Same as ${t}` : capital(t);
  }
  if (MINUS_CHAIN.test(f)) {
    const [first, ...rest] = parts(f);
    return capital(`${first} minus ${andList(rest)}`);
  }
  if (PLUS_CHAIN.test(f)) {
    const all = parts(f);
    return capital(all.length === 2 ? `${all[0]} plus ${all[1]}` : `${andList(all)} added up`);
  }
  m = DIVIDE.exec(f);
  if (m) return capital(`${atom(m[1])} ÷ ${atom(m[2])}`);
  m = TIMES.exec(f);
  if (m) return capital(`${atom(m[1])} × ${atom(m[2])}`);

  // Anything else: each part in words, the symbols as they read. The parts
  // are set aside first, so a "-" inside a name (Order-Id) stays a dash.
  const saved = [];
  const words = f
    .replace(ATOM_RE, (t) => { saved.push(atom(t)); return `\u0000${saved.length - 1}\u0000`; })
    .replace(/\s*\*\s*/g, ' × ')
    .replace(/\s*\/\s*/g, ' ÷ ')
    .replace(/\s*-\s*/g, ' − ')
    .replace(/\s*\+\s*/g, ' + ')
    .replace(/\bIF\s*\(/gi, 'if (')
    .replace(/\bTODAY\s*\(\s*\)/gi, 'today')
    .replace(/\u0000(\d+)\u0000/g, (x, i) => saved[Number(i)])
    .replace(/\s{2,}/g, ' ')
    .trim();
  return capital(words);
}
