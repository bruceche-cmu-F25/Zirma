/** What a long list's search finds (shell/Select.tsx `search`). */

/** The options whose names have every word of the query, in any order, any case. */
export function matching<T extends { label: string }>(options: readonly T[], query: string): T[] {
  const words = query.toLocaleLowerCase().split(/\s+/).filter(Boolean);
  return words.length ? options.filter((option) => { const name = option.label.toLocaleLowerCase(); return words.every((word) => name.includes(word)); }) : [...options];
}
