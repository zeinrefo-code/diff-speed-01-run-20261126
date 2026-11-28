// diff-speed-01: a faster drop-in for makefun-diff 1.0.0.
//
// The reference answers with Myers's greedy line diff, its own tie-break
// (when a deletion and an insertion reach the same point, the deletion
// wins) and its own patch format. This module answers exactly the same,
// but keeps the search on integers: every distinct line becomes one small
// id, the search runs on id arrays with no objects at all, and the patch
// is rebuilt from the same runs the reference would produce.
//
// Lines: a text is cut after every "\n" (the only separator; a "\r" is
// part of its line), and a last line with no "\n" is a line too; the empty
// text has no lines. Two lines are equal only when they are the same code
// units, their "\n" (or its absence) included.

const KEEP = 0;
const DELETE = 1;
const INSERT = 2;

/**
 * One text's lines as ids, with the start offset of every line.
 * Lines are cut after every "\n"; a last line with no "\n" is a line too.
 * `map` is shared between the two texts, so equal lines share one id.
 * Returns { ids, starts }: ids[i] is line i's id, starts[i] its offset,
 * starts[lines] the text's length.
 */
function lineIds(text, map) {
  const ids = [];
  const starts = [0];
  let start = 0;
  for (;;) {
    const nl = text.indexOf('\n', start);
    if (nl === -1) {
      if (start < text.length) {
        const line = text.slice(start);
        let id = map.get(line);
        if (id === undefined) { id = map.size; map.set(line, id); }
        ids.push(id);
        starts.push(text.length);
      }
      break;
    }
    const line = text.slice(start, nl + 1);
    let id = map.get(line);
    if (id === undefined) { id = map.size; map.set(line, id); }
    ids.push(id);
    start = nl + 1;
    starts.push(start);
  }
  return { ids: Int32Array.from(ids), starts: Int32Array.from(starts) };
}

/**
 * The runs of the reference's edit script for the middle slices a and b
 * (Int32Arrays of line ids): [{ kind, count }] in order, kinds KEEP,
 * DELETE, INSERT. Myers's greedy search, the reference's rule exactly:
 * for d edits and each diagonal k = x - y from -d to d in steps of 2, the
 * furthest point is one old line past the furthest (d-1)-point on k - 1
 * (a deletion) or one new line past the furthest (d-1)-point on k + 1
 * (an insertion), whichever lies further into the old text, and the
 * deletion when both reach one point; a move past either text's end is
 * no candidate. From that point the path keeps every line equal in both
 * as far as it goes. The first path to reach both ends is the script.
 *
 * Positions are counts of lines consumed (x old, y new); a diagonal's
 * value is the furthest x reached on it. One array holds the current
 * values, indexed by diagonal: a diagonal is only written on levels of
 * its own parity, so what a level reads on k - 1 and k + 1 is the level
 * before's, untouched. Every level's values are also kept in one flat
 * trace (level d starts at d * (d + 1) / 2), so the path is walked back
 * from the end with the same choice at every step. Only the diagonal
 * k = n - m can reach both ends, so the end is checked once per level,
 * there. "No path" is stored as a value no real count reaches, so the
 * validity checks catch it for free: r >= n is true for no path and for
 * a path at the old text's end alike, and av - k > m is true for no path
 * and for a path at the new text's end.
 */
function editRuns(a, b) {
  const n = a.length;
  const m = b.length;
  // The two slices with a sentinel past each end that matches nothing:
  // the snake then needs no bounds check, since a sentinel never equals
  // a real id (ids are >= 0) and the two sentinels differ from each other.
  const ap = new Int32Array(n + 1);
  ap.set(a);
  ap[n] = -1;
  const bp = new Int32Array(m + 1);
  bp.set(b);
  bp[m] = -2;
  const kEnd = n - m;
  const maxD = n + m;
  const V_NONE = 0x7FFFFFFF;
  // A level's values fit in 16 bits when the texts are short enough for
  // it (the generator caps a case at 40,000 lines); wider texts keep
  // 32-bit values. The trace is sized for 6,000 edits and grows if a
  // case ever needs more; the generator's cases stay well under that.
  const use16 = n < 65535 && m < 65535;
  const T_NONE = use16 ? 0xFFFF : 0x7FFFFFFF;
  let dest = 6000;
  if (dest > maxD) dest = maxD;
  let trace = use16 ? new Uint16Array(((dest + 1) * (dest + 2)) / 2) : new Int32Array(((dest + 1) * (dest + 2)) / 2);
  const growTrace = (needD) => {
    let nd = dest * 2;
    while (nd < needD) nd *= 2;
    const nt = use16 ? new Uint16Array(((nd + 1) * (nd + 2)) / 2) : new Int32Array(((nd + 1) * (nd + 2)) / 2);
    nt.set(trace.subarray(0, ((dest + 1) * (dest + 2)) / 2));
    trace = nt;
    dest = nd;
  };

  const V = new Int32Array(2 * maxD + 3);
  V.fill(V_NONE);
  const off = maxD + 1;
  // d = 0: the path from (0, 0) along its snake.
  let x = 0;
  while (ap[x] === bp[x]) x++;
  V[off] = x;
  trace[0] = x;
  if (x >= n && x >= m) return [];
  let D = -1;
  for (let d = 1; d <= maxD; d++) {
    if (d > dest) growTrace(d);
    let tp = (d * (d + 1)) / 2;
    // k = -d: the insertion only (no path on diagonal k - 1).
    {
      const k = -d;
      const av = V[off + k + 1];
      if (av - k > m) {
        V[off + k] = V_NONE;
        trace[tp++] = T_NONE;
      } else {
        x = av;
        while (ap[x] === bp[x - k]) x++;
        V[off + k] = x;
        trace[tp++] = x;
      }
    }
    // k = -d + 2 .. d - 2, two diagonals at a time: the second reads the
    // first's insertion neighbour, so that value is loaded once.
    let k = -d + 2;
    for (; k <= d - 4; k += 4) {
      const r = V[off + k - 1];
      const av = V[off + k + 1];
      const av2 = V[off + k + 3];
      const byDel = r >= n ? -2 : r;
      const byIns = av - k > m ? -2 : av - 1;
      if (byDel === -2 && byIns === -2) {
        V[off + k] = V_NONE;
        trace[tp++] = T_NONE;
      } else {
        x = byDel >= byIns ? r + 1 : av;
        while (ap[x] === bp[x - k]) x++;
        V[off + k] = x;
        trace[tp++] = x;
      }
      const k2 = k + 2;
      const byDel2 = av >= n ? -2 : av;
      const byIns2 = av2 - k2 > m ? -2 : av2 - 1;
      if (byDel2 === -2 && byIns2 === -2) {
        V[off + k2] = V_NONE;
        trace[tp++] = T_NONE;
      } else {
        x = byDel2 >= byIns2 ? av + 1 : av2;
        while (ap[x] === bp[x - k2]) x++;
        V[off + k2] = x;
        trace[tp++] = x;
      }
    }
    for (; k <= d - 2; k += 2) {
      const r = V[off + k - 1];
      const av = V[off + k + 1];
      const byDel = r >= n ? -2 : r;
      const byIns = av - k > m ? -2 : av - 1;
      if (byDel === -2 && byIns === -2) {
        V[off + k] = V_NONE;
        trace[tp++] = T_NONE;
      } else {
        x = byDel >= byIns ? r + 1 : av;
        while (ap[x] === bp[x - k]) x++;
        V[off + k] = x;
        trace[tp++] = x;
      }
    }
    // k = d: the deletion only (no path on diagonal k + 1).
    {
      const k = d;
      const r = V[off + k - 1];
      if (r >= n) {
        V[off + k] = V_NONE;
        trace[tp++] = T_NONE;
      } else {
        x = r + 1;
        while (ap[x] === bp[x - k]) x++;
        V[off + k] = x;
        trace[tp++] = x;
      }
    }
    // Only diagonal kEnd can hold both ends (x = n, y = x - kEnd = m).
    if (((kEnd + d) & 1) === 0 && V[off + kEnd] === n) {
      D = d;
      break;
    }
  }
  if (D === -1) throw new Error('makefun-diff: the search ended without reaching both ends');

  // Walk the path back from (D, kEnd): at each level the same choice the
  // search made, then the snake back to the move that led to it. Level
  // d - 1 starts at (d - 1) * d / 2 in the trace.
  const rev = [];
  let k = kEnd;
  x = n;
  for (let d = D; d >= 1; d--) {
    const base = ((d - 1) * d) / 2;
    const j = (k + d) >> 1;
    const r = j === 0 ? T_NONE : trace[base + j - 1];
    const av = j === d ? T_NONE : trace[base + j];
    const byDel = r >= n ? -2 : r;
    const byIns = av - k > m ? -2 : av - 1;
    if (byDel >= byIns) {
      // A deletion from diagonal k - 1, then a snake of x - (r + 1).
      const snake = x - (r + 1);
      if (snake > 0) rev.push({ kind: KEEP, count: snake });
      rev.push({ kind: DELETE, count: 1 });
      k = k - 1;
      x = r;
    } else {
      // An insertion from diagonal k + 1, then a snake of x - av.
      const snake = x - av;
      if (snake > 0) rev.push({ kind: KEEP, count: snake });
      rev.push({ kind: INSERT, count: 1 });
      k = k + 1;
      x = av;
    }
  }
  // d = 0: the snake from (0, 0) to the first move's start.
  if (x > 0) rev.push({ kind: KEEP, count: x });
  rev.reverse();
  // Merge runs of one kind that stand together.
  const runs = [];
  for (const run of rev) {
    const last = runs[runs.length - 1];
    if (last !== undefined && last.kind === run.kind) last.count += run.count;
    else runs.push({ kind: run.kind, count: run.count });
  }
  return runs;
}

/** A line as the patch writes it: its op, the line, a newline, and "%" on a line of its own when it had none. */
function written(op, line) {
  return line.endsWith('\n') ? `${op}${line}` : `${op}${line}\n%\n`;
}

/** makefun-diff 1.0.0's answer for one case's input. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const oldText = input.old;
  const newText = input.new;
  const map = new Map();
  const oldLines = lineIds(oldText, map);
  const newLines = lineIds(newText, map);
  const a = oldLines.ids;
  const b = newLines.ids;
  const n = a.length;
  const m = b.length;
  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && a[prefix] === b[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && a[n - 1 - suffix] === b[m - 1 - suffix]) suffix++;
  const runs = [];
  if (prefix > 0) runs.push({ kind: KEEP, count: prefix });
  runs.push(...editRuns(a.subarray(prefix, n - suffix), b.subarray(prefix, m - suffix)));
  if (suffix > 0) runs.push({ kind: KEEP, count: suffix });

  // The change runs: each a stretch of deletions and insertions between two kept lines, at old line o and new line p.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (const r of runs) {
    if (r.kind === KEEP) {
      o += r.count;
      p += r.count;
      continue;
    }
    let c = changes[changes.length - 1];
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (r.kind === DELETE) {
      c.dels += r.count;
      o += r.count;
      deleted += r.count;
    } else {
      c.ins += r.count;
      p += r.count;
      inserted += r.count;
    }
  }

  // The hunks: change runs at most 2 * 3 kept lines apart share one.
  const hunks = [];
  for (const c of changes) {
    const h = hunks[hunks.length - 1];
    const prev = h !== undefined ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 6) h.push(c);
    else hunks.push([c]);
  }
  const out = [`makefun-diff/1 old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  const oldStarts = oldLines.starts;
  const newStarts = newLines.starts;
  const oldLine = (i) => oldText.slice(oldStarts[i], oldStarts[i + 1]);
  const newLine = (i) => newText.slice(newStarts[i], newStarts[i + 1]);
  for (const h of hunks) {
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - 3);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(3, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) out.push(written('=', oldLine(at)));
      for (let i = 0; i < c.dels; i++) out.push(written('-', oldLine(c.o + i)));
      for (let i = 0; i < c.ins; i++) out.push(written('+', newLine(c.p + i)));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written('=', oldLine(at)));
  }
  return out.join('');
}
