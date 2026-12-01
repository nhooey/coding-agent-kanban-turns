// The plugin's state: its atoms, each read and written in this module
// alone, since `claude plugin validate` lists what a module reads and
// writes only from an atom a const of the same file made; the pane's state
// stepped by an event in one update; the reads that gather what the pane
// and a reply draw from; and the hooks that keep the draft as the prompt's
// box holds it.
//
// Function declarations, not arrows, for every function `$` is passed to:
// `claude plugin validate` follows `$` past an import only into a
// declaration.

import { atom, read, update } from "claude-code";
import type { EngineInterface, Hook } from "claude-code";

import { NO_LINT_NOTE } from "../src/harness/lint-note.ts";
import type { Event, Stepped } from "../src/views/pane-events.ts";
import { settingsOf } from "../src/views/pane-settings.ts";
import { INITIAL_PANE, step as paneStep } from "../src/views/pane-state.ts";
import { shownOf } from "../src/views/pane-submit.ts";
import { NO_CALLS, keptOf, storedOf } from "../src/views/item-tool.ts";
import type { Answered, Kept } from "../src/views/item-tool.ts";
import { NO_FOLDS, paneGroups, paneStops } from "../src/views/sections.ts";
import type { PaneGroups } from "../src/views/sections.ts";
import type { DeclaredCall, Folds, LintNote, PaneState, Raised, Settings } from "../types/index.d.ts";

// The toggles a click moved, by key: in `expanded`, those that start
// collapsed, the Done branch and the Done items opened to their full box;
// in `collapsed`, those that start expanded, the Open and Queued branches
// and every turn's header. Only a click on a toggle, or what scrolls to an
// item, changes them: an item moving between branches leaves them as they
// are. Change the tag when Folds' fields change.
const folds = atom(
  { plugin: "coding-agent-kanban-turns", key: "folds" } as const,
  NO_FOLDS,
  { shape: "folds-1" },
);
// The key of the element the pane's focus ring is on, as `ui.focus` last
// said; empty before it says, or once the pane closes. j and k count from it.
const focused = atom(
  { plugin: "coding-agent-kanban-turns", key: "focused" } as const,
  "",
);
// The checkbox item a pick in Open holds there, by ref, so further picks
// land where the first did: it moves to Queued once the ring leaves it.
// Empty for none, and once the pane closes, however it closes: the
// `ui.close` hook clears it, so a pane closed with the ring still on the
// item lets it go to Queued.
const held = atom(
  { plugin: "coding-agent-kanban-turns", key: "held" } as const,
  "",
);
const draft = atom(
  { plugin: "coding-agent-kanban-turns", key: "draft" } as const,
  "",
);
// The item whose 💬 Add a note under a reply opened the pane: its notes
// field takes the focus as the pane opens. Empty for any other opening,
// and again once the field has the focus or the pane closes.
const noting = atom(
  { plugin: "coding-agent-kanban-turns", key: "noting" } as const,
  "",
);
// The pane's state, one value that `step` moves and `dispatch` alone writes:
// Submit and the refresh, with the raised items, the answers Submit holds
// Done, the first reads of the pull requests known merged, of those read
// closed for the fold, and the latest of those read open, of each
// conversation, each with its turn and where the log stood, what of their
// statuses couldn't be read, and the count line, the settings, and the
// pane's view, whether its keys panel is open. Change the tag when
// PaneState's fields, or those of a type it holds, Settings' among them,
// change: it declines what an earlier version stored, which outlives a
// reload.
const pane = atom(
  { plugin: "coding-agent-kanban-turns", key: "pane" } as const,
  INITIAL_PANE,
  { shape: "pane-15" },
);

// What the reply lint found in the main loop's last final response, for the
// next prompt's context to hand the agent, and the conversation it was
// found in: a prompt in another, after a `/clear`, a compaction or a
// resume, carries none. Empty when it found nothing, or once a prompt
// carrying it has entered. Change the tag when LintNote's fields change.
const lintNote = atom(
  { plugin: "coding-agent-kanban-turns", key: "lintNote" } as const,
  NO_LINT_NOTE,
  { shape: "lint-note-1" },
);

// The conversation a hook last added the agent's instructions to, by
// `conversationKey`: the other route, raised before the transcript shows
// them, then adds none.
const instructed = atom(
  { plugin: "coding-agent-kanban-turns", key: "instructed" } as const,
  "",
);

// The conversation, by `conversationKey`, a compaction opened that the
// prompt hook last settled the board of the session's items for: it added
// the board to a prompt there, or found no item open; the next prompt in
// it adds none.
const boarded = atom(
  { plugin: "coding-agent-kanban-turns", key: "boarded" } as const,
  "",
);

// The running turn's item tool calls the tool answered, each with the
// events it stepped, for the next call to step onto the board while the
// transcript holds no result for it; a call of an ended turn drops out.
// Each is kept as a StoredCall, its events as JSON text. Change the tag
// when StoredCall's fields change, or the events its text holds change
// shape.
const declared = atom(
  { plugin: "coding-agent-kanban-turns", key: "declared" } as const,
  NO_CALLS,
  { shape: "declared-2" },
);

/** The running turn's item tool calls the tool answered. */
export async function readDeclared($: EngineInterface): Promise<readonly DeclaredCall[]> {
  return (await read($, declared)).map(keptOf);
}

/** The conversation a hook last added the board to. */
export function readBoarded($: EngineInterface): Promise<string> {
  return read($, boarded);
}

/** Writes the conversation a hook last added the board to as `change` makes it. */
export function updateBoarded($: EngineInterface, change: (now: string) => string): Promise<string> {
  return update($, boarded, change);
}

/**
 * An item tool call answered in a single update of the calls' atom, so
 * calls answered at once are stepped one onto another: the answer of the
 * step whose calls were written.
 */
export async function declareNow(
  $: EngineInterface,
  answerOf: (calls: readonly DeclaredCall[]) => Kept,
): Promise<Answered> {
  // `update` may run its function again on a missed write: the answer
  // given is that of the last it ran, taken once the write has landed.
  let attempted = undefined as Kept | undefined;
  await update($, declared, (stored) => {
    attempted = answerOf(stored.map(keptOf));

    return attempted.calls.map(storedOf);
  });

  if (attempted === undefined) {
    throw new Error("the item tool's calls were written without a step");
  }
  return attempted.answer;
}

/** The pane's state. */
export function readPane($: EngineInterface): Promise<PaneState> {
  return read($, pane);
}

/** The prompt draft, as the plugin last wrote it or the box last held it. */
export function readDraft($: EngineInterface): Promise<string> {
  return read($, draft);
}

/** Writes the draft as `change` makes it of what it holds. */
export function updateDraft($: EngineInterface, change: (now: string) => string): Promise<string> {
  return update($, draft, change);
}

/** The key of the element the pane's focus ring is on. */
export function readFocused($: EngineInterface): Promise<string> {
  return read($, focused);
}

/** Writes the key of the element the ring is on as `change` makes it. */
export function updateFocused($: EngineInterface, change: (now: string) => string): Promise<string> {
  return update($, focused, change);
}

/** Writes the item held in Open, by ref, as `change` makes it. */
export function updateHeld($: EngineInterface, change: (now: string) => string): Promise<string> {
  return update($, held, change);
}

/** Writes the toggles a click moved as `change` makes them. */
export function updateFolds($: EngineInterface, change: (now: Folds) => Folds): Promise<Folds> {
  return update($, folds, change);
}

/** The item whose notes field takes the focus as the pane opens, by ref. */
export function readNoting($: EngineInterface): Promise<string> {
  return read($, noting);
}

/** Writes the item whose notes field takes the focus as `change` makes it. */
export function updateNoting($: EngineInterface, change: (now: string) => string): Promise<string> {
  return update($, noting, change);
}

/** What the reply lint found in the last final response, and where. */
export function readLintNote($: EngineInterface): Promise<LintNote> {
  return read($, lintNote);
}

/** Writes what the reply lint found as `change` makes it. */
export function updateLintNote($: EngineInterface, change: (now: LintNote) => LintNote): Promise<LintNote> {
  return update($, lintNote, change);
}

/** The conversation a hook last added the agent's instructions to. */
export function readInstructed($: EngineInterface): Promise<string> {
  return read($, instructed);
}

/** Writes the conversation the instructions were last added to as `change` makes it. */
export function updateInstructed($: EngineInterface, change: (now: string) => string): Promise<string> {
  return update($, instructed, change);
}

/** The settings in effect, or none before a read has answered or while the defaults file can't be used. */
export async function settingsNow($: EngineInterface): Promise<Settings | null> {
  return settingsOf((await read($, pane)).settings);
}

/** The raised items as the pane and a reply draw them: the answers Submit sent Done until the turn's end reads them. */
export async function shownNow($: EngineInterface): Promise<Raised> {
  return shownOf(await read($, pane));
}

/**
 * The pane's state, read once, with the draft, the element the ring is on,
 * the groups, Open, Queued and Done, each newest turn first, the toggles a
 * click moved, and the stops j and k move between.
 */
export async function paneNow(
  $: EngineInterface,
): Promise<
  Readonly<{
    state: PaneState;
    shown: Raised;
    text: string;
    ring: string;
    groups: PaneGroups;
    folded: Folds;
    stops: ReturnType<typeof paneStops>;
  }>
> {
  const state = await read($, pane);
  const shown = shownOf(state);
  const text = await read($, draft);
  const ring = await read($, focused);
  const groups = paneGroups(
    shown.items,
    text,
    shown.turns,
    await read($, held),
  );
  const folded = await read($, folds);

  return {
    state,
    shown,
    text,
    ring,
    groups,
    folded,
    stops: paneStops(groups, folded),
  };
}

/** `event` stepped in a single update of the pane's atom: the state written, and the effects of the step that wrote it. */
export async function stepNow($: EngineInterface, event: Event): Promise<Stepped> {
  // `update` may run its function again on a missed write: the step whose
  // state it wrote is the last it ran, taken once the write has landed.
  let attempted = undefined as Stepped | undefined;
  const written = await update($, pane, (state) => {
    attempted = paneStep(state, event);

    return attempted.state;
  });

  return { state: written, effects: attempted?.effects ?? [] };
}

/** `prompt.change`: the draft is the text the change leaves in the box. */
export const promptChanged: Hook<"prompt.change"> = async ($, e, next) => {
  const changed = await next(e);
  await update($, draft, () => e.text);

  return changed;
};

/**
 * `prompt.edit`: the person typing or pasting raises it, not
 * `prompt.change`; the draft is the box as the edit leaves it.
 */
export const promptEdited: Hook<"prompt.edit"> = async ($, e, next) => {
  const edited = await next(e);
  await update($, draft, () => edited.text);

  return edited;
};
