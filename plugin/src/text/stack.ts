// What a one-pass reader of a text keeps as it goes: each new entry put on
// top in constant time, sharing every entry below with the stack it was put
// on, so a reader that keeps one per line or per piece reads in time linear
// in them, and copies nothing.

/** A stack: its top, and the stack below it; undefined for none. */
export type Stack<T> = Readonly<{ top: T; below: Stack<T> }> | undefined;

/** A stack with `top` put on it. */
export const pushed = <T>(stack: Stack<T>, top: T): Stack<T> => ({ top, below: stack });

/** Each entry of a stack, the top first. */
function* entries<T>(stack: Stack<T>): Generator<T> {
  for (let node = stack; node !== undefined; node = node.below) {
    yield node.top;
  }
}

/** A stack's entries, the bottom first: the order they were put on. */
export const bottomFirst = <T>(stack: Stack<T>): readonly T[] => [...entries(stack)].toReversed();
