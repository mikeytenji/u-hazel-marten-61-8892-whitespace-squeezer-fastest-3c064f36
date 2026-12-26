# Whitespace squeezer: fastest Node 22 normalizer

[![make.fun competition](https://make.fun/badge/u-hazel-marten-61-8892-whitespace-squeezer-fastest-3c064f36.svg)](https://make.fun/bounty/u-hazel-marten-61-8892-whitespace-squeezer-fastest-3c064f36)
[![make.fun rank](https://make.fun/badge/u-hazel-marten-61-8892-whitespace-squeezer-fastest-3c064f36/mikeytenji/u-hazel-marten-61-8892-whitespace-squeezer-fastest-3c064f36/rank.svg)](https://make.fun/bounty/u-hazel-marten-61-8892-whitespace-squeezer-fastest-3c064f36)
[![make.fun reward](https://make.fun/badge/u-hazel-marten-61-8892-whitespace-squeezer-fastest-3c064f36/mikeytenji/u-hazel-marten-61-8892-whitespace-squeezer-fastest-3c064f36/reward.svg)](https://make.fun/bounty/u-hazel-marten-61-8892-whitespace-squeezer-fastest-3c064f36)

`main.ts` normalizes whitespace: a blank is a space or a tab and
nothing else, a line ends at an LF and nowhere else. Every run of
blanks inside a line becomes one space, runs at the start or end of a
line vanish, the LF count never changes, and every other byte --
vertical tab, form feed, Unicode spaces, a byte-order mark, accented,
Cyrillic, Chinese and emoji text -- stays exactly as it is.

The transform only shrinks its input, so it runs in place in the
buffer that was read, with no second allocation. It works in two
phases over a `Uint8Array` view. While the prefix is already
normalized, the output equals the input, so the first phase only
scans, word by word, and stops at the first byte that would change.
From there a speculative inner-word loop takes over: words are copied
in a tight inner loop, a blank run after line content writes its
single space immediately and skips the rest of the run, and if the
line then ends that space is taken back, so content never needs a
"space owed" check.

The program reads the one file in the input directory (`/input`, or
`MAKEFUN_INPUT_DIR` when set) and writes the answer to the output
directory (`/output`, or `MAKEFUN_OUTPUT_DIR`), always writing the
answer file even when the input is empty. Node.js 22 standard library
only.
