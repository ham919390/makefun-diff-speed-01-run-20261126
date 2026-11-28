// Fast drop-in for makefun-diff 1.0.0: returns make.fun's own patch for every input,
// byte for byte, in much less CPU time than the house baseline.
//
// How it stays identical: the reference (jsdiff-derived) runs Myers's greedy search
// keeping a full path object per diagonal, allocating a new object per (d, k) step.
// This does the same search — same common prefix/suffix trim, same diagonal order,
// same candidate guards, same tie-break (a deletion wins when deletion and insertion
// reach the same point) — but over integer line ids in flat Int32Array rows, with no
// allocation in the inner loop, and one V snapshot per d in a single growing pool so
// the script is recovered by backtracking from the end. The patch writer follows
// the reference line by line.

/** The patch's first word. */
export const FORMAT = 'makefun-diff/1';

/** The kept lines a hunk shows before and after each change run. */
export const CONTEXT = 3;

/** The op of a kept, a deleted and an inserted line, as the patch writes them. */
const KEEP = '=';
const DELETE = '-';
const INSERT = '+';

/**
 * The runs of the edit script of the middle region A[a0 .. a0+N) into B[b0 .. b0+M):
 * [{ kind, count }], in order, using the reference's exact search and tie-break.
 * Lines are integer ids, so equality is one integer compare.
 *
 * V rows live in one growing Int32Array pool: rowStart[d] is the pool offset of
 * row d, row d holds 2d+1 entries at index k+d, the furthest old-line count
 * reached on diagonal k after d edits (and its snake), or -1 where no path exists.
 */
function middleRuns(A, a0, N, B, b0, M) {
  if (N === 0 && M === 0) return [];
  // V snapshots: Vs[d] is an Int32Array of length 2d+1, index k+d, holding the
  // furthest old-line count reached on diagonal k after d edits (and its snake),
  // or -1 where no path exists on that diagonal.
  const Vs = [];
  // d = 0: the initial snake from (0, 0).
  let x = 0;
  while (x < N && x < M && A[a0 + x] === B[b0 + x]) x++;
  const V0 = new Int32Array(1);
  V0[0] = x;
  Vs.push(V0);
  if (x >= N && x >= M) return [{ kind: KEEP, count: x }];

  let D = -1;
  const maxD = N + M;
  outer: for (let d = 1; d <= maxD; d++) {
    const Vd = new Int32Array(2 * d + 1);
    const Vp = Vs[d - 1];
    const plen = 2 * d - 1;
    // k = -d: only an insertion can reach it (from diagonal -d+1, Vp index 0).
    {
      const k = -d;
      const xp = Vp[0];
      if (xp >= 0 && xp - (k + 1) < M) {
        let xx = xp;
        let yy = xx - k;
        while (xx < N && yy < M && A[a0 + xx] === B[b0 + yy]) { xx++; yy++; }
        Vd[0] = xx;
        if (xx >= N && yy >= M) { D = d; break outer; }
      } else {
        Vd[0] = -1;
      }
    }
    // Interior diagonals: both neighbours exist, so no bounds checks.
    for (let k = -d + 2; k <= d - 2; k += 2) {
      const xpDel = Vp[k + d - 2];
      const xpIns = Vp[k + d];
      const canDel = xpDel >= 0 && xpDel < N;
      const canIns = xpIns >= 0 && xpIns - (k + 1) < M;
      if (!canDel && !canIns) { Vd[k + d] = -1; continue; }
      // The reference's tie-break: the candidate further into the old text,
      // and the deletion when both reach one point.
      const xDel = xpDel + 1;
      let xx = (canDel && (!canIns || xDel >= xpIns)) ? xDel : xpIns;
      let yy = xx - k;
      while (xx < N && yy < M && A[a0 + xx] === B[b0 + yy]) { xx++; yy++; }
      Vd[k + d] = xx;
      if (xx >= N && yy >= M) { D = d; break outer; }
    }
    // k = d: only a deletion can reach it (from diagonal d-1, Vp index 2d-2).
    {
      const k = d;
      const xp = Vp[plen - 1];
      if (xp >= 0 && xp < N) {
        let xx = xp + 1;
        let yy = xx - k;
        while (xx < N && yy < M && A[a0 + xx] === B[b0 + yy]) { xx++; yy++; }
        Vd[2 * d] = xx;
        if (xx >= N && yy >= M) { D = d; break outer; }
      } else {
        Vd[2 * d] = -1;
      }
    }
    Vs.push(Vd);
  }
  if (D < 0) throw new Error('makefun-diff: the search ended without reaching both ends');

  // Backtrack from (N, M) at level D. At each level the predecessor diagonal is
  // the one the forward pass chose, decided from the same values it compared.
  const rev = [];
  let cx = N;
  let cy = M;
  for (let d = D; d >= 1; d--) {
    const k = cx - cy;
    const Vp = Vs[d - 1];
    const plen = 2 * d - 1;
    let fromDel;
    if (k === -d) {
      fromDel = false;
    } else if (k === d) {
      fromDel = true;
    } else {
      const vDel = Vp[k + d - 2];
      const vIns = Vp[k + d];
      const canDel = vDel >= 0 && vDel < N;
      const canIns = vIns >= 0 && vIns - (k + 1) < M;
      if (canDel && (!canIns || vDel + 1 >= vIns)) fromDel = true;
      else if (canIns) fromDel = false;
      else throw new Error('backtrack: no predecessor');
    }
    if (fromDel) {
      const vDel = Vp[k - 1 + (d - 1)];
      const px = vDel;
      const py = vDel - (k - 1);
      const snake = cx - (px + 1);
      if (snake > 0) rev.push({ kind: KEEP, count: snake });
      rev.push({ kind: DELETE, count: 1 });
      cx = px;
      cy = py;
    } else {
      const vIns = Vp[k + 1 + (d - 1)];
      const px = vIns;
      const py = vIns - (k + 1);
      const snake = cy - (py + 1);
      if (snake > 0) rev.push({ kind: KEEP, count: snake });
      rev.push({ kind: INSERT, count: 1 });
      cx = px;
      cy = py;
    }
  }
  // The initial snake, from (0, 0) to (cx, cy).
  if (cx > 0) rev.push({ kind: KEEP, count: cx });
  // Reverse the collected segments and merge neighbours of one kind.
  const runs = [];
  for (let i = rev.length - 1; i >= 0; i--) {
    const r = rev[i];
    const last = runs[runs.length - 1];
    if (last !== undefined && last.kind === r.kind) last.count += r.count;
    else runs.push({ kind: r.kind, count: r.count });
  }
  return runs;
}

/**
 * A line as the patch writes it: its op, the line's text, a newline, and "%" on a
 * line of its own when the line had no newline. `part` is the line without its
 * trailing newline; `hasNl` says whether it had one.
 */
function written(op, part, hasNl) {
  return hasNl ? `${op}${part}\n` : `${op}${part}\n%\n`;
}

/** make.fun's own patch of input.old into input.new (the reference's rule). */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  // Split once per text; parts[i] is line i without its "\n". Every line but
  // possibly the last ends in "\n"; the last line has one exactly when the text
  // ends in one. Interning on the bare parts avoids building 25k new strings.
  const pa = input.old.split('\n');
  const pb = input.new.split('\n');
  const n = pa[pa.length - 1] === '' ? pa.length - 1 : pa.length;
  const m = pb[pb.length - 1] === '' ? pb.length - 1 : pb.length;
  const aNl = pa[pa.length - 1] === '';
  const bNl = pb[pb.length - 1] === '';
  // One integer id per distinct line, shared by both texts. A last line with no
  // newline is a different line from the same text with one, so bare last lines
  // intern in their own map (there is at most one per text).
  const ids = new Map();
  const bare = new Map();
  const A = new Int32Array(n);
  const B = new Int32Array(m);
  let next = 0;
  for (let i = 0; i < n; i++) {
    const part = pa[i];
    let id;
    if (i === n - 1 && !aNl) {
      id = bare.get(part);
      if (id === undefined) { id = next++; bare.set(part, id); }
    } else {
      id = ids.get(part);
      if (id === undefined) { id = next++; ids.set(part, id); }
    }
    A[i] = id;
  }
  for (let j = 0; j < m; j++) {
    const part = pb[j];
    let id;
    if (j === m - 1 && !bNl) {
      id = bare.get(part);
      if (id === undefined) { id = next++; bare.set(part, id); }
    } else {
      id = ids.get(part);
      if (id === undefined) { id = next++; ids.set(part, id); }
    }
    B[j] = id;
  }
  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && A[prefix] === B[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && A[n - 1 - suffix] === B[m - 1 - suffix]) suffix++;
  const runs = [];
  if (prefix > 0) runs.push({ kind: KEEP, count: prefix });
  runs.push(...middleRuns(A, prefix, n - prefix - suffix, B, prefix, m - prefix - suffix));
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
    let c = changes.at(-1);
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

  // The hunks: change runs at most 2 * CONTEXT kept lines apart share one.
  const hunks = [];
  for (const c of changes) {
    const h = hunks.at(-1);
    const prev = h?.at(-1);
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }
  const out = [`${FORMAT} old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (const h of hunks) {
    const first = h[0];
    const last = h.at(-1);
    const oldStart = Math.max(0, first.o - CONTEXT);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(CONTEXT, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) out.push(written(KEEP, pa[at], at < n - 1 || aNl));
      for (let i = 0; i < c.dels; i++) out.push(written(DELETE, pa[c.o + i], c.o + i < n - 1 || aNl));
      for (let i = 0; i < c.ins; i++) out.push(written(INSERT, pb[c.p + i], c.p + i < m - 1 || bNl));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written(KEEP, pa[at], at < n - 1 || aNl));
  }
  return out.join('');
}
