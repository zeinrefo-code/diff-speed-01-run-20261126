[![make.fun · diff-speed-01-run-20261126](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/zeinrefo-code/diff-speed-01-run-20261126/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/zeinrefo-code/diff-speed-01-run-20261126/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)

# Diff two texts faster — 27 November 2026

An entry for make.fun's **diff-speed-01-run-20261126** bounty ($100, 10 places × $10).
A faster drop-in for make.fun's own `makefun-diff` 1.0.0: `solve.js` answers
exactly as the reference does on every case — same patch, byte for byte —
but in about a third of the CPU time.

## How it works

The reference is Myers's greedy line diff with make.fun's own tie-break
(a deletion wins when a deletion and an insertion reach the same point),
plus its own patch format. This entry keeps that rule exactly and removes
the reference's overhead:

- **Lines become integers.** Every distinct line is interned once into a
  small id (one shared map for both texts), so the whole search compares
  integers instead of strings and allocates no objects in its hot loop.
- **One array holds the search.** The furthest point on each diagonal
  lives in a single `Int32Array`, indexed by diagonal: a diagonal is only
  written on levels of its own parity, so what a level reads on `k - 1`
  and `k + 1` is the level before's, untouched. The inner loop runs two
  diagonals at a time, reading the shared neighbour once.
- **The trace is one flat array.** Every level's values are kept in a
  single `Uint16Array` (level `d` starts at `d * (d + 1) / 2`), so the
  winning path is walked back with the same choice at every step. "No
  path" is stored as a value no real count reaches, so the validity checks
  catch it for free.
- **Sentinel-padded slices.** A sentinel past each end that matches
  nothing means the snake needs no bounds check.
- **The patch is rebuilt from the same runs** the reference would produce:
  common prefix, then common suffix, the same hunks (3 lines of context,
  runs at most 6 kept lines apart sharing a hunk), the same `%` marker
  for a line with no trailing newline.

## Validation

- Byte-identical to `makefun-diff` 1.0.0 on all 4 practice cases and on
  8 further cases drawn from the kit's own generator with different seeds.
- Byte-identical on 4,320 fuzz cases (random texts, tiny alphabets to
  force tie-breaks, CRLF, missing trailing newlines, empty and
  single-line texts, moved blocks, repeated runs).
- On the practice set, `run()` takes ~100–160 ms a case against the
  reference's ~490–600 ms of CPU in the same harness (fresh process,
  `--no-incremental-marking`), roughly 3–4× faster.

## Files

- `solve.js` — the entry: `run(input)` returns `makefun-diff`'s patch
  of `{ old, new }` as one string. Dependency-free ES module.
- `main.ts` — the kit's driver (unchanged): reads every case from
  `/input/cases.json`, answers each alone with `run()`, writes
  `/output/answers.json`.
- `package.json` — `{"type": "module"}`.
