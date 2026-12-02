// The Claude Code adapter: the session's JSONL transcript read into neutral
// turns, and where that transcript lies. Every reading of a Claude Code
// record that settles items is here: whose a prompt is, the names a report
// goes by, the Decide items a tool call raised; and, in observations.ts,
// the observations its records give, which join each turn's events in
// the order their records lie, a repeated prompt record's own
// observations read once. The core reads only the turns. instructed.ts
// reads the same records for one other question, whether the agent's
// instructions reached the conversation. No `$`, no I/O: hooks/effects.ts
// reads the file and hands its text here.
//
// A turn opens on a `user` record, not a sidechain, not a compaction's
// summary and not a shell command's output, that one of these wrote:
//
// - the user: `turnOrigin` `human`;
// - a peer, an agent's or another session's message: `turnOrigin` `peer`;
// - a task's notification: `turnOrigin` `task_notification`;
// - a schedule: `turnOrigin` `scheduled`, a meta message with no `origin`
//   whose message is the stored prompt, which a `/loop` or `ScheduleWakeup`
//   wakeup, a `CronCreate` task or a cloud scheduled task sends;
// - a plugin: a `pluginPrompt`, read as the text it sent, for a prompt sent
//   in the plugin's own name; else an `origin` of kind `plugin`, read as
//   the message, for one sent as the user, as this plugin's Submit and
//   Reassess send theirs. A plugin's meta message with no `turnOrigin`,
//   such as the terminal's width, opens none.
//
// Any other `turnOrigin` opens no turn: a headless run's prompt, `sdk`, or
// a system prompt no plugin names.
//
// A turn's id is the record's `promptId` cut to the spec's turn-id
// length. Its replies are the text blocks of the assistant records up to
// the next prompt, and its Decide items those of the `kanban_options`
// inputs among their tool uses. A message sent while it ran is a
// `queued_command` attachment: the user's, a peer's or a task's. Its
// events are the person's, read from its prompt and the messages they
// sent while it ran, each citing the prompt's whole `promptId`; the
// observations its records give; and the events each call of the item
// tool declares, read at the call's first result in the session's own
// records, where that result isn't an error, in the turn that result lies
// in, citing the call's id: each in the place its record lies, and a
// record's result blocks' events in the order the blocks lie. A record
// between a call and its result, as a notification that came while the
// call ran, places its events before the call's. A turn also names each
// item tool call whose first result it holds, an error's included, which
// the tool's answer reads to stop stepping what it kept of the call. A
// prompt record the file repeats, as a continuation does, folds its
// replies into the first.
//
// A turn has a final response where its last assistant record ended it
// with an answer, as the engine's turn end calls one: every record of a
// response carries the response's `stop_reason`, and an answer's is
// `end_turn`, `stop_sequence` or `max_tokens`. Any other turn is
// unanswered:
//
// - one still running, or interrupted while a tool ran: its last record
//   stopped to call a tool, `tool_use`;
// - one interrupted while it wrote: its last record, cut off mid-stream,
//   says no stop reason, and a `[Request interrupted by user]` record
//   follows, which opens no turn;
// - one an API error ended: its last record is the engine's own, its model
//   `<synthetic>`, whatever stop reason it gives;
// - one the model refused, `refusal`, which the engine's turn end tells
//   from an answer;
// - one with no assistant record yet.

import { itemsOf } from "../protocol/options-input.ts";
import { ITEM_TOOL_CALLED, PLUGIN, TOOL_CALLED } from "../protocol/instructions.ts";
import { ITEM_ACTOR, declaredBy, steppedOf } from "../protocol/item-tool.ts";
import { elements } from "./reports.ts";
import { answeredAt, blocksOf, callsIn, isStillWaiting, observationsOf, observedIn } from "./observations.ts";
import type { Calls } from "./observations.ts";
import { personEntriesOf } from "./turns.ts";
import { field, isObject, parsedJson } from "../json/fields.ts";
import type { Fields } from "../json/fields.ts";
import { SPEC } from "../protocol/spec.ts";
import type { DecideItem, EventOf, ItemShape, ItemWords, Message, Owner, Turn } from "../../types/index.d.ts";

/** One record of the transcript, a JSON object; only what the plugin reads is looked at. */
export type TranscriptRecord = Fields;

// Who wrote a prompt no plugin sent, by the record's `turnOrigin`.
const ORIGIN_OWNERS: ReadonlyMap<unknown, Owner> = new Map([
  ["human", "user"],
  ["peer", "peer"],
  ["task_notification", "notification"],
  ["scheduled", "scheduled"],
]);
// Who sent a queued message, by its origin's kind.
const QUEUED_OWNERS: ReadonlyMap<unknown, Owner> = new Map([
  ["human", "user"],
  ["peer", "peer"],
  ["task-notification", "notification"],
]);
// The origin's kind a plugin's prompt carries.
const PLUGIN_ORIGIN = "plugin";
// A turn id: the first characters of the prompt's `promptId`.
const ID_LENGTH = SPEC.reference["turn-id"].length;
// A shell command's output, which the engine records as a human prompt,
// though it opens no turn.
const COMMAND_OUTPUT = /^\s*<bash-(?:stdout|stderr)>/;
// A task notification reports a finished task by its status, unless its
// agent still waits on work of its own; a Monitor reports its end in its
// event.
const DONE_STATUSES: readonly string[] = [
  "completed",
  "failed",
  "killed",
  "stopped",
  "cancelled",
];
const MONITOR_ENDED = "[Monitor expired";
const QUOTED = /"([^"]+)"/g;

/**
 * The records of a transcript's text, in order: one JSON object a line. A
 * line that is no JSON object is skipped, such as the last one, cut short
 * while the engine still writes it.
 */
export const recordsOf = (text: string): readonly TranscriptRecord[] =>
  text.split("\n").flatMap((line) => {
    const value = line.trim() === "" ? undefined : parsedJson(line);

    return isObject(value) ? [value] : [];
  });

/** A message's text: the string it is, or its text blocks joined by newlines. */
const textOf = (content: unknown): string =>
  typeof content === "string"
    ? content
    : Array.isArray(content)
      ? content
          .filter((block) => field(block, "type") === "text")
          .map((block) => {
            const text = field(block, "text");

            return typeof text === "string" ? text : "";
          })
          .join("\n")
      : "";

const contentOf = (record: TranscriptRecord): unknown =>
  field(record.message, "content");

/** The text a plugin's prompt sent in its own name, or undefined where the record carries none. */
const pluginText = (record: TranscriptRecord): string | undefined => {
  const text = field(record.pluginPrompt, "text");

  return typeof text === "string" ? text : undefined;
};

/** A prompt's text: a plugin's as it sent it, not as the engine words it round. */
const promptOf = (record: TranscriptRecord): string =>
  pluginText(record) ?? textOf(contentOf(record));

/** This plugin or another, by the name a plugin's prompt carries. */
const pluginOwner = (name: unknown): Owner =>
  name === PLUGIN ? "this-plugin" : "other-plugin";

/** Whether a record is a plugin's prompt sent as the user: an `origin` of kind `plugin`, and no meta message. */
const isSentAsUser = (record: TranscriptRecord): boolean =>
  field(record.origin, "kind") === PLUGIN_ORIGIN &&
  (record.turnOrigin !== undefined || record.isMeta !== true);

/**
 * Who wrote a prompt record, read from whatever names it: its
 * `pluginPrompt`, its plugin `origin` or its `turnOrigin`; undefined where
 * none names a writer that opens a turn. A `pluginPrompt` whose text isn't
 * text names none.
 */
const writerOf = (record: TranscriptRecord): Owner | undefined =>
  record.pluginPrompt !== undefined
    ? pluginText(record) === undefined
      ? undefined
      : pluginOwner(field(record.pluginPrompt, "name"))
    : isSentAsUser(record)
      ? pluginOwner(field(record.origin, "name"))
      : ORIGIN_OWNERS.get(record.turnOrigin);

/** Who wrote the prompt a record opens a turn on; undefined where it opens none. */
export const promptOwnerOf = (record: TranscriptRecord): Owner | undefined =>
  record.type === "user" &&
  record.isSidechain !== true &&
  record.isCompactSummary !== true &&
  !COMMAND_OUTPUT.test(promptOf(record))
    ? writerOf(record)
    : undefined;

/** Whether a record opens a turn. */
export const isPrompt = (record: TranscriptRecord): boolean =>
  promptOwnerOf(record) !== undefined;

/**
 * The names a report goes by, where a text is one: the sending session's
 * name, the agent's id, or a finished task's id and the quoted names in its
 * summary. Undefined where the text is no report, such as a notification
 * for a task still running or a Monitor's event.
 */
export const reportNames = (text: string): readonly string[] | undefined => {
  const found = text.includes("<") ? elements(text) : [];
  const first = (tag: string) => found.find((element) => element.tag === tag);
  const summary = first("summary")?.text ?? "";
  const isFinished =
    (DONE_STATUSES.includes((first("status")?.text ?? "").toLowerCase()) &&
      !isStillWaiting(summary)) ||
    (first("event")?.text ?? "").startsWith(MONITOR_ENDED);
  const session = first("cross-session-message");
  const agent = first("agent-message");

  return session !== undefined
    ? [session.attrs["from-name"] ?? ""]
    : agent !== undefined
      ? [agent.attrs["from"] ?? ""]
      : first("task-notification") !== undefined && isFinished
        ? [
            first("task-id")?.text ?? "",
            ...[...summary.matchAll(QUOTED)].map((m) => m[1] ?? ""),
          ]
        : undefined;
};

/** A message: who wrote it, its text, and the names it goes by where it's a report. */
export const messageOf = (owner: Owner, text: string): Message => ({
  owner,
  text,
  reportNames: reportNames(text),
});

/** A message sent while a turn ran, or undefined where the record is none. */
export const queuedOf = (record: TranscriptRecord): Message | undefined => {
  const attachment = record.attachment;
  const text = field(attachment, "prompt");
  const owner = QUEUED_OWNERS.get(field(field(attachment, "origin"), "kind"));

  return record.type === "attachment" &&
    record.isSidechain !== true &&
    field(attachment, "type") === "queued_command" &&
    owner !== undefined &&
    typeof text === "string"
    ? messageOf(owner, text)
    : undefined;
};

const isReply = (record: TranscriptRecord): boolean =>
  record.type === "assistant" && record.isSidechain !== true;

// The stop reasons of a response that answers, ending its turn with a
// final response, and the model the engine names on a record it writes
// itself, such as an API error's. A response cut off at its token limit,
// `max_tokens`, answers where nothing follows it; where the engine goes
// on with it, it isn't over.
const CUT_STOP = "max_tokens";
const ANSWER_STOPS: readonly unknown[] = ["end_turn", "stop_sequence", CUT_STOP];
const SYNTHETIC_MODEL = "<synthetic>";

// A Stop hook's run, which comes only once a response has ended: the
// attachment the engine records for each Stop hook, by its event.
const STOP_EVENT = "Stop";

/** Whether a record of the main conversation is a Stop hook's run: the attachment the engine records for it. */
const isStopHook = (record: TranscriptRecord): boolean =>
  record.isSidechain !== true && record.type === "attachment" && field(record.attachment, "hookEvent") === STOP_EVENT;

/** Whether an assistant record's response answers, ending its turn with a final response. */
const answers = (record: TranscriptRecord): boolean =>
  ANSWER_STOPS.includes(field(record.message, "stop_reason")) &&
  field(record.message, "model") !== SYNTHETIC_MODEL;

/** The Decide items of the `kanban_options` inputs among an assistant record's tool uses. */
export const decideOf = (record: TranscriptRecord): readonly DecideItem[] => {
  const content = contentOf(record);

  return Array.isArray(content)
    ? content
        .filter(
          (block) =>
            field(block, "type") === "tool_use" &&
            field(block, "name") === TOOL_CALLED,
        )
        .flatMap((block) => itemsOf(field(block, "input")))
    : [];
};

/**
 * The events an item tool call declares, where the block is the call's
 * first result: the call's input read by `declaredBy`, by `actor`, in the
 * turn `turn` the result lies in, at the result's time and citing the
 * call's id, but entries of no event's shape. None for a result that's an
 * error, which a call that declared nothing gives; none for a result
 * written again, whose call was read at its first; and none for a
 * subagent's call, which the session's calls don't hold, and whose result
 * lies in its sidechain.
 */
const declaredAt = (record: TranscriptRecord, block: unknown, calls: Calls, turn: string, actor: string): readonly EventOf[] => {
  const id = field(block, "tool_use_id");
  const call = typeof id === "string" ? calls.calls.get(id) : undefined;

  return typeof id !== "string" ||
    calls.results.get(id) !== block ||
    field(block, "is_error") === true ||
    call?.name !== ITEM_TOOL_CALLED
    ? []
    : steppedOf(
        declaredBy(call.input, {
          by: actor,
          in: turn,
          ...(typeof record.timestamp === "string" && record.timestamp !== "" ? { at: record.timestamp } : {}),
          evidence: id,
        }),
      );
};

/** The ids of the item tool's calls whose first result a record of the session's own holds, an error's included, in the order the blocks lie. */
const answeredCallsIn = (record: TranscriptRecord, calls: Calls): readonly string[] =>
  record.isSidechain === true
    ? []
    : blocksOf(record).flatMap((block) => {
        const id = field(block, "tool_use_id");

        return typeof id === "string" && calls.results.get(id) === block && calls.calls.get(id)?.name === ITEM_TOOL_CALLED
          ? [id]
          : [];
      });

/**
 * The events a record after a prompt gives, in the turn `turn`, each in
 * its place: the observations it gives as a whole, then, block by block,
 * the question a result block records as answered, or the events an item
 * tool call whose first result the block is declares, by `actor`.
 */
const eventsIn = (model: ItemShape, record: TranscriptRecord, calls: Calls, turn: string, actor: string): readonly EventOf[] => [
  ...observedIn(model, record, calls, turn),
  ...(record.isSidechain === true
    ? []
    : blocksOf(record).flatMap((block) => [
        ...answeredAt(model, record, block, calls, turn),
        ...declaredAt(record, block, calls, turn, actor),
      ])),
];

/**
 * A turn as it's read from its prompt record and the records up to the
 * next, with the whole `promptId` a repeat is matched by, and whether its
 * last assistant record answers, undefined before any; and the events its
 * records after the prompt give, in the order they lie, each record's as
 * `eventsIn` orders them, then the person's entries of each message the
 * user sent.
 */
type Opened = Readonly<{
  promptId: string;
  turn: Turn;
  answered: boolean | undefined;
  promptObserved: readonly EventOf[];
  later: readonly (EventOf | ItemWords)[];
}>;

/** A record's time as a turn's field `key` holds it: its `timestamp`, where that is text; none where it's unknown. */
const timed = <K extends "promptedAt" | "answeredAt">(
  key: K,
  record: TranscriptRecord,
): Partial<Record<K, string>> =>
  typeof record.timestamp === "string" && record.timestamp !== ""
    ? ({ [key]: record.timestamp } as Record<K, string>)
    : {};

/** A turn without its answer's time, for one later to give it, or leave it unknown. */
const unanswered = ({ answeredAt: _answeredAt, ...turn }: Turn): Turn => turn;

/** A reply's text, where it says anything. */
const saidIn = (record: TranscriptRecord): readonly string[] => {
  const text = textOf(contentOf(record));

  return text.trim() === "" ? [] : [text];
};

/**
 * A turn read from its prompt record, `prompt`, which `owner` wrote, and
 * the records after it up to the next prompt, `rest`: their replies,
 * Decide items and messages, whether the last reply answers and when,
 * and the events they give, each record's in place: those `eventsIn`
 * reads, the item tool's by `actor`, and the person's entries of a
 * message the user sent.
 */
const opened = (
  model: ItemShape,
  prompt: TranscriptRecord,
  owner: Owner,
  rest: readonly TranscriptRecord[],
  calls: Calls,
  actor: string,
): Opened => {
  const promptId = typeof prompt.promptId === "string" ? prompt.promptId : "";
  const id = promptId.slice(0, ID_LENGTH);
  const replies = rest.filter(isReply);
  const last = replies.at(-1);
  const answeredCalls = rest.flatMap((record) => answeredCallsIn(record, calls));
  const base: Turn = {
    id,
    prompt: messageOf(owner, promptOf(prompt)),
    replies: replies.flatMap(saidIn),
    decide: replies.flatMap(decideOf),
    messages: rest.flatMap((record) => queuedOf(record) ?? []),
    ...timed("promptedAt", prompt),
    ...(last === undefined ? {} : timed("answeredAt", last)),
    ...(answeredCalls.length === 0 ? {} : { answeredCalls }),
  };

  return {
    promptId,
    answered: last === undefined ? undefined : answers(last),
    promptObserved: observationsOf(model, prompt, calls, id),
    later: rest.flatMap((record) => {
      const queued = queuedOf(record);

      return [...eventsIn(model, record, calls, id, actor), ...(queued === undefined ? [] : personEntriesOf(base, queued, promptId))];
    }),
    turn: base,
  };
};

/** The place of each record that opens a turn, with who wrote its prompt, in order. */
const promptsAt = (records: readonly TranscriptRecord[]): readonly Readonly<{ at: number; owner: Owner }>[] =>
  records.flatMap((record, at) => {
    const owner = promptOwnerOf(record);

    return owner === undefined ? [] : [{ at, owner }];
  });

/** The turns of the records, one a prompt record, as read, in order; a record before the first prompt lies in none. */
const openedOf = (
  model: ItemShape,
  records: readonly TranscriptRecord[],
  calls: Calls,
  actor: string,
): readonly Opened[] => {
  const prompts = promptsAt(records);

  return prompts.map(({ at, owner }, n) =>
    opened(model, records[at] ?? {}, owner, records.slice(at + 1, prompts[n + 1]?.at ?? records.length), calls, actor),
  );
};

/** The turns read, in runs of one prompt id, each run's in order, the runs by where their first lies. */
const repeatRuns = (turns: readonly Opened[]): readonly (readonly Opened[])[] => {
  const sorted = turns
    .map((opened, n) => ({ opened, n }))
    .toSorted((one, other) => (one.opened.promptId < other.opened.promptId ? -1 : one.opened.promptId > other.opened.promptId ? 1 : one.n - other.n));
  const starts = sorted.flatMap((each, k) => (k === 0 || sorted[k - 1]?.opened.promptId !== each.opened.promptId ? [k] : []));

  return starts
    .map((start, k) => sorted.slice(start, starts[k + 1]))
    .toSorted((one, other) => (one[0]?.n ?? 0) - (other[0]?.n ?? 0))
    .map((run) => run.map((each) => each.opened));
};

/**
 * One turn per prompt id: a prompt record the file repeats, as a
 * continuation does, folds its replies, Decide items, messages and events
 * into the first's, keeps the first's prompt time, and is answered, and
 * given its answer's time, as the last repeat with an assistant record
 * is, so a repeat with none yet, such as one after a compaction, leaves
 * it as it was. Its events are the person's entries of its prompt, the
 * first's prompt record's observations, then each repeat's later events,
 * in the order they lie.
 */
const merged = (repeats: readonly Opened[]): readonly Turn[] => {
  const first = repeats[0];
  const last = repeats.findLast((other) => other.answered !== undefined);
  const turn = first === undefined ? undefined : unanswered(first.turn);
  const answeredCalls = repeats.flatMap((other) => other.turn.answeredCalls ?? []);
  const events =
    first === undefined || turn === undefined
      ? []
      : [
          ...personEntriesOf(turn, turn.prompt, first.promptId),
          ...first.promptObserved,
          ...repeats.flatMap((other) => other.later),
        ];

  return turn === undefined
    ? []
    : [
        {
          ...turn,
          ...(last?.turn.answeredAt === undefined ? {} : { answeredAt: last.turn.answeredAt }),
          replies: repeats.flatMap((other) => other.turn.replies),
          decide: repeats.flatMap((other) => other.turn.decide),
          messages: repeats.flatMap((other) => other.turn.messages),
          ...(last?.answered === true ? {} : { unanswered: true }),
          ...(events.length === 0 ? {} : { events }),
          ...(answeredCalls.length === 0 ? {} : { answeredCalls }),
        },
      ];
};

/**
 * The turns of the transcript's records, oldest first, each with the
 * events its records give in the model's names, the spec's model unless
 * another is given: the observations observations.ts reads, and the item
 * tool's calls, by its actor, the spec's unless another is given. Each
 * record is read once, so the turns take time linear in the records.
 */
export const turnsOf = (
  records: readonly TranscriptRecord[],
  model: ItemShape = SPEC.item,
  actor: string = ITEM_ACTOR,
): readonly Turn[] => repeatRuns(openedOf(model, records, callsIn(records), actor)).flatMap(merged);

/** The turns of a transcript's text. */
export const turnsOfText = (text: string): readonly Turn[] =>
  turnsOf(recordsOf(text));

/**
 * One response of a turn, as the lint holds a Decide list against its
 * calls: the turn's id; whether it answered, ending in a final response,
 * and the texts of its records that answer; and the items of its
 * `kanban_options` calls, every one, whatever turn each names, as the
 * turn's Decide items hold them.
 */
export type ResponseCalls = Readonly<{
  turn: string;
  answered: boolean;
  texts: readonly string[];
  items: readonly DecideItem[];
}>;

/** An assistant record, with its place among the transcript's records. */
type Placed = Readonly<{ record: TranscriptRecord; at: number }>;

/** The id of the API message whose response a record is part of, where it names one. */
const messageIdOf = (record: TranscriptRecord): string | undefined => {
  const id = field(record.message, "id");

  return typeof id === "string" && id !== "" ? id : undefined;
};

/**
 * Whether two answering records, `one` and the next assistant record
 * `other`, are one answer, each record of an answer carrying its stop
 * reason: of one API message, where both name theirs, the engine writing a
 * record per content block; else with no record of the main conversation
 * between them, so a Stop hook's feedback or any other record between two
 * answers parts them, as a new message's id does.
 */
const isOneAnswer = (records: readonly TranscriptRecord[], one: Placed, other: Placed): boolean => {
  const ids = [messageIdOf(one.record), messageIdOf(other.record)];

  return ids[0] !== undefined && ids[1] !== undefined
    ? ids[0] === ids[1]
    : !records.slice(one.at + 1, other.at).some((record) => record.isSidechain !== true);
};

/**
 * Where each answered response among a turn's assistant records ends: past
 * each record that answers and isn't one answer with the next; but never
 * at a record cut off at its token limit that an assistant record follows
 * with no Stop hook's run between them, the engine going on with the same
 * response.
 */
const responseEnds = (records: readonly TranscriptRecord[], replies: readonly Placed[]): readonly number[] =>
  replies.flatMap((reply, n) => {
    const next = replies[n + 1];
    const goesOn =
      field(reply.record.message, "stop_reason") === CUT_STOP &&
      next !== undefined &&
      !records.slice(reply.at + 1, next.at).some(isStopHook);

    return answers(reply.record) &&
      !goesOn &&
      (next === undefined || !answers(next.record) || !isOneAnswer(records, reply, next))
      ? [n + 1]
      : [];
  });

/** A turn's responses, by its id, from its assistant records among `records`: each answered one up to the record past its answer, then the one after the last answer, running or not yet begun, answering nothing. */
const responsesOfTurn = (
  records: readonly TranscriptRecord[],
  turn: string,
  replies: readonly Placed[],
): readonly ResponseCalls[] => {
  const ends = responseEnds(records, replies);

  return [0, ...ends].map((from, k) => {
    const group = replies.slice(from, ends[k] ?? replies.length).map((reply) => reply.record);
    const answered = k < ends.length;

    return {
      turn,
      answered,
      texts: answered ? group.filter(answers).flatMap(saidIn) : [],
      items: group.flatMap(decideOf),
    };
  });
};

/**
 * Each turn's responses, the turns oldest first, each turn's in order,
 * ending on the one after its last answer: a final response is a response
 * that answers, and a second to the same prompt follows the first's. A
 * prompt record the file repeats folds its assistant records into the
 * first's, as `turnsOf` folds its replies.
 */
export const responsesOf = (records: readonly TranscriptRecord[]): readonly ResponseCalls[] => {
  const prompts = promptsAt(records);
  const chunks = prompts.map(({ at }, n) => {
    const prompt = records[at] ?? {};

    return {
      promptId: typeof prompt.promptId === "string" ? prompt.promptId : "",
      replies: records
        .slice(at + 1, prompts[n + 1]?.at ?? records.length)
        .map((record, k): Placed => ({ record, at: at + 1 + k }))
        .filter((reply) => isReply(reply.record)),
    };
  });

  return [...new Set(chunks.map((chunk) => chunk.promptId))].flatMap((promptId) =>
    responsesOfTurn(
      records,
      promptId.slice(0, ID_LENGTH),
      chunks.filter((chunk) => chunk.promptId === promptId).flatMap((chunk) => chunk.replies),
    ),
  );
};

/** Each turn's responses, read from a transcript's text. */
export const responsesOfText = (text: string): readonly ResponseCalls[] =>
  responsesOf(recordsOf(text));

/**
 * The project folder a session's transcript lies in: the working directory,
 * a worktree's main checkout in place of the worktree, with each `/` and `.`
 * a `-`.
 */
export const projectSlug = (cwd: string): string =>
  cwd
    .replace(/\/(?:\.worktrees|\.claude\/worktrees)\/.*$/, "")
    .replace(/[/.]/g, "-");

/**
 * The folder that holds a project folder for each project's sessions:
 * `projects` in Claude Code's own folder, which `CLAUDE_CONFIG_DIR`
 * names, `configDir` here, where it's set, and the home's `.claude`
 * otherwise.
 */
export const projectsFolder = (home: string, configDir?: string): string =>
  `${configDir === undefined || configDir === "" ? `${home}/.claude` : configDir}/projects`;

/** The file a session's transcript is, in a project folder. */
export const transcriptFile = (session: string): string => `${session}.jsonl`;

/** Where a session's transcript lies, when the engine doesn't say: under the home's `.claude/projects`. */
export const transcriptPathFor = (
  home: string,
  cwd: string,
  session: string,
): string => `${projectsFolder(home)}/${projectSlug(cwd)}/${transcriptFile(session)}`;

/**
 * Where a session's transcript lies, given the projects folder and the
 * project folders in it that hold it: the working directory's where it's
 * among them, else the one that holds it, else the working directory's,
 * for the read to find missing. A session id names one transcript, so run
 * from another directory, such as a skill's own, it's found in whichever
 * project holds it, as the kanban skill's reply_turns.py found it.
 */
export const sessionTranscriptPath = (
  projects: string,
  cwd: string,
  session: string,
  holding: readonly string[],
): string => {
  const own = projectSlug(cwd);
  const [only, ...others] = holding;
  const folder = only !== undefined && others.length === 0 && only !== own ? only : own;

  return `${projects}/${folder}/${transcriptFile(session)}`;
};
