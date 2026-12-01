// How exactly the dashboard works numbers out, and how many digits after the
// point it shows them with — one place for both.
//
// Worked out (formulas, header sums, Total rows, Contribution shares, the
// P&L engine): 6 digits after the point. Only floating-point noise is
// trimmed (0.1 + 0.2 = 0.30000000000000004), so a % built from other values
// is exact well past what is shown — nothing is cut to 2 digits on the way.
//
// Shown (table cells, cards, charts, exports): up to 3 digits after the
// point, no zeros added at the end — 14.583, 12.5, 25.
//
// Pure, no imports — engine.js, formula.js and fmt.js all build on it.
export const CALC_DIGITS = 6;
export const SHOW_DIGITS = 3;
const CALC = 10 ** CALC_DIGITS;
const SHOW = 10 ** SHOW_DIGITS;

export const roundCalc = (n) => Math.round(n * CALC) / CALC;
export const roundShow = (n) => Math.round(n * SHOW) / SHOW;
