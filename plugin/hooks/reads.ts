// The engine's reads the effects, the tools and the instructions run: the
// session's transcript, found and read whole, its turns, the
// `kanban_options` calls of its responses, and the pull requests'
// statuses, from one `gh` call.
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
import type { GhAnswer } from "../src/artefacts/pull-requests.ts";
import type { HeldCall } from "../src/harness/call-lint.ts";
import { responsesOfText, transcriptPathFor, turnsOfText } from "../src/harness/claude-code.ts";
import type { ResponseCalls } from "../src/harness/claude-code.ts";
import {
  NOT_DECODED,
  chunkOffsets,
  decodedText,
  withRange,
} from "../src/harness/turns.ts";
import { whereLogStood } from "../src/items/fold.ts";
import { SPEC } from "../src/protocol/spec.ts";
import type { StatusRead, Turn } from "../types/index.d.ts";

// The most bytes one `$.fs.read` returns: the transcript is read in ranges
// this long.
const READ_BYTES = 4 * 1024 * 1024;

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

/** The `kanban_options` items of the response `pick` chooses from the transcript's, `runningCall` or `answerCall`; undefined where it can't be read, the list then unchecked. */
export async function callNow($: EngineInterface, pick: (all: readonly ResponseCalls[]) => HeldCall | undefined) {
  return Promise.resolve()
    .then(async () => responsesOfText(await transcriptText($, await transcriptPath($))))
    .then(pick, () => undefined);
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
