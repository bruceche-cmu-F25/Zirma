/** A page changed in two places at once, put back together (docs/design/notes.md 4.4 #1, as Bruce settled it on
 * 2026-12-06): the page as it was opened (`base`), as it is in the editor (`mine`) and as its file is now (`theirs`),
 * compared block by block, the way a three-way merge compares lines. Where only one side changed a stretch of blocks,
 * or both changed it the same way, that change is taken. Where both changed the same block differently, or both put
 * something different in the same place, nothing is merged (null): the user chooses, as before.
 *
 * Blocks are compared by a key each (the caller's: a block's whole content as text), so this knows nothing of the
 * editor. */

/** Comparing two long stretches that differ costs their lengths multiplied; past this the user chooses instead. */
const MAX_CELLS = 4_000_000;

/** Where a block of the merged page comes from: the editor's (its index in `mine`) or the file's (in `theirs`). */
export interface Taken { side: "mine" | "theirs"; at: number }

/** The pairs of equal blocks of `a` and `b`, in order, as many as there can be (a longest common subsequence).
 * Null when what differs is too long to compare. */
export function sameBlocks(a: readonly string[], b: readonly string[]): Array<[number, number]> | null {
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length, endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) { endA--; endB--; }
  const n = endA - start, m = endB - start;
  if (n * m > MAX_CELLS) return null;
  // longest[i][j]: how many blocks a[start + i…] and b[start + j…] can have in common.
  const longest = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      longest[i][j] = a[start + i] === b[start + j] ? longest[i + 1][j + 1] + 1 : Math.max(longest[i + 1][j], longest[i][j + 1]);
    }
  }
  const pairs: Array<[number, number]> = [];
  for (let k = 0; k < start; k++) pairs.push([k, k]);
  for (let i = 0, j = 0; i < n && j < m;) {
    if (a[start + i] === b[start + j]) { pairs.push([start + i, start + j]); i++; j++; }
    else if (longest[i + 1][j] >= longest[i][j + 1]) i++;
    else j++;
  }
  for (let k = 0; k < a.length - endA; k++) pairs.push([endA + k, endB + k]);
  return pairs;
}

const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((one, i) => one === b[i]);

/** The merged page as blocks taken from either side, or null when the two changed the same place differently. */
export function mergeBlocks(base: readonly string[], mine: readonly string[], theirs: readonly string[]): Taken[] | null {
  const toMine = sameBlocks(base, mine), toTheirs = sameBlocks(base, theirs);
  if (!toMine || !toTheirs) return null;
  const inMine = new Map(toMine), inTheirs = new Map(toTheirs);
  const out: Taken[] = [];
  const take = (side: Taken["side"], from: number, to: number) => { for (let at = from; at < to; at++) out.push({ side, at }); };
  // The stretch since the last block both kept as it was: the base's [b, bTo), the editor's [m, mTo), the file's [t, tTo).
  let b = 0, m = 0, t = 0;
  const stretch = (bTo: number, mTo: number, tTo: number): boolean => {
    const was = base.slice(b, bTo), ours = mine.slice(m, mTo), theirsNow = theirs.slice(t, tTo);
    if (same(ours, was)) take("theirs", t, tTo);
    else if (same(theirsNow, was) || same(ours, theirsNow)) take("mine", m, mTo);
    // Both changed blocks here and neither added or took any: block by block, as long as no block was changed twice.
    else if (ours.length === was.length && theirsNow.length === was.length) {
      for (let k = 0; k < was.length; k++) {
        if (ours[k] === was[k]) out.push({ side: "theirs", at: t + k });
        else if (theirsNow[k] === was[k] || theirsNow[k] === ours[k]) out.push({ side: "mine", at: m + k });
        else return false;
      }
    } else return false;
    return true;
  };
  for (let i = 0; i < base.length; i++) {
    const mi = inMine.get(i), ti = inTheirs.get(i);
    if (mi === undefined || ti === undefined) continue;
    if (!stretch(i, mi, ti)) return null;
    out.push({ side: "mine", at: mi });
    b = i + 1; m = mi + 1; t = ti + 1;
  }
  return stretch(base.length, mine.length, theirs.length) ? out : null;
}

/** The runs where `a` and `b` differ, each to be replaced by its part of `b`, last first (so the earlier ones' places
 * still hold when they are replaced). Null when what differs is too long to compare. */
export function changedRuns(a: readonly string[], b: readonly string[]): Array<{ from: number; to: number; withFrom: number; withTo: number }> | null {
  const pairs = sameBlocks(a, b);
  if (!pairs) return null;
  const runs: Array<{ from: number; to: number; withFrom: number; withTo: number }> = [];
  let i = 0, j = 0;
  for (const [ai, bj] of [...pairs, [a.length, b.length] as [number, number]]) {
    if (ai > i || bj > j) runs.push({ from: i, to: ai, withFrom: j, withTo: bj });
    i = ai + 1; j = bj + 1;
  }
  return runs.reverse();
}
