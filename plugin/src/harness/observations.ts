// What the Claude Code adapter reads from the session's records as
// observations: each an `observe` by the harness's observer,
// `external:claude-code`, on a link target the model types, with the
// record as its evidence, in the turn the record lies in; and each
// question the harness asked and the user answered in its picker, a
// question item born closed. The model names the targets' types and
// statuses, and its `reads` map the harness's words to them; this module
// knows only the harness's words and which source each reports for.
//
// What a record says is decided by the engine's stamp on it, its origin,
// never by its text alone:
//
// - a task notification's origin, `task_notification` on a prompt or
//   `task-notification` on a message sent while a turn ran, is read as a
//   notification only: its text's first element must be the
//   `<task-notification>`, and its fields are read only from its own
//   children, never from what one of them holds, before its first
//   `<summary>`, `<result>` or `<event>`, which hold text a subagent or a
//   command wrote; of a record holding two, only the first is read. The
//   call its `<tool-use-id>` names must be a call in this transcript of a
//   tool that starts that kind of task: a background shell (`Bash`), an
//   agent (`Agent` or `Task`), a monitor (`Monitor`) or a workflow
//   (`Workflow`); one that names no call, as the harness's repeat for a
//   task does, is of the task an earlier notification named with its
//   call. Its word is its `<status>`, none where an agent's summary is
//   the harness's sentence that it still waits on work of its own, or,
//   with no status, its `<event>`'s own text: the harness's
//   `[Monitor expired` for its end, `event` for any other;
// - a peer's origin is read as a message only: its text's first element
//   must be an `<agent-message>`, of the agent its `from` names, or a
//   `<cross-session-message>`, of the session the stamp's `name` names,
//   never a name from the text; with no status; and of each branch a code
//   span of that element's own text names;
// - a `TaskUpdate` call, of the task-list entry its `taskId` names, by the
//   status it sets, as evidence alone; a `TaskCreate` call gives none, as
//   its entry's id is only in its result, so one entry is one target;
// - a `ScheduleWakeup` call whose result is no error, of a wakeup by the
//   call's id, by the tool's name; and the scheduled prompt with the
//   `wakeupSource` `schedule_wakeup` that fires it, by that word: the
//   earliest call not yet fired whose prompt is the fired text, else the
//   earliest not yet fired;
// - an `AskUserQuestion` call's result, unless an error, records the
//   question the call asked, with its options, answered with the result's
//   text; several asked in one call are recorded as one, with no options,
//   as how the result divides among them isn't known. A decline the
//   harness doesn't mark as an error would be recorded as an answer; no
//   fixture shows one.
//
// Any other origin, the user's above all, gives no report, whatever its
// text holds. A sidechain's records are a subagent's own and give none. A
// word no status of its target's type reads gives the report with no
// status. Nothing here throws on a record's text.

import { field } from "../json/fields.ts";
import {
  ID_PART,
  SOURCE,
  answeredQuestion,
  observation,
  observerOf,
  sourceTarget,
  statusOfWord,
  targetType,
} from "../protocol/targets.ts";
import { SPEC } from "../protocol/spec.ts";
import type { EventOf, ItemShape } from "../../types/index.d.ts";
import { branchSpans, elements, nestedElements } from "./reports.ts";
import type { Element, Nested } from "./reports.ts";

/** One record of the transcript, a JSON object. */
type TranscriptRecord = Readonly<Record<string, unknown>>;

/** The source the harness's observations come from, the observer's id after its class. */
export const HARNESS = "claude-code";

/** The tools whose calls start what a task notification reports on, by the source each reports for. */
const STARTED_BY: Readonly<Record<string, string>> = {
  Bash: SOURCE.shell,
  Agent: SOURCE.agent,
  Task: SOURCE.agent,
  Monitor: SOURCE.monitor,
  Workflow: SOURCE.workflow,
};

/** The calls the harness keeps that report on a target, and the question it asks the user. */
const TASK_UPDATE = "TaskUpdate";
const SCHEDULE_WAKEUP = "ScheduleWakeup";
const ASK_USER = "AskUserQuestion";

/** The scheduled prompt's source that a `ScheduleWakeup` call fires. */
const WAKEUP_SOURCE = "schedule_wakeup";

/**
 * How the harness's sentence opens and ends that says an agent still waits
 * on work of its own, `Agent "<name>" is waiting on its own background
 * work`, as the fixtures show it.
 */
const WAITING_OPENS = 'Agent "';
const WAITING_ENDS = '" is waiting on its own background work';

/**
 * Whether a notification's summary holds the harness's sentence that its
 * agent still waits on work of its own, so it hasn't ended. Where the
 * summary opens with the agent's name as the `description` its call gave,
 * `Agent "<description>"`, it waits only where the sentence's ending
 * follows that name, whatever comes after. Otherwise, where the call gave
 * no description, none is known, as the list path reads it, or the
 * harness named the agent otherwise, it waits where it opens as the
 * sentence does and holds the sentence's ending after that opening.
 */
export const isStillWaiting = (summary: string, description?: string): boolean => {
  const named = description === undefined ? undefined : `${WAITING_OPENS}${description}`;

  return named !== undefined && summary.startsWith(`${named}"`)
    ? summary.startsWith(`${named}${WAITING_ENDS}`)
    : summary.startsWith(WAITING_OPENS) && summary.includes(WAITING_ENDS, WAITING_OPENS.length);
};

/** What a monitor's event says of its end, and the word any other event of its is. */
const MONITOR_ENDED = "[Monitor expired";
const MONITOR_EVENT = "event";

/** The stamps a notification's and a peer's records carry: a prompt's `turnOrigin`, and a message's origin's kind. */
const NOTIFICATION_STAMPS: readonly unknown[] = ["task_notification", "task-notification"];
const PEER_STAMPS: readonly unknown[] = ["peer"];

/** The elements a report is read by, and those that end a notification's own fields: what a subagent or a command wrote. */
const NOTIFICATION = "task-notification";
const AGENT_MESSAGE = "agent-message";
const SESSION_MESSAGE = "cross-session-message";
const EVENT = "event";
const SUMMARY = "summary";
const FIELDS_END: readonly string[] = [SUMMARY, "result", EVENT, NOTIFICATION];

/** A call the agent made: its tool's name and its input. */
export type Call = Readonly<{ name: string; input: unknown }>;

/**
 * What the transcript as a whole tells a record's reading: each call by
 * its id; the ids of those whose result is an error; the
 * `ScheduleWakeup` call each scheduled prompt fires; for
 * each notification that names no call, as the harness's repeat for a task
 * does, the source of its task and the call that started it, by an
 * earlier notification of the same task that named that call; and each
 * call's first result block in the session's own records, so a result
 * written twice is read once.
 */
export type Calls = Readonly<{
  calls: ReadonlyMap<string, Call>;
  refused: ReadonlySet<string>;
  wakeups: ReadonlyMap<TranscriptRecord, string>;
  repeats: ReadonlyMap<TranscriptRecord, Repeat>;
  results: ReadonlyMap<string, unknown>;
}>;

/** The task a repeated notification is of: its source, and the call that started it. */
type Repeat = Readonly<{ source: string; call: string }>;

/** Whether a record is the session's own, not a subagent's sidechain. */
const isOwn = (record: TranscriptRecord): boolean => record.isSidechain !== true;

/** A record's content blocks, none where it holds no list of them. */
export const blocksOf = (record: TranscriptRecord): readonly unknown[] => {
  const content = field(record.message, "content");

  return Array.isArray(content) ? content : [];
};

/** A field of a value, where it's text. */
const textField = (value: unknown, name: string): string | undefined => {
  const found = field(value, name);

  return typeof found === "string" ? found : undefined;
};

/** The tool calls an assistant record of the session's own makes: each one's id, its tool's name and its input. */
const callsOf = (record: TranscriptRecord): readonly Readonly<{ id: string; call: Call }>[] =>
  record.type === "assistant" && isOwn(record)
    ? blocksOf(record).flatMap((block) => {
        const id = textField(block, "id");
        const name = textField(block, "name");

        return field(block, "type") === "tool_use" && id !== undefined && name !== undefined
          ? [{ id, call: { name, input: field(block, "input") } }]
          : [];
      })
    : [];

/**
 * Each call's first result, by the call's id: the first tool result
 * block for it in a user record of the session's own, in the records'
 * order; a subagent's sidechain holds none of the session's results.
 */
const resultsOf = (records: readonly TranscriptRecord[]): ReadonlyMap<string, unknown> =>
  new Map(
    records
      .flatMap((record) =>
        record.type === "user" && isOwn(record)
          ? blocksOf(record).flatMap((block) => {
              const id = textField(block, "tool_use_id");

              return field(block, "type") === "tool_result" && id !== undefined ? [[id, block] as const] : [];
            })
          : [],
      )
      .toReversed(),
  );

/** Whether a record is a scheduled prompt a `ScheduleWakeup` call fired. */
const isWakeup = (record: TranscriptRecord): boolean =>
  record.type === "user" && isOwn(record) && record.wakeupSource === WAKEUP_SOURCE;

/**
 * A list kept as levels, the oldest first, no level as long as the one
 * before it, as a binary counter's digits: adding merges each level no
 * longer than the new one into it, so adding costs time logarithmic in the
 * list, amortized, and `flat()` gives the list in order.
 */
type Levels<T> = readonly (readonly T[])[];

/** The levels with `added` at the list's end. */
const appended = <T>(levels: Levels<T>, added: readonly T[]): Levels<T> => {
  const last = levels.at(-1);

  return last !== undefined && last.length <= added.length ? appended(levels.slice(0, -1), [...last, ...added]) : [...levels, added];
};

/**
 * Values by key, kept as levels, the oldest first, no level as large as
 * the one before it, as a binary counter's digits: adding a value merges
 * each level no larger than the new one into it, so adding and looking up
 * cost time logarithmic in the keys, amortized.
 */
type Keyed<V> = readonly ReadonlyMap<string, V>[];

/** A key's value among the levels: the newest level's that holds it; none where none does. */
const keyedIn = <V>(levels: Keyed<V>, key: string): V | undefined => levels.findLast((level) => level.has(key))?.get(key);

/** The levels with `key` holding `value`. */
const withKeyed = <V>(levels: Keyed<V>, key: string, value: V): Keyed<V> => {
  const merged = (sofar: Keyed<V>, level: ReadonlyMap<string, V>): Keyed<V> => {
    const last = sofar.at(-1);

    return last !== undefined && last.size <= level.size ? merged(sofar.slice(0, -1), new Map([...last, ...level])) : [...sofar, level];
  };

  return merged(levels, new Map([[key, value]]));
};

/** The ids of the calls whose result is an error, which did nothing: each the session's own. */
const refusedOf = (records: readonly TranscriptRecord[]): ReadonlySet<string> =>
  new Set(
    records.flatMap((record) =>
      record.type === "user" && isOwn(record)
        ? blocksOf(record).flatMap((block) => {
            const id = textField(block, "tool_use_id");

            return field(block, "type") === "tool_result" && field(block, "is_error") === true && id !== undefined ? [id] : [];
          })
        : [],
    ),
  );

/**
 * A `ScheduleWakeup` call made, by its id, with the prompt it schedules
 * and when it's due, its record's time plus its delay, where the records
 * hold both; or a scheduled prompt that fired, with its text and its time,
 * where its record holds one.
 */
type WakeupStep =
  | Readonly<{ call: string; prompt?: string; due?: number }>
  | Readonly<{ fired: TranscriptRecord; text: string; when?: number }>;

/** A record's time, in milliseconds since the epoch; none where it holds none that parses. */
const timeOf = (record: TranscriptRecord): number | undefined => {
  const time = typeof record.timestamp === "string" ? Date.parse(record.timestamp) : Number.NaN;

  return Number.isFinite(time) ? time : undefined;
};

/** When a call made at `made` is due by its input's `delaySeconds`; none where either is unknown. */
const dueOf = (made: number | undefined, input: unknown): number | undefined => {
  const delay = field(input, "delaySeconds");

  return made === undefined || typeof delay !== "number" || !Number.isFinite(delay) ? undefined : made + delay * 1000;
};

/** The scheduled prompts that fire: each one but a record the file repeats with a prompt id an earlier one holds, as a continuation does. */
const firingsOf = (records: readonly TranscriptRecord[]): ReadonlySet<TranscriptRecord> => {
  const wakeups = records.filter(isWakeup);
  const first = new Map(
    wakeups.flatMap((record) => (typeof record.promptId === "string" ? [[record.promptId, record] as const] : [])).toReversed(),
  );

  return new Set(wakeups.filter((record) => typeof record.promptId !== "string" || first.get(record.promptId) === record));
};

/**
 * How far the wakeups' reading has come: the calls made so far, the first
 * of them no firing may have taken yet, the calls of each prompt made so
 * far that no firing has taken, in order, the calls taken, and each
 * firing's call.
 */
type WakeupRead = Readonly<{
  seen: number;
  head: number;
  pending: Keyed<readonly number[]>;
  taken: Keyed<true>;
  pairs: Levels<readonly [TranscriptRecord, string]>;
}>;

/** The first of `at` and the places after it, before `until`, that `taken` doesn't hold; `until` where every one is. */
const freeFrom = (at: number, until: number, isTaken: (at: number) => boolean): number =>
  at < until && isTaken(at) ? freeFrom(at + 1, until, isTaken) : at;

/**
 * The `ScheduleWakeup` call each scheduled prompt fires: among the calls
 * made before it, not yet fired, whose prompt is the fired text, the one
 * due nearest its time, where the records hold both, else the earliest;
 * with none, the earliest made before it not yet fired; none where none
 * is. A call whose result is an error schedules nothing, so it's none of
 * them, and a prompt the file repeats by its prompt id fires once. A
 * scheduled prompt names no call, as the fixtures show it, so its text,
 * the calls' times and their order alone pair them: a call that never
 * fires, its prompt another's, shifts no later firing that names its own,
 * and one replaced by a call of the same prompt shifts none where the
 * times tell them apart. In one pass, in time linear in the records but
 * for the logarithmic levels and, at each call or firing, the calls of
 * its prompt made before it that no firing has taken, which a taken call
 * leaves, so a call that's never taken costs each later call and firing
 * of its prompt one look, not every call of that prompt since.
 */
const wakeupsOf = (records: readonly TranscriptRecord[], refused: ReadonlySet<string>): ReadonlyMap<TranscriptRecord, string> => {
  const firings = firingsOf(records);
  const steps = records.flatMap((record): readonly WakeupStep[] => {
    const time = timeOf(record);

    return [
      ...callsOf(record)
        .filter(({ id, call }) => call.name === SCHEDULE_WAKEUP && !refused.has(id))
        .map(({ id, call }) => {
          const prompt = textField(call.input, "prompt");
          const due = dueOf(time, call.input);

          return { call: id, ...(prompt === undefined ? {} : { prompt }), ...(due === undefined ? {} : { due }) };
        }),
      ...(firings.has(record) ? [{ fired: record, text: textOf(record), ...(time === undefined ? {} : { when: time }) }] : []),
    ];
  });
  const scheduled = steps.flatMap((step) => ("call" in step ? [step] : []));
  const made = (sofar: WakeupRead, prompt: string | undefined): WakeupRead => ({
    ...sofar,
    seen: sofar.seen + 1,
    pending: prompt === undefined ? sofar.pending : withKeyed(sofar.pending, prompt, [...(keyedIn(sofar.pending, prompt) ?? []), sofar.seen]),
  });
  const fire = (sofar: WakeupRead, fired: TranscriptRecord, text: string, when: number | undefined): WakeupRead => {
    const isTaken = (at: number): boolean => keyedIn(sofar.taken, String(at)) !== undefined;
    const free = keyedIn(sofar.pending, text) ?? [];
    const timed = when === undefined ? [] : free.filter((at) => scheduled[at]?.due !== undefined);
    const distance = (at: number): number => Math.abs((scheduled[at]?.due ?? 0) - (when ?? 0));
    const nearest = timed.reduce<number | undefined>((best, at) => (best === undefined || distance(at) < distance(best) ? at : best), undefined);
    const head = freeFrom(sofar.head, sofar.seen, isTaken);
    const call = nearest ?? free[0] ?? (head < sofar.seen ? head : undefined);
    const id = call === undefined ? undefined : scheduled[call]?.call;
    const prompt = call === undefined ? undefined : scheduled[call]?.prompt;
    const left = prompt === undefined ? [] : (keyedIn(sofar.pending, prompt) ?? []).filter((at) => at !== call);

    return call === undefined || id === undefined
      ? { ...sofar, head }
      : {
          seen: sofar.seen,
          head: call === head ? head + 1 : head,
          pending: prompt === undefined ? sofar.pending : withKeyed(sofar.pending, prompt, left),
          taken: withKeyed(sofar.taken, String(call), true),
          pairs: appended(sofar.pairs, [[fired, id]]),
        };
  };
  const read = steps.reduce<WakeupRead>(
    (sofar, step) => ("call" in step ? made(sofar, step.prompt) : fire(sofar, step.fired, step.text, step.when)),
    { seen: 0, head: 0, pending: [], taken: [], pairs: [] },
  );

  return new Map(read.pairs.flat());
};

/** A notification's own fields: its task's id, the call it names, where it names one, the fields the harness wrote before what a subagent or a command did, and its event and summary. */
type Notice = Readonly<{ id: string; callId?: string; fields: readonly Nested[]; event?: string; summary: string }>;

/**
 * What a notification's text says by its own fields: the text's first
 * element the notification, its fields its own children, never what one
 * of them holds, nor a later notification's; the fields read up to its
 * first summary, result or event, which a subagent or a command wrote;
 * its event's own text and its summary's wherever they stand among its
 * children. None where the text's first element is no notification, or
 * names no task.
 */
const noticeOf = (text: string): Notice | undefined => {
  const found = text.includes("<") ? nestedElements(text) : [];
  const close = found.findIndex((element, n) => n > 0 && element.depth === 0);
  const own = found.slice(1, close < 0 ? found.length : close).filter((element) => element.depth === 1);
  const end = own.findIndex((element) => FIELDS_END.includes(element.tag));
  const fields = own.slice(0, end < 0 ? own.length : end);
  const id = fieldText(fields, "task-id") ?? "";
  const callId = fieldText(fields, "tool-use-id") ?? "";
  const event = own.find((element) => element.tag === EVENT)?.text;

  return found[0]?.tag !== NOTIFICATION || id === ""
    ? undefined
    : {
        id,
        ...(callId === "" ? {} : { callId }),
        fields,
        ...(event === undefined ? {} : { event }),
        summary: own.find((element) => element.tag === SUMMARY)?.text ?? "",
      };
};

/** The source a call reports for, where it's a call this transcript holds of a tool that starts a task. */
const startedSource = (calls: ReadonlyMap<string, Call>, id: string | undefined): string | undefined => {
  const call = id === undefined ? undefined : calls.get(id);

  return call === undefined ? undefined : STARTED_BY[call.name];
};

/** Whether a record is a notification by its stamp, of the session's own. */
const isNotification = (record: TranscriptRecord): boolean => isOwn(record) && NOTIFICATION_STAMPS.includes(stampOf(record));

/**
 * The task each notification that names no call repeats: the one the
 * earliest notification of that task before it named, by the call that
 * started it, with that call; none where no notification before it named
 * one. Read from notifications by their stamp alone, so no peer's text
 * adds to it.
 */
const repeatsOf = (records: readonly TranscriptRecord[], calls: ReadonlyMap<string, Call>): ReadonlyMap<TranscriptRecord, Repeat> => {
  const notices = records.flatMap((record, at) => {
    const notice = isNotification(record) ? noticeOf(textOf(record)) : undefined;

    return notice === undefined ? [] : [{ record, at, notice }];
  });
  const named = new Map(
    notices
      .flatMap(({ at, notice }) => {
        const source = startedSource(calls, notice.callId);

        return source === undefined || notice.callId === undefined ? [] : [[notice.id, { at, source, call: notice.callId }] as const];
      })
      .toReversed(),
  );

  return new Map(
    notices.flatMap(({ record, at, notice }) => {
      const first = named.get(notice.id);

      return notice.callId === undefined && first !== undefined && first.at < at
        ? [[record, { source: first.source, call: first.call }] as const]
        : [];
    }),
  );
};

/** What the transcript's records tell each one's reading: every call the session made, by its id, those whose result is an error, the wakeup each scheduled prompt fires, and the task each repeated notification is of. */
export const callsIn = (records: readonly TranscriptRecord[]): Calls => {
  const calls = new Map(records.flatMap((record) => callsOf(record).map(({ id, call }) => [id, call] as const)));

  const refused = refusedOf(records);

  return {
    calls,
    refused,
    wakeups: wakeupsOf(records, refused),
    repeats: repeatsOf(records, calls),
    results: resultsOf(records),
  };
};

/** A record's text: its message's, a string or its text blocks', or a queued message's prompt. */
const textOf = (record: TranscriptRecord): string => {
  const content = field(record.message, "content");
  const queued = field(record.attachment, "prompt");

  return typeof queued === "string"
    ? queued
    : typeof content === "string"
      ? content
      : blocksOf(record)
          .flatMap((block) => (field(block, "type") === "text" ? [textField(block, "text") ?? ""] : []))
          .join("\n");
};

/** Whether a record is a message sent while a turn ran, which the file keeps as a `queued_command` attachment. */
const isQueued = (record: TranscriptRecord): boolean =>
  record.type === "attachment" && field(record.attachment, "type") === "queued_command";

/** The engine's stamp on a record: a prompt's `turnOrigin`, or the origin's kind of a message sent while a turn ran. */
const stampOf = (record: TranscriptRecord): unknown =>
  isQueued(record)
    ? field(field(record.attachment, "origin"), "kind")
    : record.type === "user"
      ? record.turnOrigin
      : undefined;

/** The name the engine's stamp gives a peer's record: its origin's, a prompt's or a queued message's. */
const stampedName = (record: TranscriptRecord): string | undefined =>
  textField(isQueued(record) ? field(record.attachment, "origin") : record.origin, "name");

/** What a record says of a target: the source, the target's id, and the harness's word for its status, where it gives one. */
type Said = Readonly<{ source: string; id: string; word?: string }>;

/** The first of a notification's own fields of `tag`. */
const fieldText = (fields: readonly Element[], tag: string): string | undefined =>
  fields.find((element) => element.tag === tag)?.text;

/**
 * The harness's word for a notified task's status: its status, none while
 * an agent's summary is the harness's sentence that it still waits, its
 * name the `description` of the call that started it, where that's known;
 * or, with none, its event's, by the event's own text alone.
 */
const notifiedWord = (notice: Notice, source: string, description: string | undefined): string | undefined => {
  const status = fieldText(notice.fields, "status");

  return status !== undefined && status !== ""
    ? source === SOURCE.agent && isStillWaiting(notice.summary, description)
      ? undefined
      : status
    : notice.event === undefined
      ? undefined
      : notice.event.startsWith(MONITOR_ENDED)
        ? MONITOR_ENDED
        : MONITOR_EVENT;
};

/**
 * What a notification says, read from its own fields alone, as `noticeOf`
 * reads them: of the task the call it names started, where the call is one
 * this transcript holds of a tool that starts a task; of the task an
 * earlier notification named, where it names no call, as a repeat does;
 * nothing for any other.
 */
const notified = (record: TranscriptRecord, calls: Calls): readonly Said[] => {
  const notice = noticeOf(textOf(record));
  const repeat = notice === undefined || notice.callId !== undefined ? undefined : calls.repeats.get(record);
  const callId = notice?.callId ?? repeat?.call;
  const source = notice === undefined ? undefined : notice.callId === undefined ? repeat?.source : startedSource(calls.calls, notice.callId);
  const description = callId === undefined ? undefined : textField(calls.calls.get(callId)?.input, "description");
  const word = notice === undefined || source === undefined ? undefined : notifiedWord(notice, source, description);

  return notice === undefined || source === undefined ? [] : [{ source, id: notice.id, ...(word === undefined ? {} : { word }) }];
};

/**
 * What a peer's message says, read from its first element alone: the
 * agent an `<agent-message>`'s `from` names, or the session the stamp
 * names for a `<cross-session-message>`, and each branch that element's
 * own text names; nothing where it's neither.
 */
const messaged = (text: string, record: TranscriptRecord): readonly Said[] => {
  const head = (text.includes("<") ? elements(text) : [])[0];
  const agent = head?.tag === AGENT_MESSAGE ? head.attrs["from"] : undefined;
  const session = head?.tag === SESSION_MESSAGE ? stampedName(record) : undefined;
  const sender: readonly Said[] = [
    ...(agent === undefined || agent === "" ? [] : [{ source: SOURCE.agent, id: agent }]),
    ...(session === undefined || session === "" ? [] : [{ source: SOURCE.session, id: session }]),
  ];

  return sender.length === 0
    ? []
    : [...sender, ...[...new Set(branchSpans(head?.text ?? ""))].map((branch) => ({ source: SOURCE.branch, id: branch }))];
};

/** A task-list entry's id as `TaskUpdate` gives it: text, or a whole number, written as text. */
const taskIdOf = (input: unknown): string | undefined => {
  const id = field(input, "taskId");

  return typeof id === "string" && id !== ""
    ? id
    : typeof id === "number" && Number.isSafeInteger(id)
      ? String(id)
      : undefined;
};

/** What a call the agent made says: a task-list entry's update, or a wakeup scheduled, where the call's result is no error. */
const calledSaid =
  (refused: ReadonlySet<string>) =>
  ({ id, call }: Readonly<{ id: string; call: Call }>): readonly Said[] => {
    const taskId = taskIdOf(call.input);
    const status = textField(call.input, "status");

    return call.name === TASK_UPDATE && taskId !== undefined
      ? [{ source: SOURCE.task, id: taskId, ...(status === undefined ? {} : { word: status }) }]
      : call.name === SCHEDULE_WAKEUP && !refused.has(id)
        ? [{ source: SOURCE.wakeup, id, word: SCHEDULE_WAKEUP }]
        : [];
  };

/** What a scheduled prompt says: the wakeup the call that scheduled it is, fired. */
const firedSaid = (record: TranscriptRecord, calls: Calls): readonly Said[] => {
  const id = calls.wakeups.get(record);

  return id === undefined ? [] : [{ source: SOURCE.wakeup, id, word: WAKEUP_SOURCE }];
};

/** What a record says of the targets: its calls, the wakeup it fires, and the report its stamp says it is. */
const saidBy = (record: TranscriptRecord, calls: Calls): readonly Said[] => {
  const stamp = stampOf(record);

  return [
    ...callsOf(record).flatMap(calledSaid(calls.refused)),
    ...firedSaid(record, calls),
    ...(NOTIFICATION_STAMPS.includes(stamp)
      ? notified(record, calls)
      : PEER_STAMPS.includes(stamp)
        ? messaged(textOf(record), record)
        : []),
  ];
};

/** The time and the record an event read from a record carries. */
const cited = (record: TranscriptRecord): Readonly<{ at?: string; evidence?: string }> => ({
  ...(typeof record.timestamp === "string" && record.timestamp !== "" ? { at: record.timestamp } : {}),
  ...(typeof record.uuid === "string" && record.uuid !== "" ? { evidence: record.uuid } : {}),
});

/** The observation what a record says is, in the model's names: its target by its source's type, and its status by the type's reading of its word. */
const observedOf = (model: ItemShape, said: Said, record: TranscriptRecord, turn: string): EventOf | undefined => {
  const target = sourceTarget(model, said.source, { [ID_PART]: said.id });
  const type = target === undefined ? undefined : targetType(model, target);
  const status = type === undefined || said.word === undefined ? undefined : statusOfWord(type, said.word);

  return target === undefined || type === undefined
    ? undefined
    : observation(model, {
        target,
        ...(status === undefined ? {} : { status }),
        by: observerOf(model, HARNESS),
        in: turn,
        ...cited(record),
      });
};

/** A tool result's text: the string it is, or its text blocks joined by newlines. */
const resultText = (content: unknown): string =>
  typeof content === "string"
    ? content
    : Array.isArray(content)
      ? content.flatMap((block) => (field(block, "type") === "text" ? [textField(block, "text") ?? ""] : [])).join("\n")
      : "";

/** A question an `AskUserQuestion` call asked: what it asked, its options' labels, and whether the user picks one or several. */
type Asked = Readonly<{ question: string; options: readonly string[]; picks: string }>;

/** The labels of a question's options, each text that isn't empty. */
const labelsOf = (options: unknown): readonly string[] =>
  (Array.isArray(options) ? options : []).flatMap((option) => {
    const label = textField(option, "label");

    return label === undefined || label === "" ? [] : [label];
  });

/** Each question an `AskUserQuestion` call's input asks. */
const questionsOf = (input: unknown): readonly Asked[] => {
  const questions = field(input, "questions");

  return (Array.isArray(questions) ? questions : []).flatMap((each) => {
    const question = textField(each, "question");

    return question === undefined || question === ""
      ? []
      : [{ question, options: labelsOf(field(each, "options")), picks: field(each, "multiSelect") === true ? "any" : "one" }];
  });
};

/** What several questions asked in one call are recorded as, joined: the result, which the fixtures show for one question alone, can't be split among them. */
const QUESTIONS_JOINED = "; ";

/**
 * What an `AskUserQuestion` call asked, as the result can answer it: a
 * question alone, answered by the whole result; several, one question of
 * them all, with no options, as the result's text answers them together
 * and how it divides among them the fixtures don't show.
 */
const recordedOf = (questions: readonly Asked[]): readonly Asked[] =>
  questions.length <= 1
    ? questions
    : [{ question: questions.map((asked) => asked.question).join(QUESTIONS_JOINED), options: [], picks: "one" }];

/**
 * The questions an `AskUserQuestion` call's result block in a record
 * records, answered with the result's text, as `recordedOf` divides them:
 * none for a block that's no call's first result, an error's result, or
 * any other call's.
 */
export const answeredAt = (model: ItemShape, record: TranscriptRecord, block: unknown, calls: Calls, turn: string): readonly EventOf[] => {
  const id = textField(block, "tool_use_id");
  const call = id === undefined ? undefined : calls.calls.get(id);
  const answer = resultText(field(block, "content"));

  return record.type !== "user" ||
    id === undefined ||
    calls.results.get(id) !== block ||
    field(block, "is_error") === true ||
    call?.name !== ASK_USER ||
    answer === ""
    ? []
    : recordedOf(questionsOf(call.input)).flatMap((asked) => {
        const event = answeredQuestion(
          model,
          { ...asked, answer, by: observerOf(model, HARNESS), in: turn, ...cited(record) },
          SPEC.reference.letters,
        );

        return event === undefined ? [] : [event];
      });
};

/**
 * The observations a record gives in the turn `turn` as a whole, not one
 * result block's: what its calls, the wakeup it fires and the report its
 * stamp says it is say of the targets the model types. None for a
 * sidechain's record.
 */
export const observedIn = (model: ItemShape, record: TranscriptRecord, calls: Calls, turn: string): readonly EventOf[] =>
  isOwn(record)
    ? saidBy(record, calls).flatMap((said) => {
        const event = observedOf(model, said, record, turn);

        return event === undefined ? [] : [event];
      })
    : [];

/**
 * The events a record gives in the turn `turn`, in the model's names, by
 * what the transcript's records tell it, as `callsIn` reads them: each an
 * observation of a target the model types, then each question asked and
 * answered, in the order its result block lies. None for a sidechain's
 * record, or one that says nothing of a target type the model names.
 */
export const observationsOf = (
  model: ItemShape,
  record: TranscriptRecord,
  calls: Calls,
  turn: string,
): readonly EventOf[] =>
  isOwn(record)
    ? [...observedIn(model, record, calls, turn), ...blocksOf(record).flatMap((block) => answeredAt(model, record, block, calls, turn))]
    : [];
