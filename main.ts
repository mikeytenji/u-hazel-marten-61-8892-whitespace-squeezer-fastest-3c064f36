// Whitespace squeezer: collapse every run of spaces/tabs inside a line to
// one space, drop runs at line starts/ends, keep every LF and every other
// byte exactly as read. Works in place on the input Buffer: the write
// cursor never passes the read cursor, so no second buffer is allocated.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";

const inDir = process.env.MAKEFUN_INPUT_DIR || "/input";
const outDir = process.env.MAKEFUN_OUTPUT_DIR || "/output";

let name = "";
for (const entry of readdirSync(inDir)) {
  if (entry.endsWith(".in")) {
    name = entry;
    break;
  }
}
if (name === "") {
  throw new Error("no .in file in input directory");
}

const buf = readFileSync(inDir + "/" + name);
const a = new Uint8Array(buf.buffer, buf.byteOffset, buf.length);
const n = a.length;
let r = 0;
let w = 0;
let lineContent = 0;

// Phase 1: while the prefix is already normalized (words parted by single
// internal spaces, lines ending right after content), the output equals
// the input, so only scan. A word is a maximal stretch of bytes above 32;
// every byte of a multi-byte UTF-8 character qualifies, as do letters,
// digits and punctuation. The scan stops at the first byte that would
// change: a tab, a blank run, a blank at a line edge, or a low content
// byte (vertical tab, form feed, ...), which is ordinary content but
// rare enough to leave to the general loop.
while (r < n) {
  const start = r;
  while (r < n && a[r] > 32) r++;
  if (r > start) lineContent = 1;
  if (r >= n) break;
  const c = a[r];
  if (c === 32 && lineContent && r + 1 < n) {
    const d = a[r + 1];
    if (d !== 32 && d !== 9 && d !== 10) {
      r++;
      continue;
    }
  }
  if (c === 10) {
    r++;
    lineContent = 0;
    continue;
  }
  break;
}
w = r;

// Phase 2: speculative inner-word loop. Words are copied in a tight inner
// loop; a blank run that follows line content writes its single space
// immediately, before it is known whether the line continues, and the
// rest of the run is skipped in its own tight loop. If the line then
// ends, the LF branch (or the end of the loop, at end of file) takes
// that space back. Content therefore needs no "space owed" check, and a
// run of any length costs one pass over its blanks and nothing more.
while (r < n) {
  const start = r;
  while (r < n && a[r] > 32) a[w++] = a[r++];
  if (r > start) lineContent = 1;
  if (r >= n) break;
  const c = a[r];
  if (c === 32 || c === 9) {
    if (lineContent && a[w - 1] !== 32) a[w++] = 32;
    r++;
    if (r < n && (a[r] === 32 || a[r] === 9)) {
      r++;
      while (r < n && (a[r] === 32 || a[r] === 9)) r++;
    }
  } else if (c === 10) {
    if (w > 0 && a[w - 1] === 32) w--;
    a[w++] = 10;
    r++;
    lineContent = 0;
  } else {
    a[w++] = c;
    r++;
    lineContent = 1;
  }
}
if (w > 0 && a[w - 1] === 32) w--;

writeFileSync(outDir + "/" + name.slice(0, name.length - 3) + ".out", buf.subarray(0, w));
