// The view's differential test: the old handlers, the oracle in
// test/oracle/view.ts, and `step` driven through the same random
// sequences of what the person and the engine do, every other event the
// pane takes among them, find the same view after each. The hooks
// dispatch one event for each: a press of `? Keys` its toggle, a close of
// the pane its close, and a close of anything else none.

import { describe, test } from "node:test";
import { expect } from "expect";
import fc from "fast-check";

import type { Event } from "../../../src/views/pane-events.ts";
import type { PaneState } from "../../../types/index.d.ts";
import { oldView, paneClosed, toggleKeys } from "../../oracle/view.ts";
import type { OldView } from "../../oracle/view.ts";
import { paneEventArb } from "../../fixtures/refresh.ts";
import { START } from "../../fixtures/submit.ts";
import { step } from "../../../src/views/pane-state.ts";

/** What happens: a press of `? Keys`, a close of the pane or of something else, or any other event the pane takes, which no old view handler saw. */
type Happening = Readonly<{ do: "keys" } | { do: "close"; isPane: boolean } | { do: "event"; event: Event }>;

const happeningArb: fc.Arbitrary<Happening> = fc.oneof(
  { arbitrary: fc.constant<Happening>({ do: "keys" }), weight: 3 },
  { arbitrary: fc.boolean().map((isPane): Happening => ({ do: "close", isPane })), weight: 2 },
  { arbitrary: paneEventArb.map((event): Happening => ({ do: "event", event })), weight: 2 },
);

/** The events the hooks dispatch for `happening`. */
const dispatched = (happening: Happening): readonly Event[] =>
  happening.do === "keys"
    ? [{ type: "keys-toggled" }]
    : happening.do === "close"
      ? happening.isPane
        ? [{ type: "pane-closed" }]
        : []
      : [happening.event];

/** What the old handlers do for `happening`. */
const oldDoes = async ($: OldView, happening: Happening): Promise<void> => {
  if (happening.do === "keys") {
    await toggleKeys($);
  } else if (happening.do === "close") {
    await paneClosed($, happening.isPane);
  }
};

/** The view as each side has it: whether the keys panel is open. */
type Seen = Readonly<{ keysOpen: boolean }>;

const newSeen = (state: PaneState): Seen => ({ keysOpen: state.view.focus.keysOpen });
const oldSeen = ($: OldView): Seen => ({ keysOpen: $.atoms.isKeysOpen });

/** A walk so far: the pane's state the hooks' events have stepped to, and the view each side had after each happening. */
type Walk = Readonly<{ state: PaneState; seen: readonly (readonly [Seen, Seen])[] }>;

/** Each happening done by the old handlers on `$`, and its events stepped from `from`, with the view each side has after it. */
const walked = ($: OldView, happenings: readonly Happening[], from: PaneState): Promise<Walk> =>
  happenings.reduce<Promise<Walk>>(async (sofar, happening) => {
    const { state, seen } = await sofar;
    const next = dispatched(happening).reduce((now, event) => step(now, event).state, state);
    await oldDoes($, happening);

    return { state: next, seen: [...seen, [oldSeen($), newSeen(next)] as const] };
  }, Promise.resolve({ state: from, seen: [] }));

describe("the view, old handlers against `step`", () => {
  test("is the same after every step of a random sequence", async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(happeningArb, { maxLength: 60 }), async (happenings) => {
        const { seen } = await walked(oldView(), happenings, START);

        expect(seen.filter(([old, now]) => old.keysOpen !== now.keysOpen)).toEqual([]);
      }),
    );
  });

  test("reaches an open panel, a close of the pane while it's open, and a close of something else", () => {
    const samples = fc.sample(fc.array(happeningArb, { maxLength: 60 }), { numRuns: 200, seed: 1 });
    const opensThenCloses = (happenings: readonly Happening[]): boolean =>
      happenings.reduce(
        (sofar, each) => {
          const closesPane = each.do === "close" && each.isPane;

          return { isOpen: each.do === "keys" ? !sofar.isOpen : closesPane ? false : sofar.isOpen, isReached: sofar.isReached || (closesPane && sofar.isOpen) };
        },
        { isOpen: false, isReached: false },
      ).isReached;

    expect(samples.some(opensThenCloses)).toBe(true);
    expect(samples.some((happenings) => happenings.some((each) => each.do === "close" && !each.isPane))).toBe(true);
  });
});
