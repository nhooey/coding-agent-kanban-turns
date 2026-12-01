// The Submit part of the pane's state: a press of Submit, numbered, read,
// emptied, sent and, when the engine refuses it, put back, each prompt
// call's answer moving only the press that asked; the presses a session's
// start overtook, which finish as they would have; the main-loop turn
// Submit waits out; and the answers Submit holds Done until a turn's end
// reads them. No `$`, no I/O.

import type { Aside, Held, PaneState, Press, Raised, Settlement, Submit, SubmitStage } from "../../types/index.d.ts";
import { closesOnSubmit, heldNow, released, sentOf, withHeld, withSent } from "../items/raised.ts";
import type { Answer, Effect, Event, Stepped, Steps, SubmitEvent } from "./pane-events.ts";
import { stepBy } from "./pane-events.ts";
import { isClosedWhenAllSubmitted } from "./pane-settings.ts";
import { NOT_EMPTIED_TEXT, failedText, notPutBackText, notSentText, putBackText, submitStep } from "./view.ts";

export const IDLE: Submit = { tag: "idle" };
export const NO_ASIDE: Aside = { said: "", presses: 0 };

/** The raised items as the pane and a reply draw them: the answers Submit holds Done until the turn's end reads them. */
export const shownOf = (state: PaneState): Raised =>
  withSent(state.raised, heldNow(state.sent));

type Pressed = Extract<Submit, { tag: "pressed" }>;
type Sending = Extract<Press, { at: "sending" }>;

/** What Submit and its effects become. */
type SubmitStepped = Readonly<{ submit: Submit; effects: readonly Effect[] }>;

const stays = (submit: Submit): SubmitStepped => ({ submit, effects: [] });

/** The turn Submit knows to be running, if any. */
export const turnOf = (submit: Submit): string | undefined =>
  submit.tag === "idle" ? undefined : submit.turn;

/** Submit once a press ends saying `why`, with `turn` still running; idle or running when it says nothing. */
const ended = (why: string, turn: string | undefined): Submit =>
  why !== ""
    ? { tag: "refused", why, ...(turn === undefined ? {} : { turn }) }
    : turn === undefined
      ? IDLE
      : { tag: "running", turn };

/** A main-loop turn starting: Submit waits it out, and what the last press said no longer applies. A press under way keeps going, the turn noted. */
const turnStarted = (submit: Submit, turn: string): Submit =>
  submit.tag === "pressed"
    ? { ...submit, turn, said: "" }
    : { tag: "running", turn };

/** A main-loop turn ending: it clears only the turn it names, so a late end of an earlier turn leaves a later one running. */
const turnCompleted = (submit: Submit, turn: string): Submit =>
  turnOf(submit) !== turn
    ? submit
    : submit.tag === "running"
      ? IDLE
      : submit.tag === "refused"
        ? { tag: "refused", why: submit.why }
        : submit.tag === "pressed"
          ? { tag: "pressed", press: submit.press, said: submit.said }
          : submit;

/** Submit pressed: the next press reads the box, but only while no turn runs and no press is under way. */
const pressed = (state: PaneState): Stepped => {
  const { submit } = state;
  const press = state.presses + 1;

  return submit.tag === "idle" ||
    (submit.tag === "refused" && submit.turn === undefined)
    ? {
        state: {
          ...state,
          presses: press,
          submit: {
            tag: "pressed",
            press: { press, at: "reading" },
            said: submit.tag === "refused" ? submit.why : "",
          },
        },
        effects: [{ kind: "read-prompt", press, purpose: "submit" }],
      }
    : { state, effects: [] };
};

/**
 * Where a press goes on an answer: on to its next step, holding the
 * answers its draft sends Done; to its end, saying why, or nothing once
 * its draft went through; or to an end that says nothing new, its box of
 * blanks or a turn running when the box was read. A press that puts its
 * answers back releases its own holds, and no other press's.
 */
type Next = Readonly<{
  to: "next";
  press: Press;
  effects: readonly Effect[];
  holds?: readonly Settlement[];
  releases?: true;
}>;
type End = Readonly<{
  to: "end";
  why: string;
  effects: readonly Effect[];
  releases?: true;
}>;
type Moved = Next | End | Readonly<{ to: "skip" }>;

const ends = (why: string, effects: readonly Effect[] = []): End => ({
  to: "end",
  why,
  effects,
});

const next = (
  press: Sending,
  stage: SubmitStage,
  effects: readonly Effect[],
): Next => ({ to: "next", press: { ...press, stage }, effects });

/** The box read for a press: a box of blanks, or one read while a turn ran, sends nothing; one the engine would mangle stays with why; the rest is emptied to send. */
const readForSubmit = (
  press: number,
  text: string,
  isTurnRunning: boolean,
): Moved => {
  const step = submitStep(text, isTurnRunning);

  return "send" in step
    ? {
        to: "next",
        press: {
          press,
          at: "sending",
          draft: step.send,
          stage: { at: "emptying" },
        },
        effects: [
          {
            kind: "fill-prompt",
            press,
            purpose: "empty",
            text: "",
            mode: "replace",
          },
        ],
      }
    : "refuse" in step
      ? ends(step.refuse)
      : { to: "skip" };
};

/** The box emptied, or not: an emptied box sends the draft, its answers Done until the turn's end reads them; one that kept the draft sends nothing. */
const emptied = (press: Sending, isFilled: boolean, state: PaneState): Moved =>
  isFilled ? sending(press, sentOf(press.draft, shownOf(state))) : ends(NOT_EMPTIED_TEXT);

/** The draft sent, the box emptied: the answers it moves are Done, held under the press, until the turn's end reads them. */
const sending = (press: Sending, moved: readonly Settlement[]): Moved => ({
  ...next(press, { at: "submitting", moved }, [
    { kind: "set-draft", text: "" },
    { kind: "submit-prompt", press: press.press, text: press.draft },
  ]),
  holds: moved,
});

/**
 * The engine's answer to the draft sent: one it took ends the press, and
 * closes the pane when it leaves nothing open and the setting says to; one
 * it refused puts the press's own answers back among the open items and
 * reads the box to put the draft back.
 */
const submitted = (
  press: Sending,
  refusal: string | undefined,
  state: PaneState,
): Moved =>
  refusal === undefined
    ? ends(
        "",
        closesOnSubmit(
          state.raised,
          heldNow(state.sent),
          isClosedWhenAllSubmitted(state.settings),
        )
          ? [{ kind: "close-pane" }]
          : [],
      )
    : {
        ...next(press, { at: "reading-back", refusal }, [
          { kind: "read-prompt", press: press.press, purpose: "put-back" },
        ]),
        releases: true,
      };

/** The box read to put a refused draft back: the draft goes after what it holds. */
const readForPutBack = (press: Sending, refusal: string, box: string): Moved =>
  next(press, { at: "putting-back", refusal, box }, [
    {
      kind: "fill-prompt",
      press: press.press,
      purpose: "put-back",
      text: putBackText(box, press.draft),
      mode: "append",
    },
  ]);

/** The box taking a refused draft back, or not: the pane says why it wasn't sent, and the draft itself when the box couldn't take it. */
const putBack = (
  press: Sending,
  stage: Extract<SubmitStage, { at: "putting-back" }>,
  isFilled: boolean,
): Moved =>
  isFilled
    ? ends(notSentText(stage.refusal, stage.box !== ""), [
        {
          kind: "set-draft",
          text: `${stage.box}${putBackText(stage.box, press.draft)}`,
        },
      ])
    : ends(notPutBackText(stage.refusal, press.draft));

/** A step of the press failed: it ends, naming its draft once it has one, and puts back any answers it held Done. */
const failed = (press: Press, why: string): Moved => ({
  ...ends(press.at === "reading" ? failedText(why) : failedText(why, press.draft)),
  releases: true,
});

/** Where `press` goes on `answer`; undefined for an answer its stage didn't ask for, which is dropped. */
const advanced = (
  press: Press,
  answer: Answer,
  state: PaneState,
): Moved | undefined => {
  if (answer.type === "press-failed") {
    return failed(press, answer.why);
  }
  if (press.at === "reading") {
    return answer.type === "prompt-read" && answer.purpose === "submit"
      ? readForSubmit(press.press, answer.text, turnOf(state.submit) !== undefined)
      : undefined;
  }
  const { stage } = press;

  switch (stage.at) {
    case "emptying":
      return answer.type === "prompt-filled" && answer.purpose === "empty"
        ? emptied(press, answer.isFilled, state)
        : undefined;
    case "submitting":
      return answer.type === "prompt-submitted"
        ? submitted(press, answer.refusal, state)
        : undefined;
    case "reading-back":
      return answer.type === "prompt-read" && answer.purpose === "put-back"
        ? readForPutBack(press, stage.refusal, answer.text)
        : undefined;
    case "putting-back":
      return answer.type === "prompt-filled" && answer.purpose === "put-back"
        ? putBack(press, stage, answer.isFilled)
        : undefined;
  }
};

/** The answers held once press `press` has moved: its own put back, or its draft's held, every other press's left as they were. */
const heldAfter = (sent: readonly Held[], press: number, moved: Moved): readonly Held[] => {
  const kept = moved.to !== "skip" && moved.releases === true ? released(sent, press) : sent;

  return moved.to === "next" && moved.holds !== undefined
    ? withHeld(kept, press, moved.holds)
    : kept;
};

/**
 * The press under way moved: on, or ended with what it says, or ended
 * keeping what the pane said before it. An end, sent or not, clears what an
 * overtaken press said before this press was pressed, as this press's own
 * message stands in its place. A press that sends nothing and says nothing
 * new, for a box of blanks or one read while a turn ran, keeps all the
 * pane said before it, what an overtaken press said among it.
 */
const foregroundMoved = (state: PaneState, submit: Pressed, moved: Moved): Stepped => {
  const press = submit.press.press;
  const s: SubmitStepped =
    moved.to === "next"
      ? { submit: { ...submit, press: moved.press }, effects: moved.effects }
      : moved.to === "end"
        ? { submit: ended(moved.why, submit.turn), effects: moved.effects }
        : stays(ended(submit.said, submit.turn));

  return {
    state: {
      ...state,
      submit: s.submit,
      sent: heldAfter(state.sent, press, moved),
      aside: moved.to === "end" && state.aside.presses < press ? NO_ASIDE : state.aside,
    },
    effects: s.effects,
  };
};

/**
 * An overtaken press moved: on, or gone, what it ended saying kept apart
 * from what the pane says of the press under way, which it leaves as it
 * is.
 */
const overtakenMoved = (state: PaneState, at: number, press: Press, moved: Moved): Stepped => {
  const sent = heldAfter(state.sent, press.press, moved);

  return moved.to === "next"
    ? {
        state: {
          ...state,
          sent,
          overtaken: state.overtaken.map((p, n) => (n === at ? moved.press : p)),
        },
        effects: moved.effects,
      }
    : {
        state: {
          ...state,
          sent,
          aside:
            moved.to === "end"
              ? { said: moved.why, presses: state.presses }
              : state.aside,
          overtaken: state.overtaken.filter((_, n) => n !== at),
        },
        effects: moved.to === "end" ? moved.effects : [],
      };
};

/**
 * An answer to a press's prompt call: it moves only the press whose number
 * it carries, the one under way or one a session's start overtook, and
 * only at the stage that asked for it. Any other is dropped. A box read
 * while a turn runs, as Submit knows it, sends nothing.
 */
const answered = (state: PaneState, answer: Answer): Stepped => {
  const { submit } = state;

  if (submit.tag === "pressed" && submit.press.press === answer.press) {
    const moved = advanced(submit.press, answer, state);

    return moved === undefined
      ? { state, effects: [] }
      : foregroundMoved(state, submit, moved);
  }
  const at = state.overtaken.findIndex((p) => p.press === answer.press);
  const press = state.overtaken[at];
  const moved =
    press === undefined ? undefined : advanced(press, answer, state);

  return moved === undefined || press === undefined
    ? { state, effects: [] }
    : overtakenMoved(state, at, press, moved);
};

const withSubmit = (state: PaneState, submit: Submit): Stepped => ({
  state: { ...state, submit },
  effects: [],
});

/**
 * A session starting: no turn runs, nothing is said and no sent answer
 * waits for a turn's end: the refresh reads what a sent answer did. A
 * press under way finishes, overtaken.
 */
const sessionStarted = (state: PaneState): Stepped => ({
  state: {
    ...state,
    submit: IDLE,
    aside: NO_ASIDE,
    sent: [],
    overtaken:
      state.submit.tag === "pressed"
        ? [...state.overtaken, state.submit.press]
        : state.overtaken,
  },
  effects: [],
});

/** Submit's steps, by the events they take. */
export const SUBMIT_STEPS: Steps<SubmitEvent> = {
  "session-started": sessionStarted,
  "turn-started": (state, event) => ({
    state: {
      ...withSubmit(state, turnStarted(state.submit, event.turn)).state,
      aside: NO_ASIDE,
    },
    effects: [],
  }),
  "turn-completed": (state, event) => withSubmit(state, turnCompleted(state.submit, event.turn)),
  "submit-pressed": pressed,
  "prompt-read": answered,
  "prompt-filled": answered,
  "prompt-submitted": answered,
  "press-failed": answered,
};

/** Submit's own step. */
export const stepSubmit = stepBy<SubmitEvent>(SUBMIT_STEPS);

/** Whether press `press` is under way in `state`, or overtaken and finishing. */
const isLive = (state: PaneState, press: number): boolean =>
  (state.submit.tag === "pressed" && state.submit.press.press === press) ||
  state.overtaken.some((p) => p.press === press);

/**
 * The press to end when stepping `event` or running its effects failed,
 * given `state`, the one written for it: the press the effects asked a
 * prompt call for, else the one whose answer `event` is, while that press
 * is under way or overtaken in `state`. None for a press already ended, or
 * a failure already ending one, so the failure is the caller's.
 */
export const failingPress = (
  state: PaneState,
  event: Event,
  effects: readonly Effect[],
): number | undefined => {
  const press =
    event.type === "press-failed"
      ? undefined
      : (effects.flatMap((e) => ("press" in e ? [e.press] : []))[0] ??
        ("press" in event ? event.press : undefined));

  return press !== undefined && isLive(state, press) ? press : undefined;
};

/** What Submit shows: whether a press would do nothing now, and what the pane says of the last one. */
export const submitShown = (
  submit: Submit,
): Readonly<{ isBusy: boolean; problem: string }> => ({
  isBusy:
    submit.tag === "running" ||
    submit.tag === "pressed" ||
    (submit.tag === "refused" && submit.turn !== undefined),
  problem:
    submit.tag === "refused"
      ? submit.why
      : submit.tag === "pressed"
        ? submit.said
        : "",
});
