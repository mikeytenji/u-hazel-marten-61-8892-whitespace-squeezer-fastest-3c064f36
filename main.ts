// Whitespace squeezer: fastest Node 22 normalizer, byte-exact.
//
// A blank is a space (byte 32) or a tab (byte 9) and nothing else; a
// line ends at an LF (byte 10) and nowhere else. Every maximal run of
// blanks inside a line becomes one space, a run at the start or end of
// a line vanishes, and every other byte -- vertical tab, form feed,
// no-break space and the other Unicode spaces, a byte-order mark,
// accented, Cyrillic, Chinese and emoji bytes -- is ordinary text that
// stays exactly where it is. The number of LF bytes never changes.
//
// The transform only ever shrinks the input, so it runs in place in
// the buffer that was read: a write cursor w chases a read cursor r,
// and the answer is the first w bytes. No second buffer is allocated
// and the output is written straight from the same memory.
//
// Two engines share that in-place frame, chosen by a probe of the
// first 512 KiB:
//
// 1. squeezeInner, for ordinary dirty text. Its hot loop copies a
//    whole word at a time: every byte above 32 is ordinary text, so
//    the inner loop needs no classification beyond that one compare.
//    Between words it consumes a whole blank run at once and emits
//    the single separator space only when the run sits between two
//    pieces of text on the same line, which is exactly the squeeze
//    rule; leading and trailing runs emit nothing.
//
// 2. squeezeStretch, for text that is already almost clean. A stretch
//    of input with no tab, no double space, no space before an LF and
//    no space after an LF is already normalized and can be copied
//    verbatim, so the engine hops from one such "bad" pattern to the
//    next with Buffer.indexOf -- a native scan -- keeping the next
//    occurrence of each of the four patterns cached so every pattern
//    scan only ever moves forward. Only the short blank run at each
//    bad pattern is handled byte by byte. If the bad patterns turn
//    out dense after all (average stretch under 256 bytes over a
//    window of 64 events), it hands the rest of the file to
//    squeezeInner, whose per-word loop is faster there.
//
// The probe looks for the four bad patterns in the first 512 KiB with
// the same native scans. Clean-headed files (plain prose, very long
// lines) take the stretch engine and mostly copy themselves; anything
// with a tab or a double space early on goes straight to the inner
// loop without paying for stretch bookkeeping.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const SPACE = 32;
const TAB = 9;
const LF = 10;

// The four patterns that make a stretch of input not yet normalized:
// a tab anywhere, two spaces in a row, a space before an LF (trailing
// blank) and a space after an LF (leading blank). A lone space between
// two words matches none of them and is already correct.
const DOUBLE_SPACE: Buffer = Buffer.from([SPACE, SPACE]);
const SPACE_LF: Buffer = Buffer.from([SPACE, LF]);
const LF_SPACE: Buffer = Buffer.from([LF, SPACE]);

// Squeeze buf starting at read cursor r, writing at w (w <= r), and
// return the final write cursor. The bytes before w are already the
// normalized output for everything before r; r sits on a word byte,
// an LF, or the end of the buffer, never inside a blank run. That
// entry invariant is what lets squeezeStretch hand over mid-file:
// this engine never has to reconstruct state inside a blank run,
// only whether the current line already holds text.
function squeezeInner(buf: Buffer, w: number, r: number): number {
  const n: number = buf.length;
  // Whether the current line already holds text. Derived from the
  // last byte written: a separator space is only owed after text.
  let lineWord: number =
    w > 0 && buf[w - 1] !== LF && buf[w - 1] !== SPACE ? 1 : 0;
  while (r < n) {
    // Copy one word: bytes above SPACE are all ordinary text, which
    // covers letters, punctuation and every byte of a multi-byte
    // UTF-8 sequence (those are all 128 or above).
    const start: number = r;
    while (r < n && buf[r] > SPACE) {
      buf[w++] = buf[r++];
    }
    if (r > start) {
      lineWord = 1;
    }
    if (r >= n) {
      break;
    }
    const b: number = buf[r];
    if (b === LF) {
      lineWord = 0;
      buf[w++] = LF;
      r++;
    } else if (b === SPACE || b === TAB) {
      // Consume the whole blank run, then emit its single space only
      // when text precedes it on this line and more text follows on
      // the same line. A run before an LF or the end of the file, or
      // at the start of a line, emits nothing.
      r++;
      while (r < n && (buf[r] === SPACE || buf[r] === TAB)) {
        r++;
      }
      if (lineWord === 1 && r < n && buf[r] !== LF) {
        buf[w++] = SPACE;
      }
    } else {
      // A byte below SPACE that is neither tab nor LF -- vertical
      // tab, form feed and friends -- is ordinary text. Any blank
      // run before it already emitted its separator above, because
      // this byte is not an LF.
      buf[w++] = b;
      lineWord = 1;
      r++;
    }
  }
  return w;
}

// Squeeze a file whose head is already clean by copying normalized
// stretches verbatim between bad patterns. Falls back to
// squeezeInner if the bad patterns turn dense.
function squeezeStretch(buf: Buffer): number {
  const n: number = buf.length;
  let w = 0;
  let r = 0;
  if (n === 1 && buf[0] === SPACE) {
    return 0;
  }
  // A single leading space before text matches no bad pattern (it is
  // not a tab, not double, and touches no LF), so skip it by hand.
  // Longer leading runs and a leading tab are bad patterns and are
  // handled by the main loop.
  if (n > 1 && buf[0] === SPACE && buf[1] !== SPACE && buf[1] !== TAB && buf[1] !== LF) {
    r = 1;
  }
  // Next occurrence of each bad pattern at or after r, or -1. Each is
  // refreshed only once the read cursor passes it, so the four native
  // scans together cover the file once each.
  let nextTab: number = buf.indexOf(TAB, r);
  let nextDouble: number = buf.indexOf(DOUBLE_SPACE, r);
  let nextSpaceLf: number = buf.indexOf(SPACE_LF, r);
  let nextLfSpace: number = buf.indexOf(LF_SPACE, r);
  let events = 0;
  let checkR = r;
  let checkEvents = 0;
  for (;;) {
    if (nextTab !== -1 && nextTab < r) {
      nextTab = buf.indexOf(TAB, r);
    }
    if (nextDouble !== -1 && nextDouble < r) {
      nextDouble = buf.indexOf(DOUBLE_SPACE, r);
    }
    if (nextSpaceLf !== -1 && nextSpaceLf < r) {
      nextSpaceLf = buf.indexOf(SPACE_LF, r);
    }
    if (nextLfSpace !== -1 && nextLfSpace < r) {
      nextLfSpace = buf.indexOf(LF_SPACE, r);
    }
    let bad = -1;
    if (nextTab !== -1) {
      bad = nextTab;
    }
    if (nextDouble !== -1 && (bad === -1 || nextDouble < bad)) {
      bad = nextDouble;
    }
    if (nextSpaceLf !== -1 && (bad === -1 || nextSpaceLf < bad)) {
      bad = nextSpaceLf;
    }
    if (nextLfSpace !== -1 && (bad === -1 || nextLfSpace < bad)) {
      bad = nextLfSpace;
    }
    if (bad === -1) {
      // The rest of the file is already normalized, except that a
      // single trailing space at the very end matches no bad pattern
      // and still has to go.
      let end: number = n;
      if (end > r && buf[end - 1] === SPACE) {
        end--;
      }
      if (end > r && w !== r) {
        if (end - r < 24) {
          for (let i = r; i < end; i++) {
            buf[w++] = buf[i];
          }
        } else {
          buf.copy(buf, w, r, end);
          w += end - r;
        }
      } else {
        w += end - r;
      }
      return w;
    }
    // Copy the clean stretch before the bad pattern. When nothing
    // has shrunk yet the stretch is already in place and only the
    // cursors move.
    if (bad > r) {
      if (w !== r) {
        if (bad - r < 24) {
          for (let i = r; i < bad; i++) {
            buf[w++] = buf[i];
          }
        } else {
          buf.copy(buf, w, r, bad);
          w += bad - r;
        }
      } else {
        w += bad - r;
      }
      r = bad;
    }
    if (buf[r] === LF) {
      // A space after this LF: keep the LF, drop the blank run that
      // starts the next line.
      buf[w++] = LF;
      r++;
      while (r < n && (buf[r] === SPACE || buf[r] === TAB)) {
        r++;
      }
    } else {
      // A blank run starting at r. It may be preceded in the output
      // by the single space that sat before a tab; that space is the
      // run's separator when text precedes it, and has to be taken
      // back when the run turns out to trail the line or to lead the
      // file.
      let e: number = r + 1;
      while (e < n && (buf[e] === SPACE || buf[e] === TAB)) {
        e++;
      }
      if (e < n && buf[e] !== LF) {
        if (w > 0 && buf[w - 1] !== SPACE && buf[w - 1] !== LF) {
          buf[w++] = SPACE;
        } else if (w > 0 && buf[w - 1] === SPACE && (w === 1 || buf[w - 2] === LF)) {
          w--;
        }
      } else if (w > 0 && buf[w - 1] === SPACE) {
        w--;
      }
      r = e;
    }
    events++;
    if (events - checkEvents >= 64) {
      const averageStretch: number = (r - checkR) / (events - checkEvents);
      checkR = r;
      checkEvents = events;
      if (averageStretch < 256) {
        // Bad patterns are dense here; the per-word loop wins.
        return squeezeInner(buf, w, r);
      }
    }
  }
}

function main(): void {
  const inputDir: string = process.env.MAKEFUN_INPUT_DIR ?? "/input";
  const outputDir: string = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";
  const names: string[] = readdirSync(inputDir).filter((name: string) =>
    name.endsWith(".in"),
  );
  const name: string = names[0];
  const id: string = name.slice(0, -3);
  const buf: Buffer = readFileSync(join(inputDir, name));

  // Probe the head of the file for any bad pattern. A clean head
  // takes the stretch engine; a dirty head goes straight to the
  // per-word loop. The probe scans are bounded to the head, so they
  // stay cheap on dirty files where a pattern may be absent for a
  // long way. The choice is only a speed heuristic: both engines
  // implement the same squeeze rule, and the stretch engine can
  // still fall back to the per-word loop if the file turns dirty
  // past the head, so a misleading head costs time, never output.
  const head: Buffer = buf.subarray(0, Math.min(buf.length, 524288));
  const cleanHead: boolean =
    head.indexOf(TAB) === -1 &&
    head.indexOf(DOUBLE_SPACE) === -1 &&
    head.indexOf(SPACE_LF) === -1 &&
    head.indexOf(LF_SPACE) === -1;
  const w: number = cleanHead ? squeezeStretch(buf) : squeezeInner(buf, 0, 0);

  // Always write the answer file, even when it is empty.
  writeFileSync(join(outputDir, id + ".out"), buf.subarray(0, w));
}

main();
