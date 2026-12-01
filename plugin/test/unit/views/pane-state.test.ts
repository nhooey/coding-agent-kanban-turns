// The pane's step composed of its parts: each event is stepped by the one
// part that takes it, Submit, the refresh or the settings, and `step`
// gives what that part's own step gives, over random walks of every event
// the pane takes, answers to its calls among them.

import { describe, test } from "node:test";
import { expect } from "expect";
import fc from "fast-check";

import type { Event, Stepped } from "../../../src/views/pane-events.ts";
import { REFRESH_STEPS, stepRefresh } from "../../../src/views/pane-refresh.ts";
import { SETTINGS_STEPS, stepSettings } from "../../../src/views/pane-settings.ts";
import { step } from "../../../src/views/pane-state.ts";
import { SUBMIT_STEPS, stepSubmit } from "../../../src/views/pane-submit.ts";
import type { PaneState } from "../../../types/index.d.ts";
import { paneCommandsArb, walkPane } from "../../fixtures/refresh.ts";
import { startArb } from "../../fixtures/submit.ts";

/** Each part's step, by the event types it takes. */
const PARTS: readonly Readonly<{ name: string; types: readonly string[]; step: (state: PaneState, event: Event) => Stepped }>[] = [
  { name: "submit", types: Object.keys(SUBMIT_STEPS), step: stepSubmit as (state: PaneState, event: Event) => Stepped },
  { name: "refresh", types: Object.keys(REFRESH_STEPS), step: stepRefresh as (state: PaneState, event: Event) => Stepped },
  { name: "settings", types: Object.keys(SETTINGS_STEPS), step: stepSettings as (state: PaneState, event: Event) => Stepped },
];

/** The parts that take events of `type`. */
const takersOf = (type: string): readonly string[] => PARTS.filter((part) => part.types.includes(type)).map((part) => part.name);

describe("step", () => {
  test("gives each part an event type of its own: no type is taken by two parts", () => {
    const types = PARTS.flatMap((part) => part.types);

    expect(types.filter((type) => takersOf(type).length !== 1)).toEqual([]);
  });

  test("steps every event as the one part that takes it steps it, over random walks", () => {
    fc.assert(
      fc.property(startArb, paneCommandsArb, (from, commands) =>
        walkPane(commands, from).every(({ before, event, stepped }) => {
          const part = PARTS.find((each) => each.types.includes(event.type));

          return part !== undefined && expect(part.step(before, event)).toEqual(stepped) === undefined;
        }),
      ),
    );
  });
});
