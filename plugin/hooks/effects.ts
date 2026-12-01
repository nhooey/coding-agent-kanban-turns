// The effects: `dispatch`, the one way the pane's state changes, and the
// interpreter that runs each effect `step` returns and dispatches its
// answer, which call each other, so they share this module; the engine's
// reads they run, of the transcript, the settings files and `gh`; and the
// pane's window, opened, closed, scrolled and its ring moved.
//
// Function declarations, not arrows, for every function `$` is passed to:
// `claude plugin validate` follows `$` past an import only into a
// declaration.

import type { EngineInterface } from "claude-code";

import {
  ghSaid,
  pullStatusQuery,
  pullStatusesOf,
  pullTargetOf,
} from "../src/artefacts/pull-requests.ts";
import { whereLogStood } from "../src/items/fold.ts";
import type { GhAnswer } from "../src/artefacts/pull-requests.ts";
import { transcriptPathFor, turnsOfText } from "../src/harness/claude-code.ts";
import { SPEC } from "../src/protocol/spec.ts";
import {
  NOT_DECODED,
  chunkOffsets,
  decodedText,
  withRange,
} from "../src/harness/turns.ts";
import type { Effect, Event, Found, Stepped } from "../src/views/pane-events.ts";
import { droppedOf } from "../src/views/pane-refresh.ts";
import { loadedOf } from "../src/views/pane-settings.ts";
import { INITIAL_PANE } from "../src/views/pane-state.ts";
import { failingPress } from "../src/views/pane-submit.ts";
import { PANE_NAME } from "../src/views/view.ts";
import type { Loaded, StatusRead, Turn } from "../types/index.d.ts";
import { loadSettings } from "./settings.ts";
import { readPane, stepNow, updateDraft, updateNoting } from "./state.ts";

// The pane that lists the items, and its title, the pane's name, since it
// holds every list's items; Escape, which hands the keyboard back to the
// prompt, also closes it, as the person's close does. The keys, marks and
// colours are settings, in defaults/config.yaml; its spacing is
// src/views/layout.ts's.
export const PANE = {
  id: "kanban-turns",
  title: PANE_NAME,
  closeOnEscape: true,
} as const;
// The most bytes one `$.fs.read` returns: the transcript is read in ranges
// this long.
const READ_BYTES = 4 * 1024 * 1024;

/** `call()`'s promise, a synchronous throw in it turned into a rejection. */
const attempt = <T,>(call: () => T | Promise<T>): Promise<T> =>
  Promise.resolve().then(call);

/** This session's transcript file: where the engine says it is, else, when it can't say, where Claude Code keeps it. */
export async function transcriptPath($: EngineInterface): Promise<string> {
  const given = await $.session.info().then(
    (info) => info.transcriptPath,
    () => undefined,
  );

  return typeof given === "string" && given !== ""
    ? given
    : transcriptPathFor(
        (await $.env.get("HOME")) ?? "",
        await $.session.cwd(),
        await $.session.id(),
      );
}

/** This session's turns, read from its whole transcript file. */
export async function turnsNow($: EngineInterface): Promise<readonly Turn[]> {
  return turnsOfText(await transcriptText($, await transcriptPath($)));
}

/**
 * The text of the transcript file at `path`, read whole in ranges the
 * engine's reads allow, one after another, each decoded as it comes.
 */
export async function transcriptText(
  $: EngineInterface,
  path: string,
): Promise<string> {
  const { size } = await $.fs.stat(path);
  const decoded = await chunkOffsets(size, READ_BYTES).reduce(
    async (before, offset) => {
      const sofar = await before;
      const range = await $.fs.read(path, {
        as: "bytes",
        offset,
        length: READ_BYTES,
      });

      return withRange(sofar, range.base64);
    },
    Promise.resolve(NOT_DECODED),
  );

  return decodedText(decoded);
}

/**
 * The status of each pull request among `refs`, read by the github
 * target's reader from one `gh` call, each read stamped with its turn and
 * where the log stood once `turns` were read, as `whereLogStood` gives;
 * none when there's nothing to ask; and what the
 * pane says once of the call, `gh`'s exit code and the first line of its
 * error output where it failed. Where `gh` is missing, fails to start or
 * outlasts `timeoutMs`, each says why it couldn't be read. A GraphQL
 * error exits non-zero yet still answers for the other pull requests, so
 * the output is read whatever the exit code.
 */
export async function pullStatusesNow(
  $: EngineInterface,
  refs: readonly string[],
  timeoutMs: number,
  turns: readonly Turn[],
): Promise<Readonly<{ reads: readonly StatusRead[]; said?: string }>> {
  const targets = refs.flatMap((ref) => pullTargetOf(SPEC.item, ref) ?? []);
  const { argv } = pullStatusQuery(SPEC.item, targets);
  const answer: GhAnswer =
    argv.length === 0
      ? { stdout: "" }
      : await $.process.run(argv, { timeoutMs }).then(
          (done) => ({ stdout: done.stdout, exit: done.exitCode, stderr: done.stderr }),
          (error: unknown) => ({ failed: String(error) }),
        );
  const stood = whereLogStood(turns);
  const said = ghSaid(answer);

  return {
    reads: pullStatusesOf(SPEC.item, targets, answer, new Date().toISOString()).map((read) =>
      "status" in read && stood !== undefined ? { ...read, ...stood } : read,
    ),
    ...(said === undefined ? {} : { said }),
  };
}

/** Reads the settings files again, for a tool or a command: the settings as the newest read to answer, this one or a later, found them. */
export async function reloadSettings($: EngineInterface): Promise<Loaded> {
  await dispatch($, { type: "settings-asked" });

  return loadedOf((await readPane($)).settings);
}

/** The settings files merged, as `loadSettings` reads them; a read that throws says why, as a defaults file that can't be used does. */
function settingsFound($: EngineInterface): Promise<Loaded> {
  return attempt(() => loadSettings($)).catch(
    (error: unknown): Loaded => ({
      settings: null,
      effective: [],
      problems: [String(error)],
    }),
  );
}

/** What a refresh's transcript read finds: the session's turns; or, for a read that fails or throws, why it couldn't read them. */
function transcriptFound($: EngineInterface): Promise<Found> {
  return attempt(() => turnsNow($)).then(
    (turns) => ({ turns }),
    (error: unknown) => ({ problem: String(error) }),
  );
}

/**
 * What a failure stepping `event` or running its effects does: the press
 * still under way or overtaken in `state` that it was for ends, saying why,
 * as the old `finally` freed Submit; a failure for no such press rejects,
 * as the old handlers' did.
 */
async function failedOn(
  $: EngineInterface,
  event: Event,
  done: Stepped,
  error: unknown,
): Promise<void> {
  const press = failingPress(done.state, event, done.effects);

  if (press === undefined) {
    throw error;
  }

  return dispatch($, { type: "press-failed", press, why: String(error) });
}

/** Runs `effects` in order, each prompt call's answer dispatched before the next, stopping at the first that fails. */
async function runEffects(
  $: EngineInterface,
  event: Event,
  done: Stepped,
  effects: readonly Effect[],
): Promise<void> {
  const [effect, ...rest] = effects;

  if (effect === undefined) {
    return;
  }
  const ran = await runEffect($, effect).then(
    (answer) => ({ answer }),
    (error: unknown) => ({ error }),
  );

  if ("error" in ran) {
    return failedOn($, event, done, ran.error);
  }
  if (ran.answer !== undefined) {
    await dispatch($, ran.answer);
  }

  return runEffects($, event, done, rest);
}

/**
 * The one way the pane's state changes: `event` stepped in a single update
 * of the pane's atom, then the effects it asked for run in order, each
 * prompt call's answer dispatched in turn. Resolves once they all have.
 * A step that fails, before anything is written, is judged by the state as
 * it stands; a transcript or settings read whose answer fails to step is
 * dropped, so no refresh waits on it.
 */
export async function dispatch($: EngineInterface, event: Event): Promise<void> {
  const done = await stepNow($, event).then(
    (stepped) => ({ stepped }),
    (error: unknown) => ({ error }),
  );

  if ("error" in done) {
    const dropped = droppedOf(event);

    if (dropped !== undefined) {
      await dispatch($, dropped).catch(() => undefined);
    }
    const state = await attempt(() => readPane($)).catch(() => INITIAL_PANE);

    return failedOn($, event, { state, effects: [] }, done.error);
  }

  return runEffects($, event, done.stepped, done.stepped.effects);
}

/**
 * Runs one effect `paneStep` asked for, and resolves to the event its
 * answer makes: under the press's number for a prompt call, and under the
 * refresh's for a transcript read, and the read's for the settings files.
 * A read that throws reads as an empty box, a put-back fill that throws as
 * not taken, and a submit that throws as refused, for why; emptying the
 * box that throws rejects, failing the press, as the box may have been
 * emptied. A transcript read that throws reads as one that couldn't read
 * the transcript, and a settings read that throws as files that can't be
 * used, saying why. `gh` is asked without
 * waiting for it, so the pane and the count line are drawn first; its
 * answer is dispatched once it comes, and one that fails changes nothing.
 */
async function runEffect(
  $: EngineInterface,
  effect: Effect,
): Promise<Event | undefined> {
  switch (effect.kind) {
    case "read-prompt":
      return {
        type: "prompt-read",
        press: effect.press,
        purpose: effect.purpose,
        text: await attempt(() => $.prompt.read()).then(
          (box) => box.text,
          () => "",
        ),
      };
    case "fill-prompt": {
      const filled = attempt(() =>
        $.prompt.fill({ text: effect.text, mode: effect.mode }),
      ).then((done) => done.isFilled);

      return {
        type: "prompt-filled",
        press: effect.press,
        purpose: effect.purpose,
        isFilled: await (effect.purpose === "put-back"
          ? filled.catch(() => false)
          : filled),
      };
    }
    case "submit-prompt": {
      const refusal = await attempt(() =>
        $.prompt.submit({ text: effect.text, asUser: true }),
      ).then(
        (done) => done.drop,
        (error: unknown) => String(error),
      );

      return {
        type: "prompt-submitted",
        press: effect.press,
        ...(refusal === undefined ? {} : { refusal }),
      };
    }
    case "close-pane":
      await attempt(() => closePane($));

      return undefined;
    case "set-draft":
      await attempt(() => updateDraft($, () => effect.text));

      return undefined;
    case "read-settings":
      return {
        type: "settings-read",
        read: effect.read,
        loaded: await settingsFound($),
      };
    case "read-transcript":
      return {
        type: "transcript-read",
        refresh: effect.refresh,
        found: await transcriptFound($),
      };
    case "ask-statuses":
      void attempt(() => pullStatusesNow($, effect.refs, effect.timeoutMs, effect.asked.turns))
        .then(({ reads, said }) =>
          dispatch($, {
            type: "statuses-found",
            reads,
            over: effect.asked.turns.map((turn) => turn.id),
            ...(said === undefined ? {} : { said }),
            asked: effect.asked,
          }),
        )
        .catch(() => undefined);

      return undefined;
    case "open-pane":
      await openPane($, false);

      return undefined;
    case "reveal":
      await reveal($, effect.to);

      return undefined;
    default:
      return effect satisfies never;
  }
}

/**
 * Opens the pane: with the keyboard in it when the person asked for it, else
 * beside the prompt, which keeps the keys. `notes` names the item whose notes
 * field takes the focus, when its 💬 Add a note opened the pane.
 */
export async function openPane($: EngineInterface, isAsked: boolean, notes = "") {
  await updateNoting($, () => notes);

  return $.ui.open({ ...PANE, ...(isAsked ? { focus: true as const } : {}) });
}

/** Scrolls the pane to `to`, an element by its key or its start or end, landing at `block`; a pane not drawn yet stays as it is. */
export async function reveal(
  $: EngineInterface,
  to: { key: string } | "start" | "end",
  block: "start" | "end" | "nearest" = "start",
): Promise<void> {
  await $.ui.scroll({ in: PANE.id, to, block }).catch(() => undefined);
}

/** Moves the pane's focus ring onto the element `key` names; resolves to whether it moved. */
export async function ringTo($: EngineInterface, key: string): Promise<boolean> {
  const moved = await $.ui
    .focus({ requestId: PANE.id, key })
    .catch((error: unknown) => ({ deny: String(error) }));

  return moved.deny === undefined;
}

/** Closes the pane; the `ui.close` hook, which every close raises, clears what the pane held. */
function closePane($: EngineInterface): Promise<void> {
  return $.ui.close({ id: PANE.id });
}

/**
 * Reads the settings, the open items and the count line again, once the
 * transcript read and its result have been stepped; a turn's end's read
 * also takes out the answers Submit held when it began. `gh` may answer
 * later.
 */
export function refresh($: EngineInterface, releases = false): Promise<void> {
  return dispatch($, { type: "refresh-asked", releases });
}
