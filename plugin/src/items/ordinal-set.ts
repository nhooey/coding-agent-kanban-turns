// A persistent set of ordinals, the whole numbers items are numbered by:
// a binary trie over an ordinal's bits, lowest first, so membership and
// insertion each take a step per bit, about log2 of the ordinal, and an
// insertion copies only the nodes on its ordinal's path, sharing the rest
// with the set it was made from. Nothing is changed in place.

/** A node of the trie: whether the ordinal its path spells is in the set, and the nodes below it by the next bit. */
export type OrdinalSet = Readonly<{ member: boolean; zero?: OrdinalSet; one?: OrdinalSet }>;

/** The set with no ordinals. */
export const EMPTY_ORDINALS: OrdinalSet = { member: false };

/** The ordinal after its lowest bit is taken off. */
const rest = (ordinal: number): number => Math.floor(ordinal / 2);

/** Whether an ordinal's lowest bit is set. */
const isOdd = (ordinal: number): boolean => ordinal % 2 === 1;

/** Whether `ordinal`, a whole number of 0 or more, is in the set: one step per bit. */
export const hasOrdinal = (set: OrdinalSet | undefined, ordinal: number): boolean =>
  set === undefined
    ? false
    : ordinal === 0
      ? set.member
      : hasOrdinal(isOdd(ordinal) ? set.one : set.zero, rest(ordinal));

/** The set with `ordinal` in it: a new node for each bit on its path, the rest shared with `set`, which is left as it was. */
export const withOrdinal = (set: OrdinalSet | undefined, ordinal: number): OrdinalSet => {
  const node = set ?? EMPTY_ORDINALS;

  return ordinal === 0
    ? node.member
      ? node
      : { ...node, member: true }
    : isOdd(ordinal)
      ? { ...node, one: withOrdinal(node.one, rest(ordinal)) }
      : { ...node, zero: withOrdinal(node.zero, rest(ordinal)) };
};
