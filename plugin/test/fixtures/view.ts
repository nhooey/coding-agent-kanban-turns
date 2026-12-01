// What the tests of the view's part drive it with: the random events of
// the pane's view, beside Submit's and the refresh's in ./submit.ts and
// ./refresh.ts.

import fc from "fast-check";

import type { Event } from "../../src/views/pane-events.ts";

/** Any event of the view: the keys panel's toggle, and the pane's close. */
export const viewEventArb: fc.Arbitrary<Event> = fc.constantFrom<Event>({ type: "keys-toggled" }, { type: "pane-closed" });
