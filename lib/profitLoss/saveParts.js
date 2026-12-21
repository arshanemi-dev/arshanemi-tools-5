// How much goes to the hub in one save (useRowSaver.js): up to ROWS_CHUNK
// rows, but never more than ROWS_BYTES of them — the hub turns down a request
// over 4 MB, and 1000 very wide rows can be more than that. Pure.
export const ROWS_CHUNK = 1000;
export const ROWS_BYTES = 3 * 1024 * 1024;

const encoder = new TextEncoder();
const bytesOf = (value) => encoder.encode(JSON.stringify(value)).length + 1; // + the comma

// The next part of `items` ([{ entry }], rowLedger.js pending) from `start` —
// always at least one row.
export function nextPart(items, start = 0) {
  let bytes = 0;
  let end = start;
  while (end < items.length && end - start < ROWS_CHUNK) {
    bytes += bytesOf(items[end].entry);
    if (end > start && bytes > ROWS_BYTES) break;
    end += 1;
  }
  return items.slice(start, end);
}
