// The Claude Code adapter: the session's JSONL records read into neutral
// turns, each prompt's owner, the names a report goes by, the Decide items a
// tool call raised, and where the transcript lies; the kanban skill's
// test_reply_turns.py and its merge_repeats test, on records shaped like the
// ones Claude Code writes.

import { describe, test } from "node:test";
import { isDeepStrictEqual } from "node:util";
import { expect } from "expect";
import fc from "fast-check";

import {
  decideOf,
  isPrompt,
  messageOf,
  projectSlug,
  promptOwnerOf,
  queuedOf,
  recordsOf,
  reportNames,
  responsesOf,
  responsesOfText,
  projectsFolder,
  sessionTranscriptPath,
  transcriptPathFor,
  turnsOf,
  turnsOfText,
} from "../../../src/harness/claude-code.ts";
import type { TranscriptRecord } from "../../../src/harness/claude-code.ts";
import { answerCall, callFindings } from "../../../src/harness/call-lint.ts";
import { PLUGIN } from "../../../src/protocol/instructions.ts";
import { itemsOf } from "../../../src/protocol/options-input.ts";
import { openDecideItems, settlementsOf } from "../../../src/items/outstanding.ts";
import { reassessStart } from "../../../src/harness/turns.ts";
import { notesOf } from "../../../src/items/derived.ts";
import { fold, logOf } from "../../../src/items/fold.ts";
import { SPEC } from "../../../src/protocol/spec.ts";
import type { ItemShape, Turn } from "../../../types/index.d.ts";
import { boardRefused, itemAt } from "../../../src/items/board.ts";
import type { Entry } from "../../../src/items/board.ts";
import {
  apiError,
  assistant,
  commandOutput,
  compactBoundary,
  compactSummary,
  engineRow,
  human,
  interrupted,
  jsonl,
  notification,
  otherPluginPrompt,
  peer,
  pluginPrompt,
  pluginRow,
  queued,
  scheduled,
  sdkPrompt,
  skillBody,
  stoppedFor,
  submitted,
  toolAnswer,
  toolCall,
  toolRejected,
  toolResult,
  sidechain,
} from "../../fixtures/records.ts";
import { ITEM_TOOL } from "../../../src/protocol/item-tool.ts";
import { calledAs } from "../../../src/protocol/tools.ts";
import { RENAMED_ACTOR, RENAMED_ITEM } from "../../fixtures/item-spec.ts";

const FIRST = "aaaa1111";
const SECOND = "bbbb2222";
const THIRD = "aaaa1199";

const call = (turn: string) => ({
  items: [
    {
      turn,
      number: 1,
      summary: "Which cache",
      kind: "radio",
      options: [{ letter: "A", name: "Disk" }],
    },
  ],
});

const RECORDS = [
  assistant("before any prompt"),
  human(FIRST, "first prompt\nsecond line"),
  assistant("one"),
  toolResult(),
  assistant("two", [call(FIRST)]),
  assistant("sidechain", [], { isSidechain: true }),
  { ...human(SECOND, "a sidechain prompt"), isSidechain: true },
  compactSummary(SECOND),
  peer(SECOND, '<agent-message from="a48bb">\nPushed.\n</agent-message>'),
  assistant("   "),
  assistant("three"),
  notification(THIRD, "<task-notification>\n<task-id>b8</task-id>\n</task-notification>"),
];

describe("each record's owner", () => {
  test("a prompt's owner: the user, this plugin, another plugin, a peer, a notification or a schedule", () => {
    expect(
      [
        human(FIRST, "go"),
        pluginPrompt(FIRST, "go"),
        submitted(FIRST, "go"),
        otherPluginPrompt(FIRST, "go"),
        submitted(FIRST, "go", "other-mod"),
        peer(FIRST, "go"),
        notification(FIRST, "go"),
        scheduled(FIRST, "go"),
        scheduled(FIRST, "go", "loop_wakeup"),
      ].map(promptOwnerOf),
    ).toEqual([
      "user",
      "this-plugin",
      "this-plugin",
      "other-plugin",
      "other-plugin",
      "peer",
      "notification",
      "scheduled",
      "scheduled",
    ]);
  });

  test("a record that opens no turn has no prompt owner", () => {
    for (const record of [
      compactSummary(FIRST),
      { ...human(FIRST, "go"), isSidechain: true },
      { ...peer(FIRST, "go"), isSidechain: true },
      { ...notification(FIRST, "go"), isSidechain: true },
      { ...submitted(FIRST, "go"), isSidechain: true },
      { ...human(FIRST, "go"), turnOrigin: "system" },
      sdkPrompt(FIRST, "go"),
      { ...scheduled(FIRST, "go"), isSidechain: true },
      { ...pluginPrompt(FIRST, "go"), pluginPrompt: { name: PLUGIN, text: 42 } },
      pluginRow("The terminal is 240 columns wide."),
      engineRow("<system-reminder>x</system-reminder>", { isMeta: true }),
      skillBody(),
      commandOutput(FIRST),
      toolResult(),
      assistant("one"),
      queued("go"),
    ]) {
      expect(promptOwnerOf(record)).toBeUndefined();
      expect(isPrompt(record)).toBe(false);
    }
  });

  test("a message sent while a turn ran: the user's, a peer's or a task's, with a report's names", () => {
    expect(
      [
        queued("a"),
        queued('<agent-message from="a48bb">\nPushed.\n</agent-message>', "peer"),
        queued("c", "task-notification"),
        queued("d", "system"),
        queued("e", "coordinator"),
        { ...queued("f"), isSidechain: true },
        human(FIRST, "g"),
      ].map(queuedOf),
    ).toEqual([
      { owner: "user", text: "a", reportNames: undefined },
      { owner: "peer", text: '<agent-message from="a48bb">\nPushed.\n</agent-message>', reportNames: ["a48bb"] },
      { owner: "notification", text: "c", reportNames: undefined },
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
  });
});

describe("reportNames", () => {
  test("another session's message goes by the session's name", () => {
    expect(
      reportNames('<cross-session-message from="uds:/x" from-name="github-config">\nDone.\n</cross-session-message>'),
    ).toEqual(["github-config"]);
  });

  test("an agent's message goes by the agent's id", () => {
    expect(reportNames('<agent-message from="a48bb">\nPushed.\n</agent-message>')).toEqual(["a48bb"]);
  });

  test("a name holding a reference past U+10FFFF goes by it with U+FFFD, and reading it never throws", () => {
    expect(reportNames('<agent-message from="a48&#1114112;bb">\nPushed.\n</agent-message>')).toEqual([
      "a48\u{FFFD}bb",
    ]);
  });

  test("a finished task goes by its id and the names its summary quotes", () => {
    for (const status of ["completed", "failed", "killed", "stopped", "cancelled", "Completed"]) {
      expect(
        reportNames(
          `<task-notification>\n<task-id>b8</task-id>\n<status>${status}</status>\n<summary>Agent "x" and "y" ${status}</summary>\n</task-notification>`,
        ),
      ).toEqual(["b8", "x", "y"]);
    }
  });

  test("an expired Monitor is a report", () => {
    expect(
      reportNames(
        "<task-notification>\n<task-id>b8</task-id>\n<event>[Monitor expired after 1h]</event>\n</task-notification>",
      ),
    ).toEqual(["b8"]);
  });

  test("a task still running, a Monitor's event, or plain text is no report", () => {
    for (const text of [
      '<task-notification>\n<task-id>b8</task-id>\n<status>completed</status>\n<summary>Agent "x" is waiting on its own background work</summary>\n</task-notification>',
      "<task-notification>\n<task-id>b8</task-id>\n<event>CHECK ok</event>\n</task-notification>",
      "<task-notification>\n<task-id>b8</task-id>\n<status>running</status>\n</task-notification>",
      "go on",
    ]) {
      expect(reportNames(text)).toBeUndefined();
    }
  });

  test("a message carries its names whoever wrote it, and the core decides whose count", () => {
    const text = '<agent-message from="a48bb">\nPushed.\n</agent-message>';
    expect(messageOf("user", text)).toEqual({ owner: "user", text, reportNames: ["a48bb"] });
  });
});

describe("decideOf", () => {
  test("the Decide items of an assistant record's kanban_options inputs, other tools' left out", () => {
    expect(decideOf(assistant("one", [call(FIRST), call(SECOND)]))).toEqual([
      ...itemsOf(call(FIRST)),
      ...itemsOf(call(SECOND)),
    ]);
    expect(decideOf(assistant("one"))).toEqual([]);
    expect(decideOf(human(FIRST, "go"))).toEqual([]);
  });

  test("every item of every call, whatever turn each gives, as itemsOf reads it", () => {
    expect(decideOf(assistant("one", [call("t1"), call(SECOND)]))).toEqual([
      ...itemsOf(call("t1")),
      ...itemsOf(call(SECOND)),
    ]);
  });
});

describe("a kanban_options call whose items give a turn id that isn't their turn's", () => {
  // The turns a call may give its items in a turn `FIRST` runs: another
  // turn's id, ids of no turn id's shape, a whole promptId, and a well-formed
  // item beside one whose turn is a prefix.
  const CALLS = [
    call(SECOND),
    call("t1"),
    call("AAAA1111"),
    call("aaaa111"),
    call("aaaa11"),
    call(`${FIRST}-0000-4000-8000-000000000000`),
    call(""),
    { items: [...call(FIRST).items, { ...call("aaaa111").items[0], number: 2 }] },
  ];
  /** The results the transcript may hold for the call the `assistant` fixture makes: none yet, the tool's drawing as a string, its failure as text blocks, and text the tool never gives. */
  const RESULTS = [
    undefined,
    toolAnswer("toolu_03", "Drew buttons for 1 Decide items in the Kanban pane."),
    toolAnswer("toolu_03", [{ type: "text", text: "The buttons could not be drawn; the reply reads as before." }]),
    toolAnswer("toolu_03", "Some other text, as a result written by another hook."),
  ];

  test("raises every item of the call, as itemsOf reads it, in the turns and the responses, whatever its result", () => {
    for (const input of CALLS) {
      for (const result of RESULTS) {
        const records = [
          human(FIRST, "go"),
          stoppedFor("tool_use", assistant("", [input])),
          ...(result === undefined ? [] : [result]),
        ];
        expect(turnsOf(records).map((turn) => turn.decide)).toEqual([itemsOf(input)]);
        expect(responsesOf(records).map((response) => response.items)).toEqual([itemsOf(input)]);
      }
    }
  });

  test("leaves the call's items open, and an item called again with its turn's id supersedes its namesake", () => {
    const records = [
      human(FIRST, "go"),
      stoppedFor("tool_use", assistant("", [call("t1")])),
      toolAnswer("toolu_03", "Drew buttons for 1 Decide items in the Kanban pane: t1.Decide.1."),
    ];
    expect(openDecideItems(turnsOf(records)).map((item) => item.ref)).toEqual(["t1.Decide.1"]);
    expect(openDecideItems(turnsOf([...records, assistant("", [call(FIRST)])])).map((item) => item.ref)).toEqual([
      `${FIRST}.Decide.1`,
    ]);
  });
});

describe("responsesOf", () => {
  /** An assistant record of a response that answers. */
  const answered = (text: string, calls: readonly unknown[] = []) => stoppedFor("end_turn", assistant(text, calls));

  test("parts a turn's calls by the answers between them, ending each turn on the response after its last answer", () => {
    const records = [
      human(FIRST, "go"),
      assistant("", [call(FIRST)]),
      answered("First answer."),
      assistant("", [call(SECOND)]),
      answered("Second answer."),
      human(SECOND, "next"),
      stoppedFor("tool_use", assistant("", [call(SECOND)])),
    ];
    expect(responsesOf(records)).toEqual([
      { turn: FIRST, answered: true, texts: ["First answer."], items: itemsOf(call(FIRST)) },
      { turn: FIRST, answered: true, texts: ["Second answer."], items: itemsOf(call(SECOND)) },
      { turn: FIRST, answered: false, texts: [], items: [] },
      { turn: SECOND, answered: false, texts: [], items: itemsOf(call(SECOND)) },
    ]);
  });

  test("reads the records of one answer, each carrying its stop reason, as one response", () => {
    expect(responsesOf([human(FIRST, "go"), answered("", [call(FIRST)]), answered("The answer.")])).toEqual([
      { turn: FIRST, answered: true, texts: ["The answer."], items: itemsOf(call(FIRST)) },
      { turn: FIRST, answered: false, texts: [], items: [] },
    ]);
  });

  /** A record as the engine writes it with the id of the API message its response is part of. */
  const ofMessage = (id: string, record: TranscriptRecord): TranscriptRecord => ({
    ...record,
    message: { ...(record.message as Readonly<Record<string, unknown>>), id },
  });

  // The attachment the engine records for a Stop hook's run, the shape its
  // transcripts hold.
  const STOP_HOOK_RAN: TranscriptRecord = {
    type: "attachment",
    isSidechain: false,
    attachment: { type: "hook_success", hookName: "Stop", hookEvent: "Stop", content: "" },
  };

  test("parts two answers back to back by their messages' ids, where both name one", () => {
    const records = [human(FIRST, "go"), ofMessage("msg_1", answered("First.")), ofMessage("msg_2", answered("Second."))];
    expect(responsesOf(records).map((each) => each.texts)).toEqual([["First."], ["Second."], []]);
    const one = [human(FIRST, "go"), ofMessage("msg_1", answered("")), ofMessage("msg_1", answered("The answer."))];
    expect(responsesOf(one).map((each) => each.texts)).toEqual([["The answer."], []]);
  });

  test("parts two answers with no ids by any record between them, a Stop hook's attachment among them", () => {
    expect(responsesOf([human(FIRST, "go"), answered("First."), STOP_HOOK_RAN, answered("Second.")]).map((each) => each.texts)).toEqual([
      ["First."],
      ["Second."],
      [],
    ]);
    expect(responsesOf([human(FIRST, "go"), answered("First."), answered("Second.")]).map((each) => each.texts)).toEqual([
      ["First.", "Second."],
      [],
    ]);
  });

  test("leaves the second of two answers a Stop hook parts holding none of the first's calls", () => {
    const records = [
      human(FIRST, "go"),
      stoppedFor("tool_use", assistant("", [call(FIRST)])),
      answered("The list."),
      STOP_HOOK_RAN,
      answered("📌 Outstanding: 🧠 2"),
    ];
    const responses = responsesOf(records);
    expect(answerCall(responses, "The list.")?.own).toEqual(itemsOf(call(FIRST)));
    expect(answerCall(responses, "📌 Outstanding: 🧠 2")?.own).toEqual([]);
    expect(callFindings("📌 Outstanding: 🧠 2", answerCall(responses, "📌 Outstanding: 🧠 2"))).toEqual([]);
  });

  // The engine's own prompt to go on with a response cut off at its token
  // limit: a meta message of the user's that opens no turn and is no Stop
  // hook's.
  const GO_ON: TranscriptRecord = {
    type: "user",
    isSidechain: false,
    isMeta: true,
    message: { role: "user", content: "Output token limit hit. Resume directly." },
  };

  // A meta message of the user's that opens a Stop hook's text, as a
  // blocking one's feedback might read: no record the engine is known to
  // write for a Stop hook's run, so read as any meta message.
  const STOP_FEEDBACK: TranscriptRecord = {
    type: "user",
    isSidechain: false,
    isMeta: true,
    message: { role: "user", content: "Stop hook feedback:\nLint the reply." },
  };

  /** A call raising item `number` of `turn`. */
  const callOf = (turn: string, number: number) => ({
    items: [{ turn, number, summary: `Item ${number}`, kind: "radio", options: [{ letter: "A", name: "Disk" }] }],
  });

  test("reads an answer cut off at its token limit and gone on with as one response, the calls before the cut its own", () => {
    const records = [
      human(FIRST, "go"),
      ofMessage("m1", stoppedFor("tool_use", assistant("", [call(FIRST)]))),
      ofMessage("m2", stoppedFor("max_tokens", assistant("Part one."))),
      GO_ON,
      ofMessage("m3", answered("Part two, with the list.")),
    ];
    const responses = responsesOf(records);
    expect(responses.map((each) => each.texts)).toEqual([["Part one.", "Part two, with the list."], []]);
    expect(answerCall(responses, "Part two, with the list.")?.own).toEqual(itemsOf(call(FIRST)));
  });

  /** A turn whose answer, cut off at its token limit, `between` follows, then a second answer with a call of its own. */
  const cutThen = (between: readonly TranscriptRecord[]) =>
    responsesOf([
      human(FIRST, "go"),
      ofMessage("m1", stoppedFor("tool_use", assistant("", [callOf(FIRST, 1)]))),
      ofMessage("m2", stoppedFor("max_tokens", assistant("First list, item 1."))),
      ...between,
      ofMessage("m3", stoppedFor("tool_use", assistant("", [callOf(FIRST, 2)]))),
      ofMessage("m4", answered("Second list, item 2.")),
    ]);

  test("ends a response at an answer cut off at its token limit where a Stop hook's attachment follows it", () => {
    const responses = cutThen([STOP_HOOK_RAN]);
    expect(answerCall(responses, "First list, item 1.")?.own).toEqual(itemsOf(callOf(FIRST, 1)));
    expect(answerCall(responses, "Second list, item 2.")?.own).toEqual(itemsOf(callOf(FIRST, 2)));
  });

  test("goes on with an answer cut off at its token limit past a meta message of the user's, whatever its text, with no Stop hook's attachment", () => {
    const responses = cutThen([STOP_FEEDBACK]);
    expect(responses.map((each) => each.texts)).toEqual([["First list, item 1.", "Second list, item 2."], []]);
    expect(answerCall(responses, "Second list, item 2.")?.own).toEqual([...itemsOf(callOf(FIRST, 1)), ...itemsOf(callOf(FIRST, 2))]);
  });

  test("ends a response at an answer cut off at its token limit where nothing follows it", () => {
    const records = [human(FIRST, "go"), ofMessage("m1", stoppedFor("max_tokens", assistant("Cut.", [call(FIRST)])))];
    expect(responsesOf(records).map((each) => each.answered)).toEqual([true, false]);
  });

  test("folds a repeated prompt record's responses into the first's, and reads none before any prompt", () => {
    const records = [
      assistant("before any prompt", [call(FIRST)]),
      human(FIRST, "go"),
      assistant("", [call(FIRST)]),
      human(FIRST, "go"),
      answered("The answer."),
    ];
    expect(responsesOf(records)).toEqual([
      { turn: FIRST, answered: true, texts: ["The answer."], items: itemsOf(call(FIRST)) },
      { turn: FIRST, answered: false, texts: [], items: [] },
    ]);
    expect(responsesOf([assistant("x", [call(FIRST)])])).toEqual([]);
  });

  test("reads a transcript's text as its records", () => {
    const records = [human(FIRST, "go"), answered("The answer.", [call(FIRST)])];
    expect(responsesOfText(jsonl(records))).toEqual(responsesOf(records));
  });
});

describe("turnsOf", () => {
  test("a human, peer and task notification prompt each open a turn, its id the prompt id's first 8 characters", () => {
    expect(turnsOf(RECORDS).map((t) => [t.id, t.prompt.owner])).toEqual([
      [FIRST, "user"],
      [SECOND, "peer"],
      [THIRD, "notification"],
    ]);
  });

  test("a reply is its turn's non-sidechain text blocks, blank text and tool results left out", () => {
    const turns = turnsOf(RECORDS);
    expect(turns.map((t) => t.replies)).toEqual([["one", "two"], ["three"], []]);
    expect(turns[0]?.prompt.text).toBe("first prompt\nsecond line");
  });

  test("a turn's Decide items are those its kanban_options calls raised", () => {
    expect(turnsOf(RECORDS).map((t) => t.decide)).toEqual([itemsOf(call(FIRST)), [], []]);
  });

  test("a prompt's report names are read from its text", () => {
    expect(turnsOf(RECORDS)[1]?.prompt.reportNames).toEqual(["a48bb"]);
  });

  test("a turn whose last response answers has a final response: end_turn, stop_sequence or max_tokens", () => {
    const turns = turnsOf(
      ["end_turn", "stop_sequence", "max_tokens"].flatMap((reason) => [
        human(FIRST, "go"),
        stoppedFor("tool_use", assistant("on the way")),
        stoppedFor(reason, assistant("done")),
      ]),
    );

    expect(turns.map((t) => "unanswered" in t)).toEqual([false]);
    expect(
      ["end_turn", "stop_sequence", "max_tokens"].map(
        (reason) => turnsOf([human(FIRST, "go"), stoppedFor(reason, assistant("done"))])[0]?.unanswered,
      ),
    ).toEqual([undefined, undefined, undefined]);
  });

  test("a turn whose last response stopped to call a tool is unanswered, text written on the way included", () => {
    const turns = turnsOf([
      human(FIRST, "go"),
      stoppedFor("end_turn", assistant("done")),
      human(SECOND, "again"),
      stoppedFor("tool_use", assistant("on the way")),
    ]);

    expect(turns.map((t) => t.unanswered)).toEqual([undefined, true]);
    expect(turns[1]?.replies).toEqual(["on the way"]);
  });

  test("a response cut off mid-stream, its record saying no stop reason, then interrupted by the user, leaves its turn unanswered", () => {
    const turns = turnsOf([
      human(FIRST, "go"),
      stoppedFor("tool_use", assistant("on the way")),
      toolResult(),
      assistant("half a sent"),
      interrupted(),
      human(SECOND, "again"),
      stoppedFor("end_turn", assistant("done")),
    ]);

    expect(turns.map((t) => [t.id, t.unanswered])).toEqual([
      [FIRST, true],
      [SECOND, undefined],
    ]);
  });

  test("an Escape while a tool ran leaves its turn unanswered, its last record the tool call", () => {
    const turns = turnsOf([
      human(FIRST, "go"),
      stoppedFor("tool_use", assistant("running it")),
      toolRejected(),
      interrupted(true),
    ]);

    expect(turns.map((t) => [t.replies, t.unanswered])).toEqual([[["running it"], true]]);
  });

  test("an API error, the engine's own synthetic record, leaves its turn unanswered, though its stop reason is stop_sequence", () => {
    const turns = turnsOf([
      human(FIRST, "go"),
      stoppedFor("tool_use", assistant("on the way")),
      toolResult(),
      apiError("API Error: Connection lost mid-response."),
    ]);

    expect(turns.map((t) => t.unanswered)).toEqual([true]);
  });

  test("a refusal, or no assistant record yet, leaves a turn unanswered", () => {
    expect(
      turnsOf([
        human(FIRST, "go"),
        stoppedFor("refusal", assistant("no")),
        human(SECOND, "again"),
      ]).map((t) => t.unanswered),
    ).toEqual([true, true]);
  });

  test("a repeated prompt is answered as its last repeat with an assistant record is", () => {
    expect(
      turnsOf([
        human(FIRST, "go"),
        stoppedFor("tool_use", assistant("on the way")),
        human(FIRST, "go"),
        stoppedFor("end_turn", assistant("done")),
      ]).map((t) => [t.replies, t.unanswered]),
    ).toEqual([[["on the way", "done"], undefined]]);
    expect(
      turnsOf([
        human(FIRST, "go"),
        stoppedFor("end_turn", assistant("done")),
        human(FIRST, "go"),
        stoppedFor("tool_use", assistant("on the way")),
      ]).map((t) => t.unanswered),
    ).toEqual([true]);
  });

  test("a prompt id repeated after a compaction, with no assistant record yet, leaves the turn answered as it was", () => {
    const turns = turnsOf([
      human(FIRST, "go"),
      stoppedFor("end_turn", assistant("done")),
      compactBoundary(),
      compactSummary(FIRST),
      human(FIRST, "go"),
    ]);

    expect(turns.map((t) => [t.id, t.replies, t.unanswered])).toEqual([[FIRST, ["done"], undefined]]);
  });

  test("the messages sent while a turn ran are its messages, in order, whoever sent them", () => {
    const turns = turnsOf([
      human(FIRST, "go"),
      assistant("one"),
      queued("Decide.1.Y"),
      queued("<cross-session-message>x</cross-session-message>", "peer"),
      queued("Decide.2.N"),
      queued("<task-notification>y</task-notification>", "task-notification"),
      queued("/compact", "system"),
    ]);
    expect(turns[0]?.messages.map((m) => [m.owner, m.text])).toEqual([
      ["user", "Decide.1.Y"],
      ["peer", "<cross-session-message>x</cross-session-message>"],
      ["user", "Decide.2.N"],
      ["notification", "<task-notification>y</task-notification>"],
    ]);
  });

  test("a prompt a plugin submitted opens a turn with the text it sent; another system prompt opens none", () => {
    const turns = turnsOf([
      human(FIRST, "go"),
      assistant("one"),
      pluginPrompt(SECOND, "reassess"),
      assistant("two"),
      { ...human(THIRD, "a system prompt"), turnOrigin: "system" },
    ]);
    expect(turns.map((t) => [t.id, t.prompt.owner, t.prompt.text, t.replies])).toEqual([
      [FIRST, "user", "go", ["one"]],
      [SECOND, "this-plugin", "reassess", ["two"]],
    ]);
  });

  test("a draft this plugin's Submit sent as the user opens a turn of its own, with the draft as it is", () => {
    const turns = turnsOf([
      human(FIRST, "go"),
      assistant("one"),
      pluginRow("The terminal is 240 columns wide."),
      submitted(SECOND, "coding-agent-kanban-turns:\n9efb08a1.Decide.1.A\n"),
      assistant("two"),
    ]);
    expect(turns.map((t) => [t.id, t.prompt.owner, t.prompt.text, t.replies])).toEqual([
      [FIRST, "user", "go", ["one"]],
      [SECOND, "this-plugin", "coding-agent-kanban-turns:\n9efb08a1.Decide.1.A\n", ["two"]],
    ]);
  });

  test("another plugin's prompt opens a turn it owns, in its own name or the user's", () => {
    expect(
      turnsOf([otherPluginPrompt(FIRST, "1. A"), submitted(SECOND, "2. B", "other-mod")]).map((t) => [
        t.id,
        t.prompt.owner,
        t.prompt.text,
      ]),
    ).toEqual([
      [FIRST, "other-plugin", "1. A"],
      [SECOND, "other-plugin", "2. B"],
    ]);
  });

  test("a scheduled prompt opens a turn with its stored text, which ends the turn before; a headless one opens none", () => {
    const turns = turnsOf([
      human(FIRST, "go"),
      assistant("one"),
      scheduled(SECOND, "check the deploy"),
      assistant("two", [call(SECOND)]),
      sdkPrompt(THIRD, "a headless prompt"),
      assistant("three"),
      scheduled(THIRD, "check again", "loop_wakeup"),
      assistant("four"),
    ]);
    expect(turns.map((t) => [t.id, t.prompt.owner, t.prompt.text, t.replies, t.decide])).toEqual([
      [FIRST, "user", "go", ["one"], []],
      [SECOND, "scheduled", "check the deploy", ["two", "three"], itemsOf(call(SECOND))],
      [THIRD, "scheduled", "check again", ["four"], []],
    ]);
  });

  test("a prompt with no promptId opens a turn with no id", () => {
    expect(turnsOf([{ ...human(FIRST, "go"), promptId: undefined }]).map((t) => t.id)).toEqual([""]);
  });

  test("a repeated prompt record folds its replies and Decide items into the first", () => {
    const turns = turnsOf([
      human(FIRST, "go"),
      assistant("one"),
      human(SECOND, "x"),
      assistant("two"),
      human(FIRST, "go"),
      assistant("three", [call(FIRST)]),
    ]);
    expect(turns.map((t) => [t.id, t.replies, t.decide.length])).toEqual([
      [FIRST, ["one", "three"], 1],
      [SECOND, ["two"], 0],
    ]);
  });

  test("a repeated prompt record folds the messages sent while it ran into the first", () => {
    const turns = turnsOf([
      human(FIRST, "go"),
      queued("Decide.1.A"),
      human(SECOND, "x"),
      human(FIRST, "go"),
      queued("Decide.2.B"),
      queued("<task-notification>done</task-notification>", "task-notification"),
    ]);
    expect(turns.map((t) => [t.id, t.messages.map((m) => m.text)])).toEqual([
      [FIRST, ["Decide.1.A", "Decide.2.B", "<task-notification>done</task-notification>"]],
      [SECOND, []],
    ]);
  });

  test("the engine's own user records open no turn", () => {
    const turns = turnsOf([
      human(FIRST, "go"),
      assistant("one"),
      engineRow("<system-reminder>\nThe user named this session.\n</system-reminder>", { isMeta: true }),
      skillBody(),
      engineRow(
        "<local-command-caveat>Caveat: the messages below were generated by the user while running local commands.</local-command-caveat>",
        { isMeta: true },
      ),
      engineRow("<bash-input>ls</bash-input>"),
      commandOutput("cccc3333"),
      { ...commandOutput("cccc4444"), message: { role: "user", content: "<bash-stderr>no such file</bash-stderr>" } },
      engineRow("<command-name>/model</command-name>\n<command-message>model</command-message>\n<command-args></command-args>"),
      engineRow("<local-command-stdout>Set model</local-command-stdout>"),
      engineRow("[Request interrupted by user for tool use]"),
      pluginRow("The terminal is 240 columns wide."),
      assistant("two"),
    ]);
    expect(turns.map((t) => [t.id, t.replies])).toEqual([[FIRST, ["one", "two"]]]);
  });
});

describe("the person's events", () => {
  const answered = (item: number, letters: readonly string[], evidence: string, turn: string) => ({
    verb: "resolve",
    item,
    by: "user",
    in: turn,
    args: { outcome: "answered", payload: { letters } },
    evidence,
  });

  test("a turn's events hold the references of its prompt, then of the messages the person sent while it ran, each citing the prompt's id", () => {
    const turns = turnsOf([
      human(FIRST, "go"),
      stoppedFor("end_turn", assistant("one")),
      human(SECOND, "1.B, 2.{A,C}"),
      queued("3 done"),
      stoppedFor("end_turn", assistant("two")),
    ]);
    const evidence = `${SECOND}-0000-4000-8000-000000000000`;

    expect(turns[0]?.events).toBeUndefined();
    expect(turns[1]?.events).toEqual([
      answered(1, ["B"], evidence, SECOND),
      answered(2, ["A", "C"], evidence, SECOND),
      { verb: "resolve", item: 3, by: "user", in: SECOND, args: { outcome: "done" }, evidence },
    ]);
  });

  test("this plugin's Submit is the person's own text, the line naming the plugin left out first", () => {
    const turns = turnsOf([submitted(FIRST, `${PLUGIN}:\n4.A`), pluginPrompt(SECOND, `${PLUGIN}:\n5 skip`)]);

    expect(turns.map((turn) => turn.events?.map((event) => event.item))).toEqual([[4], [5]]);
  });

  test("another plugin's prompt, a peer's, a task's notification, a schedule's and a peer's message hold no event of the person's", () => {
    const turns = turnsOf([
      otherPluginPrompt(FIRST, "1.B"),
      peer(SECOND, "2.B"),
      notification(THIRD, "3.B"),
      scheduled("cccc3333", "4.B"),
      human("dddd4444", "go"),
      queued("5.B", "peer"),
      queued("6.B", "task-notification"),
    ]);

    expect(turns.map((turn) => turn.events)).toEqual([undefined, undefined, undefined, undefined, undefined]);
  });

  test("a prompt of prose holds no event", () => {
    expect(turnsOf([human(FIRST, "12 of the tests fail, so 0f311c94.Decide.3.A,C")])[0]?.events).toBeUndefined();
  });

  test("the person's words alone are one entry, which the fold decides by the item's kind: an answer to a question, a note on a task", () => {
    const turns = turnsOf([human(FIRST, "go"), stoppedFor("end_turn", assistant("one")), human(SECOND, "1: fine\n2: rotated it")]);
    const evidence = `${SECOND}-0000-4000-8000-000000000000`;
    const raised: readonly Entry<ItemShape>[] = [
      {
        verb: "raise",
        by: "agent:main",
        in: FIRST,
        args: { preset: "decision", summary: "Which loader", response: { picks: "one", options: [{ letter: "A", name: "Fast" }] } },
      },
      { verb: "raise", by: "agent:main", in: FIRST, args: { kind: "task", owner: "agent:main", summary: "Rotate the key" } },
    ];
    const board = fold<ItemShape>(SPEC.item, [...raised, ...logOf(turns, undefined)]);

    expect(turns[1]?.events).toEqual([
      { item: 1, by: "user", words: "fine", in: SECOND, evidence },
      { item: 2, by: "user", words: "rotated it", in: SECOND, evidence },
    ]);
    expect(itemAt(board, 1)).toMatchObject({ state: "closed", resolution: { outcome: "answered", payload: { words: "fine" }, by: "user" } });
    expect(itemAt(board, 2)).toMatchObject({ state: "open" });
    expect(notesOf(SPEC.item, board, 2)).toEqual([{ words: "rotated it", by: "user", in: SECOND }]);
  });

  test("words that are exactly a pick answer a question with its letters, and are a note on a task, a bare letter included", () => {
    const turns = turnsOf([human(FIRST, "go"), stoppedFor("end_turn", assistant("one")), human(SECOND, "1: B\n2: A")]);
    const raised: readonly Entry<ItemShape>[] = [
      {
        verb: "raise",
        by: "agent:main",
        in: FIRST,
        args: {
          preset: "decision",
          summary: "Which loader",
          response: { picks: "one", options: [{ letter: "A", name: "Fast" }, { letter: "B", name: "Safe" }] },
        },
      },
      { verb: "raise", by: "agent:main", in: FIRST, args: { kind: "task", owner: "agent:main", summary: "Rotate the key" } },
    ];
    const board = fold<ItemShape>(SPEC.item, [...raised, ...logOf(turns, undefined)]);

    expect(itemAt(board, 1)).toMatchObject({ state: "closed", resolution: { outcome: "answered", payload: { letters: ["B"] } } });
    expect(notesOf(SPEC.item, board, 2)).toEqual([{ words: "A", by: "user", in: SECOND }]);
  });

  test("a message's events come after the prompt's, at the turn's end, the shape giving no place among the agent's", () => {
    const turns = turnsOf([human(FIRST, "1 done"), queued("2 done"), stoppedFor("end_turn", assistant("one"))]);

    expect(turns[0]?.events?.map((event) => event.item)).toEqual([1, 2]);
  });

  test("a prompt the file repeats gives its events once", () => {
    const turns = turnsOf([human(FIRST, "1.B"), stoppedFor("end_turn", assistant("one")), human(FIRST, "1.B")]);

    expect(turns[0]?.events?.map((event) => event.item)).toEqual([1]);
  });
});

describe("the item tool's events", () => {
  const RAISE = { verb: "raise", args: { kind: "task", owner: "agent:main", summary: "Rotate the key" } };
  const AT = "2026-11-16T20:06:50.000Z";
  const called = (id: string, input: unknown, uuid: string) => toolCall(calledAs(PLUGIN, ITEM_TOOL), id, input, uuid);
  const answer = (id: string, isError = false) =>
    isError
      ? { ...toolAnswer(id, "denied"), message: { role: "user", content: [{ tool_use_id: id, type: "tool_result", content: "denied", is_error: true }] } }
      : toolAnswer(id, "#1 Rotate the key");

  test("a call whose result isn't an error gives its events, in order, by the tool's actor, in the turn, at the result's time, citing the call", () => {
    const turns = turnsOf([
      human(FIRST, "go"),
      called("toolu_i1", { events: [RAISE, { verb: "start", item: 1 }] }, "6b2f1c3d-0000-4f9b-8c8d-000000000001"),
      answer("toolu_i1"),
      stoppedFor("end_turn", assistant("one")),
    ]);
    const stamp = { by: SPEC["item-tool"].actor, in: FIRST, at: AT, evidence: "toolu_i1" };

    expect(turns[0]?.events).toEqual([
      { verb: "raise", ...stamp, args: RAISE.args },
      { verb: "start", item: 1, ...stamp },
    ]);
    expect(itemAt(fold<ItemShape>(SPEC.item, logOf(turns, undefined)), 1)).toMatchObject({ state: "active" });
  });

  test("a call whose result is an error, a call with no result yet, a call with no events and a sidechain's call give none", () => {
    const turns = turnsOf([
      human(FIRST, "go"),
      called("toolu_e", { events: [RAISE] }, "6b2f1c3d-0000-4f9b-8c8d-000000000002"),
      answer("toolu_e", true),
      called("toolu_w", { events: [RAISE] }, "6b2f1c3d-0000-4f9b-8c8d-000000000003"),
      called("toolu_b", {}, "6b2f1c3d-0000-4f9b-8c8d-000000000004"),
      answer("toolu_b"),
      sidechain(called("toolu_s", { events: [RAISE] }, "6b2f1c3d-0000-4f9b-8c8d-000000000005")),
      sidechain(answer("toolu_s")),
      stoppedFor("end_turn", assistant("one")),
    ]);

    expect(turns[0]?.events).toBeUndefined();
    expect(turns[0]?.answeredCalls).toEqual(["toolu_e", "toolu_b"]);
  });

  test("names each call whose first result the turn holds, an error's included, once, in the result's turn, and no other tool's", () => {
    const turns = turnsOf([
      human(FIRST, "go"),
      called("toolu_1", { events: [RAISE] }, "6b2f1c3d-0000-4f9b-8c8d-000000000030"),
      toolCall("Bash", "toolu_x", {}, "6b2f1c3d-0000-4f9b-8c8d-000000000031"),
      answer("toolu_x"),
      called("toolu_2", { events: [RAISE] }, "6b2f1c3d-0000-4f9b-8c8d-000000000032"),
      human(SECOND, "and then"),
      answer("toolu_1", true),
      answer("toolu_1"),
      answer("toolu_2"),
    ]);

    expect(turns.map((turn) => turn.answeredCalls)).toEqual([undefined, ["toolu_1", "toolu_2"]]);
  });

  test("an entry of no event's shape is left out, the entries around it stand, and the fold judges those", () => {
    const outside = { verb: "raise", args: { kind: "task", owner: "external:ci", summary: "The nightly build" } };
    const turns = turnsOf([
      human(FIRST, "go"),
      called("toolu_r", { events: [outside, "start", RAISE] }, "6b2f1c3d-0000-4f9b-8c8d-000000000006"),
      answer("toolu_r"),
    ]);
    const stamp = { by: SPEC["item-tool"].actor, in: FIRST, at: AT, evidence: "toolu_r" };

    expect(turns[0]?.events).toEqual([
      { ...outside, ...stamp },
      { ...RAISE, ...stamp },
    ]);
    expect(boardRefused(fold<ItemShape>(SPEC.item, logOf(turns, undefined))).map((refusal) => refusal.reason)).toEqual(["unwatched"]);
  });

  /** A user record holding a result for each call in `ids`, in that order, at `timestamp`. */
  const results = (ids: readonly string[], uuid: string, timestamp = AT): TranscriptRecord => ({
    ...toolAnswer(ids[0] ?? "", "", uuid),
    timestamp,
    message: { role: "user", content: ids.map((id) => ({ tool_use_id: id, type: "tool_result", content: `#${id}` })) },
  });
  /** An assistant record calling the item tool once for each of `calls`, its id and input, in that order. */
  const calledAll = (calls: readonly (readonly [string, unknown])[], uuid: string): TranscriptRecord => ({
    ...toolCall("", "", {}, uuid),
    message: {
      role: "assistant",
      stop_reason: "tool_use",
      content: calls.map(([id, input]) => ({ type: "tool_use", id, name: calledAs(PLUGIN, ITEM_TOOL), input })),
    },
  });
  const START = { verb: "start", item: 1 };
  const verbsOf = (turns: readonly Turn[]): readonly (readonly string[])[] =>
    turns.map((turn) => (turn.events ?? []).flatMap((event) => ("verb" in event ? [`${event.verb}:${event.evidence ?? ""}`] : [])));

  test("two calls in one message give their events in the order their results lie, each citing its own call", () => {
    const turns = turnsOf([
      human(FIRST, "go"),
      calledAll([["toolu_a", { events: [RAISE] }], ["toolu_b", { events: [START] }]], "6b2f1c3d-0000-4f9b-8c8d-000000000010"),
      results(["toolu_a", "toolu_b"], "5a1e0b2c-0000-4e8a-9b7c-000000000010"),
    ]);

    expect(verbsOf(turns)).toEqual([["raise:toolu_a", "start:toolu_b"]]);
  });

  test("a record's results give their events in the order their blocks lie, a question's answer and an item tool call's events alike", () => {
    const asked: TranscriptRecord = {
      ...toolCall("", "", {}, "6b2f1c3d-0000-4f9b-8c8d-000000000020"),
      message: {
        role: "assistant",
        stop_reason: "tool_use",
        content: [
          { type: "tool_use", id: "toolu_q", name: "AskUserQuestion", input: { questions: [{ question: "Which?", options: [] }] } },
          { type: "tool_use", id: "toolu_i", name: calledAs(PLUGIN, ITEM_TOOL), input: { events: [RAISE] } },
        ],
      },
    };
    const uuid = "5a1e0b2c-0000-4e8a-9b7c-000000000020";

    expect(verbsOf(turnsOf([human(FIRST, "go"), asked, results(["toolu_i", "toolu_q"], uuid)]))).toEqual([
      ["raise:toolu_i", `record:${uuid}`],
    ]);
    expect(verbsOf(turnsOf([human(FIRST, "go"), asked, results(["toolu_q", "toolu_i"], uuid)]))).toEqual([
      [`record:${uuid}`, "raise:toolu_i"],
    ]);
  });

  test("results in the reverse order of their calls give events in the results' order, which the fold judges in that order", () => {
    const turns = turnsOf([
      human(FIRST, "go"),
      calledAll([["toolu_a", { events: [START] }], ["toolu_b", { events: [RAISE] }]], "6b2f1c3d-0000-4f9b-8c8d-000000000011"),
      results(["toolu_b"], "5a1e0b2c-0000-4e8a-9b7c-000000000011"),
      results(["toolu_a"], "5a1e0b2c-0000-4e8a-9b7c-000000000012"),
    ]);

    expect(verbsOf(turns)).toEqual([["raise:toolu_b", "start:toolu_a"]]);
    expect(itemAt(fold<ItemShape>(SPEC.item, logOf(turns, undefined)), 1)).toMatchObject({ state: "active" });
  });

  test("a result in a later turn than its call gives its events in the result's turn", () => {
    const turns = turnsOf([
      human(FIRST, "go"),
      called("toolu_l", { events: [RAISE] }, "6b2f1c3d-0000-4f9b-8c8d-000000000012"),
      human(SECOND, "and then"),
      results(["toolu_l"], "5a1e0b2c-0000-4e8a-9b7c-000000000013"),
    ]);

    expect(verbsOf(turns)).toEqual([[], ["raise:toolu_l"]]);
    expect(turns[1]?.events?.[0]).toMatchObject({ in: SECOND });
  });

  test("a result written twice, in two records or twice in one, gives its call's events once, at its first", () => {
    const later = "2026-11-16T20:07:30.000Z";
    const turns = turnsOf([
      human(FIRST, "go"),
      called("toolu_d", { events: [RAISE] }, "6b2f1c3d-0000-4f9b-8c8d-000000000013"),
      results(["toolu_d", "toolu_d"], "5a1e0b2c-0000-4e8a-9b7c-000000000014"),
      results(["toolu_d"], "5a1e0b2c-0000-4e8a-9b7c-000000000015", later),
    ]);

    expect(verbsOf(turns)).toEqual([["raise:toolu_d"]]);
    expect(turns[0]?.events?.[0]).toMatchObject({ at: AT });
  });

  /** A user record holding an error result for each call in `ids`, in that order. */
  const errored = (ids: readonly string[], uuid: string): TranscriptRecord => ({
    ...results(ids, uuid),
    message: { role: "user", content: ids.map((id) => ({ tool_use_id: id, type: "tool_result", content: "interrupted", is_error: true })) },
  });

  test("a first result that is an error gives no events, whatever a later result holds, for an item tool call and a question's answer alike", () => {
    const asked: TranscriptRecord = {
      ...toolCall("", "", {}, "6b2f1c3d-0000-4f9b-8c8d-000000000030"),
      message: {
        role: "assistant",
        stop_reason: "tool_use",
        content: [
          { type: "tool_use", id: "toolu_q", name: "AskUserQuestion", input: { questions: [{ question: "Which?", options: [] }] } },
          { type: "tool_use", id: "toolu_i", name: calledAs(PLUGIN, ITEM_TOOL), input: { events: [RAISE] } },
        ],
      },
    };
    const turns = turnsOf([
      human(FIRST, "go"),
      asked,
      errored(["toolu_q", "toolu_i"], "5a1e0b2c-0000-4e8a-9b7c-000000000030"),
      results(["toolu_q", "toolu_i"], "5a1e0b2c-0000-4e8a-9b7c-000000000031"),
    ]);

    expect(verbsOf(turns)).toEqual([[]]);
    expect(verbsOf(turnsOf([human(FIRST, "go"), asked, results(["toolu_q", "toolu_i"], "5a1e0b2c-0000-4e8a-9b7c-000000000031")]))).toEqual([
      ["record:5a1e0b2c-0000-4e8a-9b7c-000000000031", "raise:toolu_i"],
    ]);
  });

  test("a result that lies in a sidechain gives no events, though its call is the session's own", () => {
    const turns = turnsOf([
      human(FIRST, "go"),
      called("toolu_c", { events: [RAISE] }, "6b2f1c3d-0000-4f9b-8c8d-000000000014"),
      sidechain(results(["toolu_c"], "5a1e0b2c-0000-4e8a-9b7c-000000000016")),
    ]);

    expect(verbsOf(turns)).toEqual([[]]);
  });

  test("another tool's call of the same input gives none, and a model with other names is read by its own actor", () => {
    const filed = { verb: "file", args: { kind: "chore", owner: "bot", summary: "Rotate the key" } };
    const records = [
      human(FIRST, "go"),
      toolCall("Bash", "toolu_x", { events: [RAISE] }, "6b2f1c3d-0000-4f9b-8c8d-000000000007"),
      answer("toolu_x"),
      called("toolu_f", { events: [filed] }, "6b2f1c3d-0000-4f9b-8c8d-000000000008"),
      answer("toolu_f"),
    ];

    expect(turnsOf(records, RENAMED_ITEM, RENAMED_ACTOR)[0]?.events).toEqual([
      { ...filed, by: RENAMED_ACTOR, in: FIRST, at: AT, evidence: "toolu_f" },
    ]);
  });
});

describe("the core on the adapter's turns", () => {
  const decided = (id: string) =>
    assistant("🧠 **Decide:**", [
      {
        items: [1, 2].map((number) => ({
          turn: id,
          number,
          summary: ["Which cache to keep", "Ship the release tonight?"][number - 1],
          kind: "radio",
          options: [{ letter: "A", name: "First" }],
        })),
      },
    ]);

  test("a bare answer after a shell command reaches the reply before the command", () => {
    expect(
      openDecideItems(
        turnsOf([
          human(FIRST, "go"),
          decided(FIRST),
          engineRow("<bash-input>git log</bash-input>"),
          commandOutput(SECOND),
          human(THIRD, "Decide.1.A"),
        ]),
      ).map((item) => item.ref),
    ).toEqual([`${FIRST}.Decide.2`]);
  });

  test("a skill's body, though it reads as answers, answers nothing", () => {
    expect(
      openDecideItems(
        turnsOf([human(FIRST, "go"), decided(FIRST), human(SECOND, "more"), skillBody()]),
      ).map((item) => item.ref),
    ).toEqual([`${FIRST}.Decide.1`, `${FIRST}.Decide.2`]);
  });

  test("a draft this plugin's Submit sent answers the items it names, in a turn of its own", () => {
    const turns = turnsOf([
      human(FIRST, "go"),
      decided(FIRST),
      submitted(SECOND, `coding-agent-kanban-turns:\n${FIRST}.Decide.1.A\n`),
      assistant("On it."),
    ]);
    expect(settlementsOf(turns)).toEqual([
      { ref: `${FIRST}.Decide.1`, how: "answered", turn: SECOND, letters: ["A"], note: "" },
    ]);
  });

  test("a scheduled turn's replies raise Decide items, which are listed", () => {
    expect(
      openDecideItems(turnsOf([scheduled(FIRST, "check the deploy"), decided(FIRST)])).map((item) => item.ref),
    ).toEqual([`${FIRST}.Decide.1`, `${FIRST}.Decide.2`]);
  });

  test("a scheduled prompt's text answers nothing, though it reads as answers, nor reassesses", () => {
    for (const text of [`${FIRST}.Decide.1.A`, "1. A / 2. A", "Decide.1: A", `${FIRST}.Decide.1.A\nreassess`]) {
      const turns = turnsOf([human(FIRST, "go"), decided(FIRST), scheduled(SECOND, text)]);
      expect(settlementsOf(turns)).toEqual([]);
      expect(openDecideItems(turns).map((item) => item.ref)).toEqual([`${FIRST}.Decide.1`, `${FIRST}.Decide.2`]);
      expect(reassessStart(turns)).toBe(0);
    }
  });

  test("a bare answer after a scheduled turn means the scheduled turn's reply, not the one before", () => {
    const turns = turnsOf([
      human(FIRST, "go"),
      decided(FIRST),
      scheduled(SECOND, "check the deploy"),
      assistant("Checked."),
      human(THIRD, "Decide.1.A"),
    ]);
    expect(settlementsOf(turns)).toEqual([]);
    expect(openDecideItems(turns).map((item) => item.ref)).toEqual([`${FIRST}.Decide.1`, `${FIRST}.Decide.2`]);
  });

  test("a Submit ending on reassess reassesses", () => {
    expect(
      reassessStart(turnsOf([human(FIRST, "go"), decided(FIRST), submitted(SECOND, "reassess")])),
    ).toBe(1);
  });
});

describe("the transcript file", () => {
  test("is one record a line, a blank line or a line cut short skipped", () => {
    const text = `${jsonl([human(FIRST, "go"), assistant("one")])}\n${JSON.stringify(human(SECOND, "more")).slice(0, 40)}`;
    expect(recordsOf(text)).toHaveLength(2);
    expect(turnsOfText(text).map((t) => [t.id, t.replies])).toEqual([[FIRST, ["one"]]]);
  });

  test("a line that is no JSON object is skipped", () => {
    expect(recordsOf('[1]\n"x"\nnull\n{"type":"user"}\n')).toEqual([{ type: "user" }]);
  });

  test("lies under the project of the working directory, a worktree's main checkout", () => {
    expect(projectSlug("/Users/a/repo")).toBe("-Users-a-repo");
    expect(projectSlug("/Users/a/repo/.worktrees/branch")).toBe("-Users-a-repo");
    expect(projectSlug("/Users/a/repo/.claude/worktrees/agent-1")).toBe("-Users-a-repo");
    expect(projectSlug("/Users/a/my.repo")).toBe("-Users-a-my-repo");
    expect(transcriptPathFor("/home/a", "/Users/a/repo", "s-1")).toBe(
      "/home/a/.claude/projects/-Users-a-repo/s-1.jsonl",
    );
  });

  test("lies in the projects folder under the home's .claude, or under CLAUDE_CONFIG_DIR where it's set", () => {
    expect(projectsFolder("/home/a")).toBe("/home/a/.claude/projects");
    expect(projectsFolder("/home/a", "")).toBe("/home/a/.claude/projects");
    expect(projectsFolder("/home/a", "/config/claude")).toBe("/config/claude/projects");
  });

  test("of a session lies in the working directory's project where it holds it, else in the one project that does", () => {
    const projects = "/config/claude/projects";

    expect(sessionTranscriptPath(projects, "/Users/a/repo", "s-1", ["-Users-a-repo", "-Users-a-other"])).toBe(
      "/config/claude/projects/-Users-a-repo/s-1.jsonl",
    );
    expect(sessionTranscriptPath(projects, "/Users/a/repo/.worktrees/b", "s-1", ["-Users-a-other"])).toBe(
      "/config/claude/projects/-Users-a-other/s-1.jsonl",
    );
  });

  test("of a session no project holds, or more than one but the working directory's, is the working directory's, to be found missing", () => {
    const projects = "/home/a/.claude/projects";
    const own = "/home/a/.claude/projects/-Users-a-repo/s-1.jsonl";

    expect(sessionTranscriptPath(projects, "/Users/a/repo", "s-1", [])).toBe(own);
    expect(sessionTranscriptPath(projects, "/Users/a/repo", "s-1", ["-x", "-y"])).toBe(own);
  });
});

describe("each turn's times", () => {
  const at = (time: string, record: TranscriptRecord): TranscriptRecord => ({ ...record, timestamp: time });

  test("are its prompt's and its last response's, as the records give them", () => {
    const turns = turnsOf([
      at("2026-11-16T20:00:00.000Z", human(FIRST, "go")),
      at("2026-11-16T20:00:10.000Z", stoppedFor("tool_use", assistant("on the way"))),
      at("2026-11-16T20:00:20.000Z", stoppedFor("end_turn", assistant("done"))),
      at("2026-11-16T20:01:00.000Z", human(SECOND, "more")),
    ]);

    expect(turns.map((t) => [t.id, t.promptedAt, t.answeredAt])).toEqual([
      [FIRST, "2026-11-16T20:00:00.000Z", "2026-11-16T20:00:20.000Z"],
      [SECOND, "2026-11-16T20:01:00.000Z", undefined],
    ]);
  });

  test("are unknown, and left out, where a record gives no time or one that isn't text", () => {
    const { timestamp: _prompt, ...untimed } = human(FIRST, "go");
    const turns = turnsOf([
      untimed,
      at("", stoppedFor("end_turn", assistant("done"))),
      { ...human(SECOND, "more"), timestamp: 7 },
    ]);

    expect(turns.map((t) => Object.hasOwn(t, "promptedAt") || Object.hasOwn(t, "answeredAt"))).toEqual([false, false]);
  });

  test("of a repeated prompt are the first's prompt time and the last answer's", () => {
    const turns = turnsOf([
      at("2026-11-16T20:00:00.000Z", human(FIRST, "go")),
      at("2026-11-16T20:00:20.000Z", stoppedFor("end_turn", assistant("done"))),
      at("2026-11-16T20:05:00.000Z", human(FIRST, "go")),
      at("2026-11-16T20:05:20.000Z", stoppedFor("end_turn", assistant("again"))),
    ]);

    expect(turns.map((t) => [t.promptedAt, t.answeredAt])).toEqual([
      ["2026-11-16T20:00:00.000Z", "2026-11-16T20:05:20.000Z"],
    ]);
  });
});

const GROWING_DECIDE = "🧠 **Decide:**\n▔▔▔▔▔▔▔▔▔▔\n1. **Which cache**\n   🔘 A. **Disk**: x.\n   🔘 B. **Memory**: y.\n";

/** Every kind of record the adapter reads or skips, given a prompt id, a prompt's text and a reply. */
const RECORD_KINDS: readonly ((id: string, text: string, reply: string) => TranscriptRecord)[] = [
  human,
  human,
  peer,
  notification,
  pluginPrompt,
  otherPluginPrompt,
  submitted,
  (id, text) => submitted(id, text, "other-mod"),
  (id, text) => ({ ...submitted(id, text), isSidechain: true }),
  scheduled,
  (id, text) => scheduled(id, text, "loop_wakeup"),
  (id, text) => ({ ...scheduled(id, text), isSidechain: true }),
  sdkPrompt,
  (id, text) => ({ ...human(id, text), promptId: undefined }),
  (id, text) => ({ ...human(id, text), turnOrigin: "system" }),
  (id, text) => ({ ...human(id, text), isSidechain: true }),
  (id, text) => ({ ...peer(id, text), isSidechain: true }),
  (id, text) => ({ ...notification(id, text), isSidechain: true }),
  (id) => compactSummary(id),
  () => engineRow("<system-reminder>x</system-reminder>", { isMeta: true }),
  (_, text) => queued(text),
  (_, text) => queued(text, "peer"),
  (_, text) => queued(text, "task-notification"),
  (_, text) => queued(text, "system"),
  (_, text) => ({ ...queued(text), isSidechain: true }),
  (_, __, reply) => assistant(reply),
  (_, __, reply) => assistant(reply),
  (id, _, reply) => assistant(reply, [call(id)]),
  (_, __, reply) => assistant(reply, [], { isSidechain: true }),
  () => toolResult(),
  () => skillBody(),
  (id) => commandOutput(id),
  (_, text) => pluginRow(text),
];

const recordArb: fc.Arbitrary<TranscriptRecord> = fc
  .tuple(
    fc.constantFrom(FIRST, SECOND, THIRD, "cccc3333", "dddd4444"),
    fc.constantFrom("go", "1. A", "reassess", "<task-notification>\n<task-id>b8</task-id>\n</task-notification>"),
    fc.constantFrom("done", "   ", GROWING_DECIDE, `Prose.\n\n${GROWING_DECIDE}`),
    fc.constantFrom(...RECORD_KINDS),
  )
  .map(([id, text, reply, kind]) => kind(id, text, reply));

/** A turn's parts that only grow as records come: its replies, its Decide items and the messages sent while it ran. */
const grown = (turn: Turn) => ({ replies: turn.replies, decide: turn.decide, messages: turn.messages });

/** Whether every one of `before`'s parts begins `after`'s. */
const begins = (before: ReturnType<typeof grown>, after: ReturnType<typeof grown>): boolean =>
  (Object.keys(before) as (keyof typeof before)[]).every((part) =>
    isDeepStrictEqual(after[part].slice(0, before[part].length), before[part]),
  );

describe("the turns of a transcript as it grows", () => {
  test("are, after every record, the first of the whole transcript's turns, each one's replies, Decide items and messages a beginning of the whole's", () => {
    fc.assert(
      fc.property(fc.array(recordArb, { maxLength: 24 }), (records) => {
        const whole = turnsOf(records);

        records.forEach((_, n) => {
          const sofar = turnsOf(records.slice(0, n + 1));

          expect(whole.slice(0, sofar.length).map((t) => t.id)).toEqual(sofar.map((t) => t.id));
          expect(sofar.filter((turn, at) => !begins(grown(turn), grown(whole[at] as Turn)))).toEqual([]);
        });
      }),
      { seed: 0x6b616e62, numRuns: 400 },
    );
  });

  test("the random records open several turns, raise Decide items, print Decide lists and send messages while a turn runs", () => {
    const turns = fc.sample(fc.array(recordArb, { maxLength: 24 }), { seed: 0x6b616e62, numRuns: 400 }).map((records) => turnsOf(records));

    expect(turns.filter((one) => one.length >= 3).length).toBeGreaterThan(40);
    expect(turns.flat().some((turn) => turn.decide.length > 0)).toBe(true);
    expect(turns.flat().some((turn) => turn.replies.some((reply) => reply.includes("🧠 **Decide:**")))).toBe(true);
    expect(turns.flat().some((turn) => turn.messages.length > 0)).toBe(true);
    expect(new Set(turns.flat().map((turn) => turn.prompt.owner)).size).toBeGreaterThanOrEqual(5);
  });
});
