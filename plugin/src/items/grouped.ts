// Values grouped by a key, read once over a list, for the readers that
// look up what an item has many times over one board: a stable sort by
// the key, cut where it changes, so a lookup costs no scan of the list.
// Pure.

/** Whether `a` sorts before, with or after `b`. */
const byKey = <K extends string | number>(a: K, b: K): number => (a < b ? -1 : a > b ? 1 : 0);

/** The values of `pairs` by their keys, each key's in the pairs' order. */
export const groupedBy = <K extends string | number, V>(
  pairs: readonly (readonly [K, V])[],
): ReadonlyMap<K, readonly V[]> => {
  const sorted = pairs.toSorted(([a], [b]) => byKey(a, b));
  const starts = sorted.flatMap(([key], n) => (n === 0 || sorted[n - 1]?.[0] !== key ? [n] : []));

  return new Map(
    starts.flatMap((start, n) => {
      const first = sorted[start];

      return first === undefined
        ? []
        : [[first[0], sorted.slice(start, starts[n + 1] ?? sorted.length).map(([, value]) => value)] as const];
    }),
  );
};
