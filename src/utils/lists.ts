/**
 * `prev` plus the items of `next` not already in it. TMDB pages overlap when
 * popularity shifts between requests, and duplicate keys break a FlatList.
 */
export const appendUnique = <T>(prev: T[], next: T[], keyOf: (item: T) => string): T[] => {
  const seen = new Set(prev.map(keyOf));
  const merged = [...prev];
  for (const item of next) {
    const key = keyOf(item);
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(item);
  }
  return merged;
};
