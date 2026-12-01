// What the tests of the refresh's and the settings' parts drive the
// refresh with, beside Submit's fixtures in ./submit.ts: the transcripts a
// read may find, what the settings files and `gh` may say, and the random
// events and answers fast-check draws from them, presses and their answers
// among them, since Submit holds the answers a refresh takes out.

import fc from "fast-check";

import type { Effect, Event, Found } from "../../src/views/pane-events.ts";
import type { DecideItem, Loaded, StatusRead, Turn } from "../../types/index.d.ts";
import {
  ENGINE,
  ITEMS,
  answerTo,
  eventArb,
  replyArb,
  walkWith,
} from "./submit.ts";
import type { CommandOf, Reply } from "./submit.ts";
import { COUNTS, loadedArb } from "./settings.ts";
import { turnOf } from "./turns.ts";

export { COUNTS };

/** The pull request the raising turn's Review item names. */
export const PULL = "nhooey/kanban#21";

const REVIEW_REPLY = [
  "Work.",
  "",
  "🔍 **Review:**  ",
  "1. **[#21 Close the pane](https://github.com/nhooey/kanban/pull/21)**",
  "",
].join("\n");

const RAISING = turnOf("9efb08a1", "go", { replies: [REVIEW_REPLY], decide: ITEMS });

/**
 * The transcripts a read may find: both items open; the first answered in
 * a later turn; both reassessed, the Review item with them. Each later
 * one's turns follow the earlier's, as a session's do.
 */
export const TRANSCRIPTS = {
  open: [RAISING],
  answered: [
    RAISING,
    turnOf("b2c3d4e5", "9efb08a1.Decide.1.B", { replies: ["On it."] }),
  ],
  reassessed: [RAISING, turnOf("c3d4e5f6", "reassess", { replies: ["Prose."] })],
} as const satisfies Record<string, readonly Turn[]>;

export const GONE = "the transcript is gone";

/** What a read may find: one of the transcripts, or a transcript that can't be read. */
const foundArb: fc.Arbitrary<Found> = fc.oneof(
  { arbitrary: fc.constantFrom(...Object.values(TRANSCRIPTS)).map((turns): Found => ({ turns })), weight: 4 },
  { arbitrary: fc.constant<Found>({ problem: GONE }), weight: 1 },
);

/** What `gh` may say of the pull request, once an answer: merged, closed or open, or that it couldn't read its state; or nothing. */
const readsArb: fc.Arbitrary<readonly StatusRead[]> = fc.subarray<StatusRead>(
  [
    { target: `github:${PULL}`, by: "external:github", status: "merged", word: "MERGED" },
    { target: `github:${PULL}`, by: "external:github", status: "closed", word: "CLOSED" },
    { target: `github:${PULL}`, by: "external:github", status: "open", word: "OPEN" },
    { target: `github:${PULL}`, by: "external:github", unreadable: "gh gave no state for it" },
  ],
  { maxLength: 1 },
);

/** An item no transcript raises, which a `kanban_options` call may draw. */
export const DRAWN: DecideItem = {
  ...ITEMS[0]!,
  turn: "d4e5f6a7",
  ref: "d4e5f6a7.Decide.1",
  summary: "Which branch to cut",
};

/** What the engine answers any call with: a prompt call as Submit's fixtures say, a settings read with the files' merge, a transcript read with what it found, `gh` with the statuses it read. */
export type PaneReply = Reply &
  Readonly<{ loaded: Loaded; found: Found; reads: readonly StatusRead[] }>;

export const paneReplyArb: fc.Arbitrary<PaneReply> = fc
  .tuple(replyArb, loadedArb, foundArb, readsArb)
  .map(([reply, loaded, found, reads]) => ({ ...reply, loaded, found, reads }));

/** The event the hooks dispatch when the call `effect` asked for answers with `reply`; none for an effect that asks nothing. */
export const paneAnswerTo = (effect: Effect, reply: PaneReply): Event | undefined =>
  effect.kind === "read-settings"
    ? { type: "settings-read", read: effect.read, loaded: reply.loaded }
    : effect.kind === "read-transcript"
    ? { type: "transcript-read", refresh: effect.refresh, found: reply.found }
    : effect.kind === "ask-statuses"
      ? {
          type: "statuses-found",
          reads: reply.reads.filter((read) => effect.refs.some((ref) => read.target === `github:${ref}`)),
          over: effect.asked.turns.map((turn) => turn.id),
          asked: effect.asked,
        }
      : answerTo(effect, reply);

/** The effects that ask something and answer with an event: the prompt calls, settings and transcript reads, and `gh`. */
export const PANE_ASKS: readonly Effect["kind"][] = [
  ...ENGINE,
  "read-settings",
  "read-transcript",
  "ask-statuses",
];

/**
 * Any event the pane takes: Submit's, and the refresh's, a turn's end's
 * refresh, which releases what Submit held, among them; settings reads no
 * refresh waits on; stray settings and transcript reads, dropped reads and
 * `gh` answers, for any read or refresh, too.
 */
export const paneEventArb: fc.Arbitrary<Event> = fc.oneof(
  { arbitrary: eventArb, weight: 6 },
  {
    arbitrary: fc.boolean().map((releases): Event => ({ type: "refresh-asked", releases })),
    weight: 7,
  },
  fc
    .subarray([...ITEMS, DRAWN], { minLength: 1 })
    .map((items): Event => ({ type: "items-drawn", items })),
  fc.constantFrom<Event>({ type: "announced" }, { type: "seen" }),
  fc
    .constantFrom("s", "s2")
    .map((session): Event => ({ type: "session-joined", session })),
  fc.constant<Event>({ type: "settings-asked" }),
  fc
    .record({ read: fc.integer({ min: 0, max: 5 }), loaded: loadedArb })
    .map((r): Event => ({ type: "settings-read", ...r })),
  fc
    .integer({ min: 1, max: 5 })
    .map((read): Event => ({ type: "settings-dropped", read })),
  fc
    .record({ refresh: fc.integer({ min: 1, max: 4 }), found: foundArb })
    .map((r): Event => ({ type: "transcript-read", ...r })),
  fc
    .integer({ min: 1, max: 4 })
    .map((refresh): Event => ({ type: "read-dropped", refresh })),
  fc
    .record({ reads: readsArb, refresh: fc.integer({ min: 0, max: 4 }) })
    .map(
      ({ reads, refresh }): Event => ({
        type: "statuses-found",
        reads,
        over: TRANSCRIPTS.open.map((turn) => turn.id),
        ...(refresh === 0
          ? {}
          : { asked: { refresh, turns: TRANSCRIPTS.open, window: COUNTS.turns } }),
      }),
    ),
);

export type PaneCommand = CommandOf<PaneReply>;

// Answers outweigh events, so refreshes' reads answer out of order and
// presses reach their later stages.
export const paneCommandArb: fc.Arbitrary<PaneCommand> = fc.oneof(
  {
    arbitrary: paneEventArb.map((event): PaneCommand => ({ do: "event", event })),
    weight: 1,
  },
  {
    arbitrary: fc
      .record({ pick: fc.nat({ max: 5 }), reply: paneReplyArb })
      .map((r): PaneCommand => ({ do: "answer", ...r })),
    weight: 1,
  },
);

/** A random run: long enough for several refreshes to read at once, each its settings then its transcript, and to outlast a session's start. */
export const paneCommandsArb: fc.Arbitrary<readonly PaneCommand[]> = fc.array(
  paneCommandArb,
  { minLength: 20, maxLength: 100 },
);

/** The events `commands` make, each stepped from `from`, with the state before it: an answer command answers any call still waiting. */
export const walkPane = walkWith(paneAnswerTo, PANE_ASKS);
