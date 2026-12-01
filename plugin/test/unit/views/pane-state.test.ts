// The pane's step composed of its parts: each event is stepped by the one
// part that takes it, Submit, the refresh, the settings or the view, and
// `step` gives what that part's own step gives, over random walks of every
// event the pane takes, answers to its calls among them.

import { describe, test } from "node:test";
import { expect } from "expect";
import fc from "fast-check";

import type { Event, Stepped } from "../../../src/views/pane-events.ts";
import { REFRESH_STEPS, stepRefresh } from "../../../src/views/pane-refresh.ts";
import { SETTINGS_STEPS, stepSettings } from "../../../src/views/pane-settings.ts";
import { step } from "../../../src/views/pane-state.ts";
import { SUBMIT_STEPS, stepSubmit } from "../../../src/views/pane-submit.ts";
import { VIEW_STEPS, stepView } from "../../../src/views/pane-view.ts";
import type { PaneState } from "../../../types/index.d.ts";
import { paneCommandsArb, paneEventArb, walkPane } from "../../fixtures/refresh.ts";
import { startArb } from "../../fixtures/submit.ts";
import { viewEventArb } from "../../fixtures/view.ts";

/** A part's own step, taken as one of any event, since each is checked only on the events its table names. */
type AnyStep = (state: PaneState, event: Event) => Stepped;

/** Each part's step, by the event types it takes. */
const PARTS: readonly Readonly<{ name: string; types: readonly string[]; step: AnyStep }>[] = [
  { name: "submit", types: Object.keys(SUBMIT_STEPS), step: stepSubmit as AnyStep },
  { name: "refresh", types: Object.keys(REFRESH_STEPS), step: stepRefresh as AnyStep },
  { name: "settings", types: Object.keys(SETTINGS_STEPS), step: stepSettings as AnyStep },
  { name: "view", types: Object.keys(VIEW_STEPS), step: stepView as AnyStep },
];

/** The parts that take events of `type`. */
const takersOf = (type: string): readonly string[] => PARTS.filter((part) => part.types.includes(type)).map((part) => part.name);

/** One step of a walk: the state before it, the event, and what `step` made of it. */
type Walked = Readonly<{ before: PaneState; event: Event; stepped: Stepped }>;

/** `events` stepped in turn from `from`, each with the state before it. */
const walkEvents = (events: readonly Event[], from: PaneState): readonly Walked[] =>
  events.reduce<readonly Walked[]>(
    (sofar, event) => ((before) => [...sofar, { before, event, stepped: step(before, event) }])(sofar.at(-1)?.stepped.state ?? from),
    [],
  );

/** Whether `step` gave, at each step of `walk`, what the part that takes its event gives. */
const isEachPartsOwn = (walk: readonly Walked[]): boolean =>
  walk.every(({ before, event, stepped }) => {
    const part = PARTS.find((each) => each.types.includes(event.type));

    return part !== undefined && expect(part.step(before, event)).toEqual(stepped) === undefined;
  });

describe("step", () => {
  test("gives each part an event type of its own: no type is taken by two parts", () => {
    const types = PARTS.flatMap((part) => part.types);

    expect(types.filter((type) => takersOf(type).length !== 1)).toEqual([]);
  });

  test("steps every event as the one part that takes it steps it, over random walks", () => {
    fc.assert(fc.property(startArb, paneCommandsArb, (from, commands) => isEachPartsOwn(walkPane(commands, from))));
  });

  test("steps the view's events, among any other, as the view's part steps them", () => {
    fc.assert(
      fc.property(startArb, fc.array(fc.oneof(paneEventArb, viewEventArb), { maxLength: 60 }), (from, events) =>
        isEachPartsOwn(walkEvents(events, from)),
      ),
    );
  });
});
