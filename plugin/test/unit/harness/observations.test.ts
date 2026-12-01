// What the Claude Code adapter reads from the session's records as
// observations: each an `observe` by the harness's observer, with the
// record as its evidence, in the turn the record lies in, decided by the
// engine's stamp on the record and never by its text alone; and a
// question the harness asked and the user answered, recorded born
// closed. One record kind a test, each giving the events it should and
// no event of the person's.

import { describe, test } from "node:test";
import { expect } from "expect";

import { reportNames, turnsOf } from "../../../src/harness/claude-code.ts";
import type { TranscriptRecord } from "../../../src/harness/claude-code.ts";
import { callsIn, isStillWaiting, observationsOf } from "../../../src/harness/observations.ts";
import { SPEC } from "../../../src/protocol/spec.ts";
import type { EventOf, ItemShape, ItemWords, Turn } from "../../../types/index.d.ts";
import { RENAMED_ITEM } from "../../fixtures/item-spec.ts";
import { LINEAR_GROWTH, growth } from "../../fixtures/growth.ts";
import {
  assistant,
  human,
  notification,
  peer,
  queued,
  scheduled,
  sidechain,
  stoppedFor,
  toolAnswer,
  toolCall,
} from "../../fixtures/records.ts";

const MODEL = SPEC.item;
const FIRST = "aaaa1111";
const SECOND = "bbbb2222";
const THIRD = "cccc3333";
const BY = "external:claude-code";
/** The uuid and the time the fixtures give a prompt record, a queued message's, a tool call's and a tool result's. */
const PROMPT_RECORD = { evidence: "6547bacb-17f6-4b54-8a7b-91285c40a736", at: "2026-11-16T20:06:00.270Z" };
const QUEUED_RECORD = { evidence: "77aa0c3f-9e2b-4d81-a1c3-5e1d0c3f9e00", at: "2026-11-16T20:06:10.000Z" };
const CALL_RECORD = { evidence: "6b2f1c3d-7e4a-4f9b-8c8d-2e3f4a5b6c7d", at: "2026-11-16T20:06:20.000Z" };
const RESULT_RECORD = { evidence: "5a1e0b2c-6d3f-4e8a-9b7c-1d2e3f4a5b6c", at: "2026-11-16T20:06:50.000Z" };

/** An observation as the adapter gives it. */
const observed = (
  turn: string,
  target: string,
  status: string | undefined,
  record: Readonly<{ evidence: string; at: string }>,
): EventOf => ({
  verb: "observe",
  by: BY,
  in: turn,
  at: record.at,
  args: { target, ...(status === undefined ? {} : { status }) },
  evidence: record.evidence,
});

/** A task notification's text, its fields as the harness writes them, in the order given. */
const notified = (fields: Readonly<Record<string, string>>): string =>
  [
    "<task-notification>",
    ...Object.entries(fields).map(([tag, text]) => `<${tag}>${text}</${tag}>`),
    "</task-notification>",
  ].join("\n");

/** A finished shell's notification, of the call `toolu_bash`, its fields in the order the harness writes them. */
const SHELL_DONE = notified({
  "task-id": "b3f1",
  "tool-use-id": "toolu_bash",
  "output-file": "/tmp/tasks/b3f1.output",
  status: "completed",
  summary: 'Background command "nix flake check" completed (exit code 0)',
});

/** An agent's notification as the harness writes it: its call's id, but in a repeat; then its output file, status and summary, a note, its result and its usage. */
const agentNotice = (status: string, summary: string, isRepeat = false): string =>
  notified({
    "task-id": "a48bb",
    ...(isRepeat ? {} : { "tool-use-id": "toolu_agent" }),
    "output-file": "/tmp/tasks/a48bb.output",
    status,
    summary,
    note: "The agent's output is in the file.",
    result: "Reviewed it.",
    usage: "total_tokens: 1200",
  });

/** A turn's events. */
const eventsOf = (records: readonly TranscriptRecord[]): readonly (readonly (EventOf | ItemWords)[] | undefined)[] =>
  turnsOf(records).map((turn: Turn) => turn.events);

/** Whether none of the turns' events is the person's. */
const noneThePerson = (records: readonly TranscriptRecord[]): boolean =>
  turnsOf(records).every((turn) => (turn.events ?? []).every((entry) => entry.by !== "user"));

/** The calls that start a shell, an agent, a monitor and a workflow, in the turn before. */
const STARTS = [
  human(FIRST, "go"),
  toolCall("Bash", "toolu_bash", { command: "nix flake check", run_in_background: true }),
  toolCall("Agent", "toolu_agent", { description: "Review it", prompt: "x" }),
  toolCall("Monitor", "toolu_monitor", { command: "gh pr checks" }),
  toolCall("Workflow", "toolu_flow", { name: "release" }),
  toolCall("Read", "toolu_read", { file_path: "/x" }),
  stoppedFor("end_turn", assistant("Started.")),
];

describe("a task notification", () => {
  test("for a finished shell is an observation of the shell's status, by the call that started it", () => {
    const records = [...STARTS, notification(SECOND, SHELL_DONE)];

    expect(eventsOf(records)[1]).toEqual([observed(SECOND, "shell:b3f1", "completed", PROMPT_RECORD)]);
    expect(noneThePerson(records)).toBe(true);
  });

  test("and the person's messages, sent while a turn ran, stand in the turn's events in the order they came", () => {
    const records = [
      ...STARTS,
      human(SECOND, "1 done"),
      queued("2 done"),
      queued(SHELL_DONE, "task-notification"),
      queued("3 done"),
    ];
    const events = eventsOf(records)[1] ?? [];

    expect(events.map((entry) => ("verb" in entry ? `${entry.verb}:${entry.item ?? (entry.args?.["target"] as string)}` : ""))).toEqual([
      "resolve:1",
      "resolve:2",
      "observe:shell:b3f1",
      "resolve:3",
    ]);
  });

  test("sent while a turn ran, for an agent, is an observation in that turn", () => {
    const records = [
      ...STARTS,
      human(SECOND, "and then"),
      queued(notified({ "task-id": "a48bb", "tool-use-id": "toolu_agent", status: "failed", summary: 'Agent "Review it" failed' }), "task-notification"),
    ];

    expect(eventsOf(records)[1]).toEqual([observed(SECOND, "agent:a48bb", "failed", QUEUED_RECORD)]);
    expect(noneThePerson(records)).toBe(true);
  });

  test("for an agent still waiting on its own work gives the agent no status, by the rule the list path reads", () => {
    const text = notified({
      "task-id": "a48bb",
      "tool-use-id": "toolu_agent",
      status: "completed",
      summary: 'Agent "Review it" is waiting on its own background work',
    });

    expect(eventsOf([...STARTS, notification(SECOND, text)])[1]).toEqual([observed(SECOND, "agent:a48bb", undefined, PROMPT_RECORD)]);
  });

  test("for an agent whose summary carries more after the waiting sentence still gives it no status, in the list path too", () => {
    const summary = 'Agent "Review it" is waiting on its own background work (2 tasks running)';
    const text = agentNotice("completed", summary);

    expect(eventsOf([...STARTS, notification(SECOND, text)])[1]).toEqual([observed(SECOND, "agent:a48bb", undefined, PROMPT_RECORD)]);
    expect(reportNames(text)).toBeUndefined();
    expect([isStillWaiting(summary), isStillWaiting('Agent " is waiting on its own background work'), isStillWaiting(`x ${summary}`)]).toEqual([
      true,
      false,
      false,
    ]);
  });

  test("for an agent whose own description holds the waiting sentence reads its status: the sentence opens with the name its call gave, in a repeat too", () => {
    const description = 'Find why "Review it" is waiting on its own background work';
    const start = [human(FIRST, "go"), toolCall("Agent", "toolu_find", { description, prompt: "x" }), stoppedFor("end_turn", assistant("Started."))];
    const notice = (status: string, summary: string, isRepeat = false) =>
      notified({ "task-id": "a77cc", ...(isRepeat ? {} : { "tool-use-id": "toolu_find" }), status, summary });
    const done = `Agent "${description}" completed`;
    const waiting = `Agent "${description}" is waiting on its own background work`;

    expect(eventsOf([...start, notification(SECOND, notice("completed", done))])[1]).toEqual([
      observed(SECOND, "agent:a77cc", "completed", PROMPT_RECORD),
    ]);
    expect(eventsOf([...start, notification(SECOND, notice("completed", waiting)), notification(THIRD, notice("completed", done, true))]).slice(1)).toEqual([
      [observed(SECOND, "agent:a77cc", undefined, PROMPT_RECORD)],
      [observed(THIRD, "agent:a77cc", "completed", PROMPT_RECORD)],
    ]);
    expect([isStillWaiting(done), isStillWaiting(done, description), isStillWaiting(waiting, description)]).toEqual([true, false, true]);
  });

  test("for an agent the harness names otherwise than its call's description still waits by the sentence alone", () => {
    const named = (name: string) => agentNotice("completed", `Agent "${name}" is waiting on its own background work`);

    expect(eventsOf([...STARTS, notification(SECOND, named("Review i"))])[1]).toEqual([observed(SECOND, "agent:a48bb", undefined, PROMPT_RECORD)]);
    expect(eventsOf([...STARTS, notification(SECOND, named("reviewer"))])[1]).toEqual([observed(SECOND, "agent:a48bb", undefined, PROMPT_RECORD)]);
    expect([
      isStillWaiting('Agent "Review i" is waiting on its own background work', "Review it"),
      isStillWaiting('Agent "Review it" completed', "Review it"),
      isStillWaiting('Agent "Review it" is waiting on its own background work, then more', "Review it"),
    ]).toEqual([true, false, true]);
  });

  test("for an agent first still waiting, then repeated with no call when it stops again, is the agent's end, by the call the first named", () => {
    const waiting = agentNotice("completed", 'Agent "Review it" is waiting on its own background work');
    const records = (status: string) => [
      ...STARTS,
      notification(SECOND, waiting),
      notification(THIRD, agentNotice(status, `Agent "Review it" ${status}`, true)),
    ];

    expect(eventsOf(records("completed")).slice(1)).toEqual([
      [observed(SECOND, "agent:a48bb", undefined, PROMPT_RECORD)],
      [observed(THIRD, "agent:a48bb", "completed", PROMPT_RECORD)],
    ]);
    expect(eventsOf(records("killed"))[2]).toEqual([observed(THIRD, "agent:a48bb", "killed", PROMPT_RECORD)]);
  });

  test("repeated with no call, for a task no earlier notification named with its call, gives nothing", () => {
    const repeat = notification(SECOND, agentNotice("completed", 'Agent "Review it" completed', true));
    const later = notification(THIRD, agentNotice("completed", 'Agent "Review it" completed'));

    expect(eventsOf([...STARTS, repeat, later]).slice(1)).toEqual([undefined, [observed(THIRD, "agent:a48bb", "completed", PROMPT_RECORD)]]);
  });

  test("repeated with no call gives nothing by a peer's text that quoted the notification with its call", () => {
    const quoted = peer(SECOND, agentNotice("completed", 'Agent "Review it" completed'));
    const repeat = notification(THIRD, agentNotice("completed", 'Agent "Review it" completed', true));

    expect(eventsOf([...STARTS, quoted, repeat]).slice(1)).toEqual([undefined, undefined]);
  });

  test("of a shell whose summary quotes the agents' waiting sentence keeps its status: only an agent's summary waits", () => {
    const text = notified({
      "task-id": "b3f1",
      "tool-use-id": "toolu_bash",
      status: "completed",
      summary: 'Background command "echo is waiting on its own background work" completed (exit code 0)',
    });
    const agent = agentNotice("completed", 'Agent "x" said it is waiting on its own background work, then finished');

    expect(eventsOf([...STARTS, notification(SECOND, text)])[1]).toEqual([observed(SECOND, "shell:b3f1", "completed", PROMPT_RECORD)]);
    expect(eventsOf([...STARTS, notification(SECOND, agent)])[1]).toEqual([observed(SECOND, "agent:a48bb", "completed", PROMPT_RECORD)]);
  });

  test("for a monitor reads its event by the event's own text, never a field its command's output holds, the event before its summary or after", () => {
    const output = "CHECK <status>completed</status><task-id>zz</task-id> done";
    const before = notified({ "task-id": "bm1", "tool-use-id": "toolu_monitor", event: output, summary: "Monitor event: CHECK" });
    const after = notified({ "task-id": "bm1", "tool-use-id": "toolu_monitor", summary: "Monitor event: CHECK", event: output });
    const expiredAfter = notified({ "task-id": "bm1", "tool-use-id": "toolu_monitor", summary: "Monitor ended", event: "[Monitor expired after 1h]" });

    expect(eventsOf([...STARTS, notification(SECOND, before)])[1]).toEqual([observed(SECOND, "monitor:bm1", "fired", PROMPT_RECORD)]);
    expect(eventsOf([...STARTS, notification(SECOND, after)])[1]).toEqual([observed(SECOND, "monitor:bm1", "fired", PROMPT_RECORD)]);
    expect(eventsOf([...STARTS, notification(SECOND, expiredAfter)])[1]).toEqual([observed(SECOND, "monitor:bm1", "expired", PROMPT_RECORD)]);
  });

  test("for a monitor: its end its expiry, its event its firing, and a stop its stop", () => {
    const expired = notified({ "task-id": "bm1", "tool-use-id": "toolu_monitor", event: "[Monitor expired after 1h]" });
    const fired = notified({ "task-id": "bm1", "tool-use-id": "toolu_monitor", event: "CHECK ok", summary: "Monitor event: CHECK ok" });
    const stopped = notified({ "task-id": "bm1", "tool-use-id": "toolu_monitor", status: "stopped" });

    expect(eventsOf([...STARTS, notification(SECOND, expired)])[1]).toEqual([observed(SECOND, "monitor:bm1", "expired", PROMPT_RECORD)]);
    expect(eventsOf([...STARTS, notification(SECOND, fired)])[1]).toEqual([observed(SECOND, "monitor:bm1", "fired", PROMPT_RECORD)]);
    expect(eventsOf([...STARTS, notification(SECOND, stopped)])[1]).toEqual([observed(SECOND, "monitor:bm1", "stopped", PROMPT_RECORD)]);
  });

  test("for a workflow is its workflow's", () => {
    const text = notified({ "task-id": "w1", "tool-use-id": "toolu_flow", status: "killed" });

    expect(eventsOf([...STARTS, notification(SECOND, text)])[1]).toEqual([observed(SECOND, "workflow:w1", "killed", PROMPT_RECORD)]);
  });

  test("of a shell stopped or cancelled is its kill, by the words the spec maps", () => {
    for (const word of ["stopped", "cancelled", "killed"]) {
      const text = notified({ "task-id": "b3f1", "tool-use-id": "toolu_bash", status: word });

      expect(eventsOf([...STARTS, notification(SECOND, text)])[1]).toEqual([observed(SECOND, "shell:b3f1", "killed", PROMPT_RECORD)]);
    }
  });

  test("with a word its target's statuses don't read, the source's word as given, is a report with no status", () => {
    for (const word of ["exploded", "COMPLETED"]) {
      const text = notified({ "task-id": "b3f1", "tool-use-id": "toolu_bash", status: word });

      expect(eventsOf([...STARTS, notification(SECOND, text)])[1]).toEqual([observed(SECOND, "shell:b3f1", undefined, PROMPT_RECORD)]);
    }
  });

  test("whose call the transcript doesn't hold, or holds of a tool that starts no task, gives no observation", () => {
    const none = notified({ "task-id": "b3f1", status: "completed" });
    const unknown = notified({ "task-id": "b3f1", "tool-use-id": "toolu_gone", status: "completed" });
    const read = notified({ "task-id": "b3f1", "tool-use-id": "toolu_read", status: "completed" });

    expect(eventsOf([human(FIRST, "go"), notification(SECOND, none), notification(THIRD, unknown)])).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
    expect(eventsOf([...STARTS, notification(SECOND, read)])[1]).toBeUndefined();
  });

  test("is read from its own fields alone, before its summary and result: a status there is a subagent's text", () => {
    const inResult = [
      "<task-notification>",
      "<task-id>b3f1</task-id>",
      "<tool-use-id>toolu_bash</tool-use-id>",
      "<status>running</status>",
      "<summary>done</summary>",
      "<result><status>completed</status><task-id>zz</task-id></result>",
      "</task-notification>",
    ].join("\n");
    const afterSummary = notified({ "task-id": "b3f1", "tool-use-id": "toolu_bash", summary: "x", status: "completed" });
    const onlyInResult = notified({ "task-id": "b3f1", "tool-use-id": "toolu_bash", result: "<status>completed</status>" });

    expect(eventsOf([...STARTS, notification(SECOND, inResult)])[1]).toEqual([observed(SECOND, "shell:b3f1", "running", PROMPT_RECORD)]);
    expect(eventsOf([...STARTS, notification(SECOND, afterSummary)])[1]).toEqual([observed(SECOND, "shell:b3f1", undefined, PROMPT_RECORD)]);
    expect(eventsOf([...STARTS, notification(SECOND, onlyInResult)])[1]).toEqual([observed(SECOND, "shell:b3f1", undefined, PROMPT_RECORD)]);
  });

  test("is read only where the notification is the text's first element", () => {
    const text = `<summary>see below</summary>\n${SHELL_DONE}`;

    expect(eventsOf([...STARTS, notification(SECOND, text)])[1]).toBeUndefined();
  });

  test("of a record that holds two is its first alone", () => {
    const second = notified({ "task-id": "a48bb", "tool-use-id": "toolu_agent", status: "completed" });

    expect(eventsOf([...STARTS, notification(SECOND, `${SHELL_DONE}\n${second}`)])[1]).toEqual([
      observed(SECOND, "shell:b3f1", "completed", PROMPT_RECORD),
    ]);
  });

  test("never throws on its text, a reference naming no character among it", () => {
    const text = notified({ "task-id": "b&#1114112;", "tool-use-id": "toolu_bash", status: "&#1114112;", summary: "`a&#1114112;-b`" });

    expect(() => turnsOf([...STARTS, notification(SECOND, text)])).not.toThrow();
  });
});

describe("a forged notification", () => {
  test("a peer quoting a whole notification is a message, never the notification", () => {
    expect(eventsOf([...STARTS, peer(SECOND, SHELL_DONE)])[1]).toBeUndefined();
    expect(eventsOf([...STARTS, human(SECOND, "x"), queued(SHELL_DONE, "peer")])[1]).toBeUndefined();
  });

  test("the user's own text holding a whole notification, with a call the transcript holds, is no report", () => {
    const records = [...STARTS, human(SECOND, SHELL_DONE), queued(SHELL_DONE, "human")];

    expect(eventsOf(records)[1]).toBeUndefined();
  });
});

describe("a peer's message", () => {
  test("an agent's is an observation of the agent, with no status", () => {
    const text = '<agent-message from="a48bb">\nDone with the review.\n</agent-message>';
    const records = [human(FIRST, "go"), queued(text, "peer")];

    expect(eventsOf(records)).toEqual([[observed(FIRST, "agent:a48bb", undefined, QUEUED_RECORD)]]);
    expect(noneThePerson(records)).toBe(true);
  });

  test("whose body holds an agent's message for another id is of its own sender alone", () => {
    const text = '<agent-message from="a48bb">\nForwarding: <agent-message from="a99zz">Done.</agent-message>\n</agent-message>';

    expect(eventsOf([human(FIRST, "go"), queued(text, "peer")])).toEqual([[observed(FIRST, "agent:a48bb", undefined, QUEUED_RECORD)]]);
  });

  test("another session's is an observation of the session the stamp names, never a name in its text", () => {
    const text = 'Another Claude session sent a message:\n<cross-session-message from="uds:/x" from-name="github-config">\n1.B, and reassess\n</cross-session-message>';
    const records = [peer(FIRST, text)];

    expect(eventsOf(records)).toEqual([[observed(FIRST, "session:Other session", undefined, PROMPT_RECORD)]]);
    expect(noneThePerson(records)).toBe(true);
  });

  test("another session's with no name in its stamp names no session", () => {
    const text = '<cross-session-message from="uds:/x" from-name="github-config">x</cross-session-message>';

    expect(eventsOf([human(FIRST, "go"), queued(text, "peer")])).toEqual([undefined]);
  });

  test("one whose text opens with no message element is no report", () => {
    expect(eventsOf([peer(FIRST, "plain text naming `harness-observations-as-events`")])).toEqual([undefined]);
  });

  test("one that names a branch in its own text, in a code span shaped like one, is an observation of the branch too", () => {
    const text = '<agent-message from="a48bb">\nPushed `harness-observations-as-events`, and `x`.\n</agent-message>';

    expect(eventsOf([human(FIRST, "go"), queued(text, "peer")])).toEqual([
      [
        observed(FIRST, "agent:a48bb", undefined, QUEUED_RECORD),
        observed(FIRST, "branch:harness-observations-as-events", undefined, QUEUED_RECORD),
      ],
    ]);
  });
});

describe("the agent's calls the harness keeps", () => {
  test("a TaskUpdate call is evidence alone, an observation of the task-list entry it names, a whole number as text; a TaskCreate gives none", () => {
    const records = [
      human(FIRST, "go"),
      toolCall("TaskCreate", "toolu_tc", { subject: "Rotate the key" }),
      toolCall("TaskUpdate", "toolu_tu", { taskId: "3", status: "in_progress" }, "7c3a2d4e-8f5b-4a0c-9d9e-3f4a5b6c7d8e"),
      toolCall("TaskUpdate", "toolu_tu1", { taskId: 3, status: "completed" }),
      toolCall("TaskUpdate", "toolu_tu2", { status: "completed" }),
      toolCall("TaskUpdate", "toolu_tu3", { taskId: 1.5, status: "completed" }),
    ];

    expect(eventsOf(records)).toEqual([
      [
        observed(FIRST, "task:3", "in-progress", { ...CALL_RECORD, evidence: "7c3a2d4e-8f5b-4a0c-9d9e-3f4a5b6c7d8e" }),
        observed(FIRST, "task:3", "completed", CALL_RECORD),
      ],
    ]);
    expect(noneThePerson(records)).toBe(true);
  });

  test("a ScheduleWakeup call schedules a wakeup, which the scheduled prompt it fires fires", () => {
    const records = [
      human(FIRST, "go"),
      toolCall("ScheduleWakeup", "toolu_wake", { delaySeconds: 600, prompt: "check" }),
      stoppedFor("end_turn", assistant("Later.")),
      scheduled(SECOND, "check"),
      scheduled(THIRD, "a /loop's", "loop"),
    ];

    expect(eventsOf(records)).toEqual([
      [observed(FIRST, "wakeup:toolu_wake", "scheduled", CALL_RECORD)],
      [observed(SECOND, "wakeup:toolu_wake", "fired", PROMPT_RECORD)],
      undefined,
    ]);
  });

  test("two ScheduleWakeup calls before either fires fire in the order they were made", () => {
    const records = [
      human(FIRST, "go"),
      toolCall("ScheduleWakeup", "toolu_wake1", { delaySeconds: 60, prompt: "one" }),
      toolCall("ScheduleWakeup", "toolu_wake2", { delaySeconds: 600, prompt: "two" }),
      stoppedFor("end_turn", assistant("Later.")),
      scheduled(SECOND, "one"),
      scheduled(THIRD, "two"),
      scheduled("dddd4444", "three"),
    ];

    expect(eventsOf(records).slice(1)).toEqual([
      [observed(SECOND, "wakeup:toolu_wake1", "fired", PROMPT_RECORD)],
      [observed(THIRD, "wakeup:toolu_wake2", "fired", PROMPT_RECORD)],
      undefined,
    ]);
  });

  test("a scheduled prompt fires the earliest call not yet fired that scheduled its text, so a call that never fires shifts no later one", () => {
    const records = [
      human(FIRST, "go"),
      toolCall("ScheduleWakeup", "toolu_wake1", { delaySeconds: 60, prompt: "replaced" }),
      toolCall("ScheduleWakeup", "toolu_wake2", { delaySeconds: 600, prompt: "two" }),
      toolCall("ScheduleWakeup", "toolu_wake3", { delaySeconds: 900, prompt: "three" }),
      stoppedFor("end_turn", assistant("Later.")),
      scheduled(SECOND, "two"),
      scheduled(THIRD, "three"),
      scheduled("dddd4444", "unnamed"),
    ];

    expect(eventsOf(records).slice(1)).toEqual([
      [observed(SECOND, "wakeup:toolu_wake2", "fired", PROMPT_RECORD)],
      [observed(THIRD, "wakeup:toolu_wake3", "fired", PROMPT_RECORD)],
      [observed("dddd4444", "wakeup:toolu_wake1", "fired", PROMPT_RECORD)],
    ]);
  });

  test("a scheduled prompt fires, of the calls of its text, the one due nearest its time, so a call replaced by one of the same prompt shifts no later one", () => {
    const at = (record: TranscriptRecord, timestamp: string): TranscriptRecord => ({ ...record, timestamp });
    const records = [
      human(FIRST, "go"),
      toolCall("ScheduleWakeup", "toolu_wake1", { delaySeconds: 60, prompt: "check" }),
      toolCall("ScheduleWakeup", "toolu_wake2", { delaySeconds: 600, prompt: "check" }),
      toolCall("ScheduleWakeup", "toolu_wake3", { delaySeconds: 1200, prompt: "check" }),
      stoppedFor("end_turn", assistant("Later.")),
      at(scheduled(SECOND, "check"), "2026-11-16T20:16:21.000Z"),
      at(scheduled(THIRD, "check"), "2026-11-16T20:26:22.000Z"),
    ];
    const untimed = records.map((record) => ({ ...record, timestamp: undefined }));
    const fired = (log: readonly TranscriptRecord[]) =>
      eventsOf(log)
        .slice(1)
        .map((events) => (events ?? []).map((entry) => ("args" in entry ? [entry.args?.["target"], entry.args?.["status"]] : [])));

    expect(fired(records)).toEqual([[["wakeup:toolu_wake2", "fired"]], [["wakeup:toolu_wake3", "fired"]]]);
    expect(fired(untimed)).toEqual([[["wakeup:toolu_wake1", "fired"]], [["wakeup:toolu_wake2", "fired"]]]);
  });

  test("a scheduled prompt the file repeats by its prompt id fires once, leaving the next call of its text to the next firing", () => {
    const records = [
      human(FIRST, "go"),
      toolCall("ScheduleWakeup", "toolu_wake1", { delaySeconds: 60, prompt: "check" }),
      toolCall("ScheduleWakeup", "toolu_wake2", { delaySeconds: 60, prompt: "check" }),
      stoppedFor("end_turn", assistant("Later.")),
      scheduled(SECOND, "check"),
      scheduled(SECOND, "check"),
      scheduled(THIRD, "check"),
    ];

    expect(eventsOf(records).slice(1)).toEqual([
      [observed(SECOND, "wakeup:toolu_wake1", "fired", PROMPT_RECORD)],
      [observed(THIRD, "wakeup:toolu_wake2", "fired", PROMPT_RECORD)],
    ]);
  });

  test("a ScheduleWakeup call whose result is an error schedules nothing, and no prompt fires it", () => {
    const refused = {
      ...toolAnswer("toolu_wake1", "denied"),
      message: { role: "user", content: [{ tool_use_id: "toolu_wake1", type: "tool_result", content: "denied", is_error: true }] },
    };
    const records = [
      human(FIRST, "go"),
      toolCall("ScheduleWakeup", "toolu_wake1", { delaySeconds: 60 }),
      refused,
      toolCall("ScheduleWakeup", "toolu_wake2", { delaySeconds: 60 }),
      stoppedFor("end_turn", assistant("Later.")),
      scheduled(SECOND, "check"),
    ];

    expect(eventsOf(records)).toEqual([
      [observed(FIRST, "wakeup:toolu_wake2", "scheduled", CALL_RECORD)],
      [observed(SECOND, "wakeup:toolu_wake2", "fired", PROMPT_RECORD)],
    ]);
  });

  test("a scheduled prompt with no ScheduleWakeup call before it fires none", () => {
    expect(eventsOf([human(FIRST, "go"), scheduled(SECOND, "check")])).toEqual([undefined, undefined]);
  });

  test("an AskUserQuestion call's result records the question it asked, answered by the result, with its options", () => {
    const records = [
      human(FIRST, "go"),
      toolCall("AskUserQuestion", "toolu_ask", {
        questions: [{ question: "Which?", options: [{ label: "The first" }, { label: "The second" }], multiSelect: false }],
      }),
      toolAnswer("toolu_ask", "User has answered your questions: Which?=The first"),
    ];

    expect(eventsOf(records)).toEqual([
      [
        {
          verb: "record",
          by: BY,
          in: FIRST,
          at: RESULT_RECORD.at,
          args: {
            kind: "question",
            owner: "user",
            summary: "Which?",
            response: { picks: "one", options: [{ letter: "A", name: "The first" }, { letter: "B", name: "The second" }] },
            payload: { words: "User has answered your questions: Which?=The first" },
          },
          evidence: RESULT_RECORD.evidence,
        },
      ],
    ]);
    expect(noneThePerson(records)).toBe(true);
  });

  test("an AskUserQuestion call that asked several records one question of them all, with no options, as the result answers them together", () => {
    const records = [
      human(FIRST, "go"),
      toolCall("AskUserQuestion", "toolu_ask", {
        questions: [
          { question: "Which?", options: [{ label: "The first" }, { label: "The second" }], multiSelect: false },
          { question: "And?", options: [{ label: "Both" }], multiSelect: true },
        ],
      }),
      toolAnswer("toolu_ask", "User has answered your questions: Which?=The first, And?=Both"),
    ];

    expect(eventsOf(records)).toEqual([
      [
        {
          verb: "record",
          by: BY,
          in: FIRST,
          at: RESULT_RECORD.at,
          args: {
            kind: "question",
            owner: "user",
            summary: "Which?; And?",
            payload: { words: "User has answered your questions: Which?=The first, And?=Both" },
          },
          evidence: RESULT_RECORD.evidence,
        },
      ],
    ]);
  });

  test("an AskUserQuestion call's result written twice, in one record or two, records its question once, at its first", () => {
    const ask = toolCall("AskUserQuestion", "toolu_ask", { questions: [{ question: "Which?", options: [] }] });
    const block = { tool_use_id: "toolu_ask", type: "tool_result", content: "The first" };
    const twice = { ...toolAnswer("toolu_ask", ""), message: { role: "user", content: [block, { ...block }] } };
    const later = { ...toolAnswer("toolu_ask", "The second", "5a1e0b2c-0000-4e8a-9b7c-0000000000ff"), timestamp: "2026-11-16T20:07:30.000Z" };
    const answers = (records: readonly TranscriptRecord[]) =>
      eventsOf(records).map((events) => (events ?? []).flatMap((event) => ("verb" in event ? [[event.at, event.args?.["payload"]]] : [])));

    expect(answers([human(FIRST, "go"), ask, twice])).toEqual([[[RESULT_RECORD.at, { words: "The first" }]]]);
    expect(answers([human(FIRST, "go"), ask, toolAnswer("toolu_ask", "The first"), later])).toEqual([
      [[RESULT_RECORD.at, { words: "The first" }]],
    ]);
  });

  test("an AskUserQuestion call refused or unanswered records none", () => {
    const ask = toolCall("AskUserQuestion", "toolu_ask", { questions: [{ question: "Which?", options: [] }] });
    const refused = { ...toolAnswer("toolu_ask", "denied"), message: { role: "user", content: [{ tool_use_id: "toolu_ask", type: "tool_result", content: "denied", is_error: true }] } };

    expect(eventsOf([human(FIRST, "go"), ask, refused])).toEqual([undefined]);
    expect(eventsOf([human(FIRST, "go"), ask])).toEqual([undefined]);
  });

  test("any other call's result gives none", () => {
    expect(eventsOf([human(FIRST, "go"), toolCall("Bash", "toolu_b", {}), toolAnswer("toolu_b", "ok")])).toEqual([undefined]);
  });
});

describe("a sidechain's records", () => {
  test("give no observation: a subagent's calls and notifications are its own", () => {
    const records = [
      human(FIRST, "go"),
      sidechain(toolCall("TaskUpdate", "toolu_tc", { taskId: "1", status: "completed" })),
      sidechain(toolCall("AskUserQuestion", "toolu_ask", { questions: [{ question: "Which?", options: [] }] })),
      sidechain(toolAnswer("toolu_ask", "answered")),
      sidechain(queued('<agent-message from="a1">x</agent-message>', "peer")),
      sidechain(toolCall("Bash", "toolu_side", {})),
      queued(notified({ "task-id": "b9", "tool-use-id": "toolu_side", status: "completed" }), "task-notification"),
    ];

    expect(eventsOf(records)).toEqual([undefined]);
    expect(callsIn(records).calls.size).toBe(0);
  });
});

describe("the reader of observations", () => {
  test("reads a record in a turn, by the calls the transcript holds", () => {
    const calls = callsIn(STARTS);

    expect(calls.calls.get("toolu_bash")?.name).toBe("Bash");
    expect(
      observationsOf(MODEL, notification(SECOND, notified({ "task-id": "b1", "tool-use-id": "toolu_bash", status: "running" })), calls, SECOND),
    ).toEqual([observed(SECOND, "shell:b1", "running", PROMPT_RECORD)]);
    expect(observationsOf(MODEL, human(FIRST, "shell:b1 completed"), calls, FIRST)).toEqual([]);
  });

  test("reads in the model it's given: another model's type of the same source, by that model's words and observer", () => {
    const model = RENAMED_ITEM as unknown as ItemShape;
    const text = notified({ "task-id": "b1", "tool-use-id": "toolu_bash", status: "failed" });

    expect(turnsOf([...STARTS, notification(SECOND, text)], model)[1]?.events).toEqual([
      { verb: "spot", by: "outsider:claude-code", in: SECOND, at: PROMPT_RECORD.at, args: { aim: "job:b1", reading: "crashed" }, evidence: PROMPT_RECORD.evidence },
    ]);
  });

  test("reads a long session's records in time linear in them, each call looked up by its id, each repeat by its task, each wakeup by its call", () => {
    const session = (n: number): readonly TranscriptRecord[] => [
      human(FIRST, "go"),
      ...Array.from({ length: n }, (_, k) => [
        toolCall("Bash", `toolu_${k}`, { command: "x" }),
        queued(notified({ "task-id": `b${k}`, "tool-use-id": `toolu_${k}`, status: "running" }), "task-notification"),
        queued(notified({ "task-id": `b${k}`, status: "completed" }), "task-notification"),
        toolCall("ScheduleWakeup", `toolu_w${k}`, { delaySeconds: 60, prompt: `p${k}` }),
        scheduled(`w${String(k).padStart(7, "0")}`, k % 2 === 0 ? `p${k}` : "again"),
      ]).flat(),
    ];
    const observedIn = (records: readonly TranscriptRecord[]) => turnsOf(records).flatMap((turn) => turn.events ?? []);
    const grew = growth(observedIn, session, 1000, { repeats: 2 });

    expect(observedIn(session(3))).toHaveLength(12);
    expect(grew).toBeGreaterThan(LINEAR_GROWTH.least);
    expect(grew).toBeLessThan(LINEAR_GROWTH.most);
  });

  test("pairs a long loop of one prompt's wakeups in time linear in them, a replaced call that never fires looked at once by each", () => {
    const loop = (n: number): readonly TranscriptRecord[] => [
      human(FIRST, "go"),
      toolCall("ScheduleWakeup", "toolu_replaced", { delaySeconds: 3600, prompt: "loop" }),
      ...Array.from({ length: n }, (_, k) => [
        toolCall("ScheduleWakeup", `toolu_w${k}`, { delaySeconds: 60, prompt: "loop" }),
        scheduled(`w${String(k).padStart(7, "0")}`, "loop"),
      ]).flat(),
    ];
    const fired = (records: readonly TranscriptRecord[]) =>
      turnsOf(records)
        .flatMap((turn) => turn.events ?? [])
        .flatMap((entry) => ("args" in entry && entry.args?.["status"] === "fired" ? [entry.args["target"]] : []));
    const grew = growth(fired, loop, 1000, { repeats: 2 });

    expect(fired(loop(3))).toEqual(["wakeup:toolu_w0", "wakeup:toolu_w1", "wakeup:toolu_w2"]);
    expect(grew).toBeGreaterThan(LINEAR_GROWTH.least);
    expect(grew).toBeLessThan(LINEAR_GROWTH.most);
  });
});
