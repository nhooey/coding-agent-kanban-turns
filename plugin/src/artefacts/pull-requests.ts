// Pull requests and CI runs, which live outside the session: the reference
// an item names a pull request by, and the status readers of the link
// target types `gh` reports, by their sources: a pull request's, from the
// one `gh api graphql` call that asks the state of every one, and a CI
// run's, from `gh run view`. Each reader takes the model, the targets,
// what `gh` answered, and the time, to the statuses read, as the harness's
// readers in harness/statuses.ts do, each by the word `gh` gave, which the
// model's `reads` map to a status; a status that can't be read says why,
// with `gh`'s exit code and the first line of what it wrote to its error
// stream, any token in it hidden. No `$`, no I/O: the hooks run the call
// and hand its output here.

import { isObject, parsedJson } from "../json/fields.ts";
import {
  SOURCE,
  observerOf,
  partsOf,
  sourceTarget,
  sourcedBy,
  statusOfWord,
  targetType,
  typeOf,
} from "../protocol/targets.ts";
import type { ItemShape, StatusRead } from "../../types/index.d.ts";

/** The source `gh`'s reads come from, the observer's id after its class. */
const GH = "github";

// A pull request an item names with its repository: a GitHub URL, or
// `owner/repo#N`. A bare `#N` names no repository, so it is never looked up.
// The host every pull request read here is on, as the URLs below match it;
// `gh` asks it whatever host its own settings default to.
const GITHUB_HOST = "github.com";
const PULL_URL =
  /https?:\/\/github\.com\/([\p{L}\p{N}_.-]+)\/([\p{L}\p{N}_.-]+)\/pull\/(\d+)/gu;
const PULL_REF =
  /(?<![\p{L}\p{N}_./-])([\p{L}\p{N}_.-]+)\/([\p{L}\p{N}_.-]+)#(\d+)(?![\p{L}\p{N}_])/gu;

/** A repository's owner or name as `gh` may be asked about it, so nothing else reaches its query: never `.` or `..`, which name no repository. */
const NAME = /^[\p{L}\p{N}_.-]+$/u;
const DOTS: readonly string[] = [".", ".."];

/** A number as `gh` may be asked about it: digits with no leading zero, no greater than GraphQL's `Int` holds, so one number can't fail the query for the rest. */
const NUMBER = /^(?:0|[1-9]\d*)$/;
const GRAPHQL_INT_MAX = 2 ** 31 - 1;

/** A token `gh` may write to its error stream, which no read's reason shows: a GitHub token of any kind. */
const TOKEN = /\b(?:gh[pousr]_[A-Za-z0-9]+|github_pat_[A-Za-z0-9_]+)\b/g;
const HIDDEN = "[token hidden]";

/** What `gh` answered: its output, with its exit code and what it wrote to its error stream where they're known; or why it couldn't be asked. */
export type GhAnswer = Readonly<{ stdout: string; exit?: number; stderr?: string } | { failed: string }>;

/** The word `gh` gives a merged pull request's state by, the one state the list path settles a Review item on. */
const MERGED_WORD = "MERGED";

/** What the reads of the GraphQL call cite. */
const GRAPHQL = "gh api graphql";

/** What the reads of a run's call cite. */
const RUN_VIEW = "gh run view";

/** Whether a repository's owner or name may be asked of `gh`. */
const isName = (text: string): boolean => NAME.test(text) && !DOTS.includes(text);

/** Whether a number may be asked of `gh`. */
const isNumber = (text: string): boolean => NUMBER.test(text) && Number(text) <= GRAPHQL_INT_MAX;

/** Each pull request the text names with its repository, as `owner/repo#N`, lowercased, once each, sorted. */
export const pullRequestsOf = (text: string): readonly string[] =>
  [
    ...new Set(
      [...text.matchAll(PULL_URL), ...text.matchAll(PULL_REF)].map((m) =>
        `${m[1]}/${m[2]}#${m[3]}`.toLowerCase(),
      ),
    ),
  ].sort();

/** The parts of a pull request's reference, `owner/repo#N`; none where it isn't one. */
const refParts = (ref: string): Readonly<Record<string, string>> | undefined => {
  const [repo = "", number = "", ...more] = ref.split("#");
  const [owner = "", name = "", ...deeper] = repo.split("/");

  return more.length > 0 || deeper.length > 0 || !isName(owner) || !isName(name) || !isNumber(number)
    ? undefined
    : { owner, repo: name, number };
};

/** The link target a pull request's reference names, of the type its source reports; none where the reference names none. */
export const pullTargetOf = (model: ItemShape, ref: string): string | undefined => {
  const parts = refParts(ref);

  return parts === undefined ? undefined : sourceTarget(model, SOURCE.pullRequest, parts);
};

/** A target's parts, where its type is the source's and each part may be asked of `gh`: a repository's owner and name, and the part `number` names, a number. */
const askable = (
  model: ItemShape,
  target: string,
  source: string,
  number: string,
): Readonly<Record<string, string>> | undefined => {
  const type = targetType(model, target);
  const parts = type === undefined || type.source !== source ? undefined : partsOf(type.form, target);

  return parts !== undefined && isName(parts["owner"] ?? "") && isName(parts["repo"] ?? "") && isNumber(parts[number] ?? "")
    ? parts
    : undefined;
};

/** The reference a pull request's target names, `owner/repo#N`; none for another target. */
export const pullRefOf = (model: ItemShape, target: string): string | undefined => {
  const parts = askable(model, target, SOURCE.pullRequest, "number");

  return parts === undefined ? undefined : `${parts["owner"]}/${parts["repo"]}#${parts["number"]}`;
};

/**
 * The one `gh api graphql` call that asks the state of each pull request
 * among `targets`: its argument vector, none where there's none to ask,
 * and the targets in the order its `pr<n>` aliases name them, those `gh`
 * can be asked about alone, once each.
 */
export const pullStatusQuery = (
  model: ItemShape,
  targets: readonly string[],
): Readonly<{ ordered: readonly string[]; argv: readonly string[] }> => {
  const ordered = sourcedBy(model, SOURCE.pullRequest, targets).filter((target) => pullRefOf(model, target) !== undefined);
  const query = ordered
    .map((target, n) => {
      const parts = askable(model, target, SOURCE.pullRequest, "number") ?? {};

      return `pr${n}: repository(owner: "${parts["owner"]}", name: "${parts["repo"]}") { pullRequest(number: ${parts["number"]}) { state } }`;
    })
    .join(" ");

  return {
    ordered,
    argv:
      ordered.length === 0
        ? []
        : ["gh", "api", "graphql", "-f", `query=query { ${query} }`, "--hostname", GITHUB_HOST],
  };
};

/** A GraphQL response's `data`, its answers by alias; none where the response is no JSON object or holds no `data`. */
const dataOf = (response: string): Readonly<Record<string, unknown>> => {
  const body = parsedJson(response);

  return isObject(body) && isObject(body.data) ? body.data : {};
};

/** The state a GraphQL answer gives one alias's pull request; none where it gives none as text. */
const stateOf = (data: Readonly<Record<string, unknown>>, key: string): string | undefined => {
  const value = data[key];
  const pull = isObject(value) ? value.pullRequest : undefined;
  const state = isObject(pull) ? pull.state : undefined;

  return typeof state === "string" ? state : undefined;
};

/** The first line of what `gh` wrote to its error stream that says anything, trimmed, any token in it hidden; none where it wrote nothing. */
const firstErrorLine = (stderr: string | undefined): string | undefined => {
  const line = (stderr ?? "")
    .split("\n")
    .map((each) => each.trim())
    .find((each) => each !== "");

  return line === undefined ? undefined : line.replace(TOKEN, HIDDEN);
};

/** Why `gh`'s answer gives no state for a target: that it gave none, with its exit code where it isn't 0. */
const noStateWhy = (answer: Readonly<{ exit?: number }>): string =>
  answer.exit === undefined || answer.exit === 0 ? "gh gave no state for it" : `gh exited with ${answer.exit} and gave no state for it`;

/** Why `gh`'s answer about one run gives no state for it: as `noStateWhy` says, with its error's first line, which a call about that run alone wrote. */
const noRunStateWhy = (answer: Readonly<{ exit?: number; stderr?: string }>): string => {
  const line = firstErrorLine(answer.stderr);

  return line === undefined ? noStateWhy(answer) : `${noStateWhy(answer)}: ${line}`;
};

/**
 * What the pane says once of `gh`'s answer to the one call about every
 * pull request, beside the targets it gave no state for: its exit code
 * and the first line of its error output, any token in it hidden, where it
 * exited other than 0 and wrote one; none otherwise. An error may name one
 * pull request, or none, so it's said of the call, never of each.
 */
export const ghSaid = (answer: GhAnswer): string | undefined => {
  const exit = "stdout" in answer ? answer.exit : undefined;
  const line = exit === undefined || exit === 0 || !("stdout" in answer) ? undefined : firstErrorLine(answer.stderr);

  return line === undefined ? undefined : `gh exited with ${String(exit)}: ${line}.`;
};

/** Why `gh` couldn't be asked, any token in it hidden. */
const failedWhy = (failed: string): string => `gh couldn't be asked: ${failed.replace(TOKEN, HIDDEN)}`;

/** A target's status by the word its source gave it, read at `at` and citing `cites`; or why the word reads as none. */
const readWord = (model: ItemShape, target: string, word: string, at: string | undefined, cites: string): StatusRead => {
  const type = targetType(model, target);
  const status = type === undefined ? undefined : statusOfWord(type, word);
  const by = observerOf(model, GH);

  return status === undefined
    ? { target, by, unreadable: `gh gave its state as ${word}, which no status of ${typeOf(model, target) ?? ""} reads` }
    : { target, by, status, word, ...(at === undefined ? {} : { at }), evidence: cites };
};

/**
 * The github target's status reader: the status of each pull request among
 * `targets`, by the state `gh`'s answer to `pullStatusQuery`'s call gives
 * it, read at `at`; or why it can't be read: it names no pull request `gh`
 * can be asked about, `gh` couldn't be asked, its answer gives no state
 * for it, or a state no status of its type reads. A GraphQL error, such
 * as one pull request that doesn't exist, exits non-zero but still answers
 * for the others, so the output is read whatever the exit code. Never
 * throws, whatever `gh` answers.
 */
export const pullStatusesOf = (
  model: ItemShape,
  targets: readonly string[],
  answer: GhAnswer,
  at?: string,
): readonly StatusRead[] => {
  const { ordered } = pullStatusQuery(model, targets);
  const data = "stdout" in answer ? dataOf(answer.stdout) : {};
  const alias = new Map(ordered.map((target, n) => [target, `pr${n}`] as const));
  const by = observerOf(model, GH);

  return sourcedBy(model, SOURCE.pullRequest, targets).map((target): StatusRead => {
    const key = alias.get(target);
    const state = key === undefined ? undefined : stateOf(data, key);

    return key === undefined
      ? { target, by, unreadable: "it names no pull request gh can be asked about" }
      : "failed" in answer
        ? { target, by, unreadable: failedWhy(answer.failed) }
        : state === undefined
          ? { target, by, unreadable: noStateWhy(answer) }
          : readWord(model, target, state, at, GRAPHQL);
  });
};

/**
 * The pull requests, as references, that the reads found merged, by the
 * word `gh` gave: the one state the count line, the roll-up and
 * `kanban_outstanding` settle a Review item on, and the one the pane keeps
 * across refreshes; sorted, once each.
 */
export const mergedRefs = (model: ItemShape, reads: readonly StatusRead[]): readonly string[] =>
  [
    ...new Set(
      reads.flatMap((read) => {
        const ref = pullRefOf(model, read.target);

        return "word" in read && read.word === MERGED_WORD && ref !== undefined ? [ref] : [];
      }),
    ),
  ].toSorted();

/** The `gh run view` call that asks the state of the CI run a target names; none for a target that names none `gh` can be asked about. */
export const ciStatusQuery = (model: ItemShape, target: string): readonly string[] | undefined => {
  const parts = askable(model, target, SOURCE.ciRun, "run");

  return parts === undefined
    ? undefined
    : ["gh", "run", "view", parts["run"] ?? "", "--repo", `${parts["owner"]}/${parts["repo"]}`, "--json", "status,conclusion"];
};

/** The word a run's answer gives its state by: its conclusion once it's completed, its status before; none where it gives neither as text. */
const runWord = (stdout: string): string | undefined => {
  const body = parsedJson(stdout);
  const status = isObject(body) ? body.status : undefined;
  const conclusion = isObject(body) ? body.conclusion : undefined;

  return status === "completed" && typeof conclusion === "string" && conclusion !== ""
    ? conclusion
    : typeof status === "string" && status !== ""
      ? status
      : undefined;
};

/**
 * The ci target's status reader: the status of each CI run among
 * `targets`, by `gh`'s answer to its `ciStatusQuery` call, by target, read
 * at `at`; or why it can't be read, as the github target's reader says.
 */
export const ciStatusesOf = (
  model: ItemShape,
  targets: readonly string[],
  answers: Readonly<Record<string, GhAnswer>>,
  at?: string,
): readonly StatusRead[] => {
  const by = observerOf(model, GH);

  return sourcedBy(model, SOURCE.ciRun, targets).map((target): StatusRead => {
    const answer = Object.hasOwn(answers, target) ? answers[target] : undefined;
    const word = answer === undefined || !("stdout" in answer) ? undefined : runWord(answer.stdout);

    return ciStatusQuery(model, target) === undefined
      ? { target, by, unreadable: "it names no run gh can be asked about" }
      : answer === undefined
        ? { target, by, unreadable: "gh wasn't asked about it" }
        : "failed" in answer
          ? { target, by, unreadable: failedWhy(answer.failed) }
          : word === undefined
            ? { target, by, unreadable: noRunStateWhy(answer) }
            : readWord(model, target, word, at, RUN_VIEW);
  });
};
