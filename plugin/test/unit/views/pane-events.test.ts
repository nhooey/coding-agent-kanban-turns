// The step a part's table of steps gives: an event stepped by the step its
// type names among the table's own keys, and any other left as it is,
// asking nothing, a name only an object's prototype holds among them.

import { describe, test } from "node:test";
import { expect } from "expect";

import { stepBy } from "../../../src/views/pane-events.ts";
import type { Steps, ViewEvent } from "../../../src/views/pane-events.ts";
import { START } from "../../fixtures/submit.ts";

/** A table whose steps say which ran: the toggle's counts a press and asks to open the pane, the close's asks nothing. */
const TABLE: Steps<ViewEvent> = {
  "keys-toggled": (state) => ({ state: { ...state, presses: state.presses + 1 }, effects: [{ kind: "open-pane" }] }),
  "pane-closed": (state) => ({ state, effects: [] }),
};

describe("stepBy", () => {
  test("steps an event by the step its type names among the table's own keys", () => {
    expect(stepBy<ViewEvent>(TABLE)(START, { type: "keys-toggled" })).toEqual({
      state: { ...START, presses: START.presses + 1 },
      effects: [{ kind: "open-pane" }],
    });
  });

  test("leaves the state as it is, asking nothing, for a type the table doesn't hold", () => {
    const toggleless: Steps<ViewEvent> = { "pane-closed": TABLE["pane-closed"] } as unknown as Steps<ViewEvent>;
    const stepped = stepBy<ViewEvent>(toggleless)(START, { type: "keys-toggled" });

    expect(stepped).toEqual({ state: START, effects: [] });
    expect(stepped.state).toBe(START);
  });

  test("leaves the state as it is for a type only an object's prototype holds, such as `constructor`", () => {
    (["constructor", "toString", "hasOwnProperty", "__proto__"] as const).forEach((type) => {
      const stepped = stepBy<ViewEvent>(TABLE)(START, { type } as unknown as ViewEvent);

      expect(stepped).toEqual({ state: START, effects: [] });
      expect(stepped.state).toBe(START);
    });
  });
});
