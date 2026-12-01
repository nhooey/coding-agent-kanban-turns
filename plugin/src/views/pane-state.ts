// The pane's state as one value, and the one function that moves it: every
// change is an `Event`, and `step` answers with the next state and the
// effects to run, as data. The hooks run the effects and dispatch what each
// answers as another event, so data flows one way. No `$`, no I/O.
//
// Each part of the state is a module of its own, with the steps of the
// events it takes: Submit in pane-submit.ts, the refresh in
// pane-refresh.ts and the settings in pane-settings.ts. `step` composes
// them, each event stepped by the one part that takes it. The pane's view,
// the draft, its folds and its focus ring, keeps its own atoms in the
// hooks, which `step` reads nothing of, and writes only when an effect
// says to.

import type { PaneState } from "../../types/index.d.ts";
import { emptyRaised } from "../items/raised.ts";
import type { Event, Steps } from "./pane-events.ts";
import { stepBy } from "./pane-events.ts";
import { REFRESH_STEPS } from "./pane-refresh.ts";
import { SETTINGS_STEPS } from "./pane-settings.ts";
import { IDLE, NO_ASIDE, SUBMIT_STEPS } from "./pane-submit.ts";

/** The pane's state before anything has happened. */
export const INITIAL_PANE: PaneState = {
  presses: 0,
  submit: IDLE,
  overtaken: [],
  aside: NO_ASIDE,
  refresh: { asked: 0, shown: 0, reads: [] },
  raised: emptyRaised,
  sent: [],
  merged: [],
  closed: [],
  opened: [],
  unread: "",
  counts: "",
  settings: { tag: "unread", asked: 0 },
};

/** Every part's steps, by the events each takes: one part for each event. */
const STEPS: Steps<Event> = { ...SUBMIT_STEPS, ...SETTINGS_STEPS, ...REFRESH_STEPS };

/** The pane's state after `event`, and the effects to run for it, in order, as the part that takes it steps it. */
export const step = stepBy<Event>(STEPS);

/**
 * What a read's answer that fails to step drops in its place, so no
 * refresh waits on it: a transcript read's, its refresh; a settings read's,
 * that read. None for any other event.
 */
export const droppedOf = (event: Event): Event | undefined =>
  event.type === "transcript-read"
    ? { type: "read-dropped", refresh: event.refresh }
    : event.type === "settings-read"
      ? { type: "settings-dropped", read: event.read }
      : undefined;
