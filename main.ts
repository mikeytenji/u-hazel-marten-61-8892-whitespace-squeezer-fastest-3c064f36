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

// Both squeezers below share one idea: a blank (space 32 or tab 9) that
// follows line content writes its single space immediately, before it is
// known whether the line continues. If the line then ends, the LF branch
// (or the end of the loop, at end of file) takes that space back. Content
// bytes therefore need no "space owed" check, and a run of blanks costs
// one comparison against the last written byte per blank at most. Every
// other byte, LF included, is copied as read; bytes above 32 (letters,
// digits, punctuation, all bytes of multi-byte UTF-8 characters) are the
// common case and take the first branch, while the remaining low bytes
// (vertical tab, form feed, ...) are ordinary content in the last branch.
//
// The two variants differ only in how they cross a blank run. Dense text
// (words parted by one to three blanks) is fastest byte by byte, because
// a run-skipping inner loop would add its own tests to every short run.
// Text padded with long runs (tables) is fastest when the rest of a run
// is skipped in a tight loop. A short probe of three windows estimates
// the average run length and picks the variant; small files skip the
// probe and take the dense path.
function squeezeDense(b) {
  const n = b.length;
  let w = 0;
  let lineContent = 0;
  for (let r = 0; r < n; r++) {
    const c = b[r];
    if (c > 32) {
      b[w] = c;
      w++;
      lineContent = 1;
    } else if (c === 32 || c === 9) {
      if (lineContent && b[w - 1] !== 32) {
        b[w] = 32;
        w++;
      }
    } else if (c === 10) {
      if (w > 0 && b[w - 1] === 32) w--;
      b[w] = 10;
      w++;
      lineContent = 0;
    } else {
      b[w] = c;
      w++;
      lineContent = 1;
    }
  }
  if (w > 0 && b[w - 1] === 32) w--;
  return w;
}

function squeezeLongRuns(b) {
  const n = b.length;
  let r = 0;
  let w = 0;
  let lineContent = 0;
  while (r < n) {
    const c = b[r];
    r++;
    if (c > 32) {
      b[w] = c;
      w++;
      lineContent = 1;
    } else if (c === 32 || c === 9) {
      if (lineContent && b[w - 1] !== 32) {
        b[w] = 32;
        w++;
      }
      while (r < n) {
        const d = b[r];
        if (d !== 32 && d !== 9) break;
        r++;
      }
    } else if (c === 10) {
      if (w > 0 && b[w - 1] === 32) w--;
      b[w] = 10;
      w++;
      lineContent = 0;
    } else {
      b[w] = c;
      w++;
      lineContent = 1;
    }
  }
  if (w > 0 && b[w - 1] === 32) w--;
  return w;
}

let longRuns = false;
if (buf.length >= 262144) {
  let blanks = 0;
  let runs = 0;
  const windowSize = 8192;
  const starts = [0, (buf.length >> 1) - (windowSize >> 1), buf.length - windowSize];
  for (const start of starts) {
    let inRun = 0;
    for (let i = start; i < start + windowSize; i++) {
      const c = buf[i];
      if (c === 32 || c === 9) {
        blanks++;
        if (inRun === 0) runs++;
        inRun = 1;
      } else {
        inRun = 0;
      }
    }
  }
  longRuns = runs > 0 && blanks >= 3 * runs;
}

const outLength = longRuns ? squeezeLongRuns(buf) : squeezeDense(buf);
writeFileSync(outDir + "/" + name.slice(0, name.length - 3) + ".out", buf.subarray(0, outLength));
