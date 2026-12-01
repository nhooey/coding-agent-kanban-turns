// What moves the pane's state and what a step asks the hooks to do, for
// every part of it, Submit, the refresh and the settings: the events, each
// part's own, the effects as data, and a part's steps, keyed by the events
// it takes. Types alone, beside the one function that steps an event by
// such a table, so every part and the step that composes them share them.
// No `$`, no I/O.

import type { DecideItem, Loaded, PaneState, StatusRead, Turn } from "../../types/index.d.ts";

/** Why the box is read: for Submit to send it, or to put a refused draft back after what it holds. */
export type ReadPurpose = "submit" | "put-back";

/** Why the box is filled: emptied before a draft is sent, or a refused draft put back. */
export type FillPurpose = "empty" | "put-back";

/**
 * What a prompt call a press made answered, by the press's number; or
 * that running the effects of one of its steps failed, with why.
 */
export type Answer = Readonly<
  | { type: "prompt-read"; press: number; purpose: ReadPurpose; text: string }
  | {
      type: "prompt-filled";
      press: number;
      purpose: FillPurpose;
      isFilled: boolean;
    }
  | { type: "prompt-submitted"; press: number; refusal?: string }
  | { type: "press-failed"; press: number; why: string }
>;

/** What a refresh's transcript read found: the session's turns, or why it couldn't read them. */
export type Found = Readonly<{ turns: readonly Turn[] } | { problem: string }>;

/** The refresh a status reader's answer is for, with the turns and the window its count line was drawn from. */
export type StatusesAsked = Readonly<{
  refresh: number;
  turns: readonly Turn[];
  window: number;
}>;

/**
 * Submit's events: a session's start, which overtakes a press under way, a
 * main-loop turn's start and end, the person's press, and what a prompt
 * call a press made answered.
 */
export type SubmitEvent =
  | Readonly<
      | { type: "session-started" }
      | { type: "turn-started"; turn: string }
      | { type: "turn-completed"; turn: string }
      | { type: "submit-pressed" }
    >
  | Answer;

/**
 * The settings' events: a read of the settings files that no refresh waits
 * on, as a tool or a command asks for.
 */
export type SettingsEvent = Readonly<{ type: "settings-asked" }>;

/**
 * The refresh's events: another session joined, the items a
 * `kanban_options` call drew, a refresh asked for, a settings read
 * answered or dropped, which a refresh may wait on, a transcript read
 * answered or dropped, what a status reader read, `over` the ids of the
 * turns read when it was asked, and the items looked at. `read-dropped` is
 * a transcript read whose answer couldn't be stepped, and
 * `settings-dropped` a settings read whose answer couldn't, so no refresh
 * waits on either.
 */
export type RefreshEvent = Readonly<
  | { type: "session-joined"; session: string }
  | { type: "items-drawn"; items: readonly DecideItem[] }
  | { type: "refresh-asked"; releases: boolean }
  | { type: "settings-read"; read: number; loaded: Loaded }
  | { type: "settings-dropped"; read: number }
  | { type: "transcript-read"; refresh: number; found: Found }
  | { type: "read-dropped"; refresh: number }
  | { type: "statuses-found"; reads: readonly StatusRead[]; over: readonly string[]; said?: string; asked?: StatusesAsked }
  | { type: "announced" }
  | { type: "seen" }
>;

/** The view's events: the keys panel's button pressed, and any close of the pane. */
export type ViewEvent = Readonly<{ type: "keys-toggled" } | { type: "pane-closed" }>;

/** Every change to the pane's state: the person's presses, the engine's events, and what an effect answered, each one part's. */
export type Event = SubmitEvent | SettingsEvent | RefreshEvent | ViewEvent;

/**
 * What `step` asks the hooks to do. Reading, filling and submitting the
 * prompt answer with an event, under the number of the press that asked;
 * reading the transcript and asking `gh` answer under the refresh's
 * number, and reading the settings files under the read's; the rest answer
 * nothing. `set-draft` writes the hooks' draft atom, the prompt box's
 * text as the plugin last wrote it.
 */
export type Effect = Readonly<
  | { kind: "read-prompt"; press: number; purpose: ReadPurpose }
  | {
      kind: "fill-prompt";
      press: number;
      purpose: FillPurpose;
      text: string;
      mode: "replace" | "append";
    }
  | { kind: "submit-prompt"; press: number; text: string }
  | { kind: "close-pane" }
  | { kind: "set-draft"; text: string }
  | { kind: "read-settings"; read: number }
  | { kind: "read-transcript"; refresh: number }
  | {
      kind: "ask-statuses";
      refs: readonly string[];
      timeoutMs: number;
      asked: StatusesAsked;
    }
  | { kind: "open-pane" }
  | { kind: "reveal"; to: "start" }
>;

/** The next state, and the effects to run, in order. */
export type Stepped = Readonly<{ state: PaneState; effects: readonly Effect[] }>;

/** A part's steps: for each event it takes, by its type, the state after it and the effects to run. */
export type Steps<E extends Event> = Readonly<{
  [T in E["type"]]: (state: PaneState, event: Extract<E, Readonly<{ type: T }>>) => Stepped;
}>;

/**
 * The step a table of steps gives: the state after `event`, by the step
 * its type names among the table's own keys; for a type the table doesn't
 * hold, the state as it is, asking nothing, a name such as `constructor`
 * that only an object's prototype holds among them.
 */
export const stepBy =
  <E extends Event>(steps: Steps<E>) =>
  (state: PaneState, event: E): Stepped =>
    Object.hasOwn(steps, event.type)
      ? (steps[event.type as E["type"]] as (state: PaneState, event: E) => Stepped)(state, event)
      : { state, effects: [] };
