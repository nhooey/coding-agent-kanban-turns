// The view part of the pane's state: the keys panel opened and closed by
// its button and closed with the pane, stepped by `step` alone, which
// asks no effect for it; and the view's type, which holds strings,
// numbers and booleans alone, and no item.

import { describe, test } from "node:test";
import { expect } from "expect";

import type { Event } from "../../../src/views/pane-events.ts";
import { INITIAL_PANE, step } from "../../../src/views/pane-state.ts";
import { VIEW_STEPS, stepView } from "../../../src/views/pane-view.ts";
import type { ItemOf, PaneState, ViewState } from "../../../types/index.d.ts";
import { START } from "../../fixtures/submit.ts";

/** Whether `T` is built of strings, numbers and booleans alone, in records and lists: true, or false where anything else is in it. */
type OnlyScalars<T> = T extends string | number | boolean
  ? true
  : T extends readonly (infer E)[]
    ? OnlyScalars<E>
    : T extends (...args: never[]) => unknown
      ? false
      : T extends object
        ? false extends { [K in keyof T]-?: OnlyScalars<T[K]> }[keyof T]
          ? false
          : true
        : false;

/** The fields every item has, open or closed, that name it as one: a record with all three is an item. */
type ItemKeys = keyof Pick<ItemOf, "id" | "kind" | "state">;

/**
 * Whether `T` holds an item, itself or in any record or list within it:
 * true where a record has every one of an item's naming fields. A map
 * keyed by any string names no field, so it holds an item only where its
 * values do. An item's core fields are strings, numbers and booleans, so
 * `OnlyScalars` takes a copy of them, which this finds.
 */
type HasItem<T> = T extends string | number | boolean
  ? false
  : T extends readonly (infer E)[]
    ? HasItem<E>
    : T extends object
      ? string extends keyof T
        ? HasItem<T[string]>
        : [ItemKeys] extends [keyof T]
          ? true
          : true extends { [K in keyof T]-?: HasItem<T[K]> }[keyof T]
            ? true
            : false
      : false;

// The type-level checks: each line type-checks only while its claim holds.
const VIEW_IS_SCALARS: OnlyScalars<ViewState> = true;
const VIEW_HOLDS_NO_ITEM: HasItem<ViewState> = false;
const PANE_VIEW_IS_THE_VIEW: PaneState["view"] extends ViewState ? true : false = true;
// The checks themselves refuse what isn't scalars, a function or a date in
// a view, and find an item, held whole or in a list.
const DATE_IS_NO_SCALAR: OnlyScalars<Readonly<{ ring: string; item: Readonly<{ at: Date }> }>> = false;
const FUNCTION_IS_NO_SCALAR: OnlyScalars<Readonly<{ draw: () => string }>> = false;
const HELD_ITEM_IS_FOUND: HasItem<Readonly<{ focus: Readonly<{ held: ItemOf }> }>> = true;
const LISTED_ITEM_IS_FOUND: HasItem<Readonly<{ shown: readonly ItemOf[] }>> = true;
/** A copy of an item's core fields, which `OnlyScalars` takes and `HasItem` finds. */
type CoreCopy = Readonly<{ held: Pick<ItemOf, "id" | "kind" | "owner" | "links" | "state"> }>;
const CORE_COPY_IS_SCALARS: OnlyScalars<CoreCopy> = true;
const CORE_COPY_IS_FOUND: HasItem<CoreCopy> = true;
// A map keyed by any string is no item, though an item among its values is found.
const MAP_IS_NO_ITEM: HasItem<Readonly<Record<string, boolean>>> = false;
const FOLDS_MAP_IS_NO_ITEM: HasItem<Readonly<{ folds: Readonly<Record<string, boolean>> }>> = false;
const ITEM_IN_MAP_IS_FOUND: HasItem<Readonly<Record<string, ItemOf>>> = true;

/** The state after `events`, from `from`. */
const after = (events: readonly Event[], from: PaneState = START): PaneState =>
  events.reduce((state, event) => step(state, event).state, from);

describe("the view's type", () => {
  test("holds strings, numbers and booleans alone, and no item", () => {
    expect([VIEW_IS_SCALARS, VIEW_HOLDS_NO_ITEM, PANE_VIEW_IS_THE_VIEW]).toEqual([true, false, true]);
    expect([DATE_IS_NO_SCALAR, FUNCTION_IS_NO_SCALAR, HELD_ITEM_IS_FOUND, LISTED_ITEM_IS_FOUND]).toEqual([false, false, true, true]);
    expect([CORE_COPY_IS_SCALARS, CORE_COPY_IS_FOUND]).toEqual([true, true]);
    expect([MAP_IS_NO_ITEM, FOLDS_MAP_IS_NO_ITEM, ITEM_IN_MAP_IS_FOUND]).toEqual([false, false, true]);
  });
});

describe("the keys panel", () => {
  test("is closed before anything has happened", () => {
    expect(INITIAL_PANE.view.focus.keysOpen).toBe(false);
  });

  test("opens at its button's press and closes at the next, asking nothing of the hooks", () => {
    const opened = step(START, { type: "keys-toggled" });

    expect(opened).toEqual({ state: { ...START, view: { ...START.view, focus: { ...START.view.focus, keysOpen: true } } }, effects: [] });
    expect(after([{ type: "keys-toggled" }, { type: "keys-toggled" }])).toEqual(START);
  });

  test("closes with the pane, however it closes, and stays closed at a second close", () => {
    expect(after([{ type: "keys-toggled" }, { type: "pane-closed" }]).view.focus.keysOpen).toBe(false);
    expect(after([{ type: "pane-closed" }])).toEqual(START);
    expect(step(START, { type: "pane-closed" }).effects).toEqual([]);
  });

  test("is left as it is by a session's start and by Submit, which move the rest of the state", () => {
    const opened = after([{ type: "keys-toggled" }]);

    expect(after([{ type: "session-started" }, { type: "submit-pressed" }, { type: "refresh-asked", releases: true }], opened).view).toEqual(opened.view);
  });
});

describe("the view's steps", () => {
  test("take the view's events alone", () => {
    expect(Object.keys(VIEW_STEPS).sort()).toEqual(["keys-toggled", "pane-closed"]);
  });

  test("are what `step` gives for each", () => {
    (["keys-toggled", "pane-closed"] as const).forEach((type) => {
      expect(stepView(START, { type })).toEqual(step(START, { type }));
    });
  });
});
