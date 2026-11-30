// The part of vendor/immutable/immutable.js that the core calls: the
// `immutable` package, persistent collections, bundled into one ES module
// by the flake (nix/scripts/vendor/bundle.sh), which the dev shell lays
// here. Each change gives a new collection that shares its structure with
// the one it was made from, which is left as it was. Self-contained, as the
// built plugin carries no node_modules to resolve the package's own types
// from; test/types/vendor-types.ts holds these to the package's own.

/** A persistent list, by index from 0: reading, setting or adding at the end costs time logarithmic in its size. */
export interface List<T> {
  readonly size: number;
  /** The value at `index`; none past the end. */
  get(index: number): T | undefined;
  /** The list with `value` at `index`, one past the end adding it. */
  set(index: number, value: T): List<T>;
  /** The list with `value` added at the end. */
  push(value: T): List<T>;
  /** The last value; none for an empty list. */
  last(): T | undefined;
  /** The values from `begin` up to, not including, `end`, or to the end. */
  slice(begin?: number, end?: number): List<T>;
  /** The values in order, as an array. */
  toArray(): T[];
}

/** A persistent list, empty or of the values given. */
export declare function List<T>(collection?: Iterable<T>): List<T>;

/** A persistent map by key: reading or setting one costs time logarithmic in its size. */
export interface Map<K, V> {
  readonly size: number;
  /** The value at `key`; none where it holds none. */
  get(key: K): V | undefined;
  /** The map with `value` at `key`. */
  set(key: K, value: V): Map<K, V>;
  /** The map without a value at `key`. */
  remove(key: K): Map<K, V>;
  /** The map with the value at `key` that `updater` gives of the one there, or of `notSetValue` where none is. */
  update(key: K, notSetValue: V, updater: (value: V) => V): Map<K, V>;
  /** Its keys and values, as an array of pairs. */
  toArray(): [K, V][];
}

/** A persistent map, empty or of the pairs given. */
export declare function Map<K, V>(collection?: Iterable<readonly [K, V]>): Map<K, V>;

/** A persistent set: a lookup, an addition or a removal costs time logarithmic in its size. */
export interface Set<T> {
  readonly size: number;
  /** Whether it holds `value`. */
  has(value: T): boolean;
  /** The set with `value` in it. */
  add(value: T): Set<T>;
  /** The set without `value`. */
  remove(value: T): Set<T>;
  /** Its values, as an array. */
  toArray(): T[];
}

/** A persistent set, empty or of the values given. */
export declare function Set<T>(collection?: Iterable<T>): Set<T>;

/** A persistent stack: putting a value on top, reading it and taking it off each cost constant time. */
export interface Stack<T> {
  /** The value on top; none for an empty stack. */
  peek(): T | undefined;
  /** The stack with `value` on top. */
  push(value: T): Stack<T>;
  /** The stack with its top value taken off. */
  pop(): Stack<T>;
}

/** A persistent stack, empty or of the values given, the first on top. */
export declare function Stack<T>(collection?: Iterable<T>): Stack<T>;
