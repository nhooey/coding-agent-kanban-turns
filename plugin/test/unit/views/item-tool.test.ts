import { describe, test } from "node:test";
import { expect } from "expect";
import fc from "fast-check";

import { acceptedCount, boardItems, boardRefused, itemAt, refusedCount } from "../../../src/items/board.ts";
import type { Entry } from "../../../src/items/board.ts";
import { fold, logOf } from "../../../src/items/fold.ts";
import { categoryOf } from "../../../src/items/predicates.ts";
import { CLOSED, OPEN, classOf } from "../../../src/protocol/item-model.ts";
import { calledAs } from "../../../src/protocol/tools.ts";
import { ITEM_TOOL, declaredBy, steppedOf } from "../../../src/protocol/item-tool.ts";
import { AFTER_COMPACTION, PLUGIN } from "../../../src/protocol/instructions.ts";
import { SPEC } from "../../../src/protocol/spec.ts";
import { turnsOf } from "../../../src/harness/claude-code.ts";
import { inWords } from "../../../src/text/words.ts";
import { renderSettingsOf } from "../../../src/views/render.ts";
import {
  NOTHING_CHANGED,
  NOTHING_OPEN,
  SUBAGENT_TEXT,
  answeredOn,
  boardBefore,
  boardContext,
  callText,
  failedText,
  itemToolAnswer,
  judged,
  keptOf,
  mayDeclare,
  storedOf,
  unwrittenCalls,
} from "../../../src/views/item-tool.ts";
import type { ItemToolView } from "../../../src/views/item-tool.ts";
import type { DeclaredCall, EventOf, ItemShape, StatusRead, Turn } from "../../../types/index.d.ts";
import { SETTINGS } from "../../fixtures/settings.ts";
import { AGENT, TURNS, decision, entryArb, event, eventArb, logArb, task, wildEventArb } from "../../fixtures/events.ts";
import { turnOf } from "../../fixtures/turns.ts";
import { assistant, human, stoppedFor, toolAnswer, toolCall } from "../../fixtures/records.ts";

const MODEL: ItemShape = SPEC.item;
const [FIRST, SECOND] = TURNS;

/** The tool's view of turns: the spec's model, the shipped settings, the statuses and the calls given. */
const viewOf = (turns: readonly Turn[], calls: readonly DeclaredCall[] = [], statuses: readonly StatusRead[] = []): ItemToolView => ({
  model: MODEL,
  settings: renderSettingsOf(SETTINGS),
  texts: SETTINGS["item-tool"],
  turns,
  statuses,
  calls,
});

/** One turn, running, holding `events`, with the item tool's calls `answered` its results were written for. */
const running = (events: readonly Entry<ItemShape>[] = [], answered: readonly string[] = []): readonly Turn[] => [
  turnOf(FIRST, "go", {
    ...(events.length === 0 ? {} : { events: events as Turn["events"] & object }),
    ...(answered.length === 0 ? {} : { answeredCalls: answered }),
  }),
];

const RAISE = { verb: "raise", args: { kind: "task", owner: AGENT, summary: "Rotate the key" } };

/** A call the tool keeps: its id, the running turn, and a raise. */
const kept = (id: string, turn: string = FIRST): DeclaredCall => ({
  evidence: id,
  in: turn,
  events: [{ ...RAISE, by: AGENT, in: turn, evidence: id }],
});

describe("itemToolAnswer", () => {
  test("raises an item and moves it in one call, the result counting and giving the item once, at line density, with its id, and keeps the call", () => {
    const answer = itemToolAnswer(viewOf(running()), { events: [RAISE, { verb: "start", item: 1 }] }, { id: "toolu_1" });

    expect(answer.text.split("\n")).toEqual(["1 item", "◐ ☐ #1 Rotate the key · agent"]);
    expect(answer.call).toEqual({
      evidence: "toolu_1",
      in: FIRST,
      events: [
        { ...RAISE, by: AGENT, in: FIRST, evidence: "toolu_1" },
        { verb: "start", item: 1, by: AGENT, in: FIRST, evidence: "toolu_1" },
      ],
    });
  });

  test("a refused event changes nothing and says why, by its place in the call, and the events around it stand", () => {
    const answer = itemToolAnswer(
      viewOf(running()),
      { events: [RAISE, { verb: "resolve", item: 1, args: { outcome: "answered" } }, { verb: "start", item: 9 }, { verb: "start", item: 1 }] },
      { id: "toolu_1" },
    );

    expect(answer.text.split("\n")).toEqual([
      "1 item, 2 refused",
      "◐ ☐ #1 Rotate the key · agent",
      "refused 2: resolve #1 (no such outcome)",
      "refused 3: start #9 (no such item)",
    ]);
  });

  test("the fold refuses a raise owned outside the session with no watched link, and the reader an entry of no event's shape, by its key, which the call doesn't keep", () => {
    const external = { verb: "raise", args: { kind: "task", owner: "external:ci", summary: "The nightly build" } };
    const answer = itemToolAnswer(
      viewOf(running()),
      { events: [external, { item: 1 }, { verb: "start", item: 1, summary: "x" }, "start"] },
      { id: "toolu_1" },
    );

    expect(answer.text.split("\n")).toEqual([
      "4 refused",
      "refused 1: raise (owned outside the session, with no link a report watches)",
      "refused 2: #1 (not in the right shape: `verb` must be a verb, as text)",
      "refused 3: start #1 (not in the right shape: `summary` isn't a key of an event, which gives `verb`, `item` and `args`)",
      "refused 4: (not in the right shape)",
    ]);
    expect(answer.call).toEqual({
      evidence: "toolu_1",
      in: FIRST,
      events: [{ ...external, by: AGENT, in: FIRST, evidence: "toolu_1" }],
    });
  });

  test("says what was wrong where the spec says: the item's state and the states the verb fires from, the arguments, and the conditions", () => {
    const start = MODEL.events["start"]?.from ?? [];
    const answer = itemToolAnswer(
      viewOf(running([task(AGENT), event("resolve", AGENT, { item: 1, args: { outcome: "done" } })])),
      {
        events: [
          { verb: "start", item: 1 },
          { verb: "note", item: 1, args: { text: "Still red" } },
          { verb: "assume", item: 1 },
        ],
      },
      { id: "toolu_1" },
    );

    expect(answer.text.split("\n")).toEqual([
      "3 refused",
      `refused 1: start #1 (not in this state: #1 is closed, and start fires from ${inWords(start, "or")})`,
      "refused 2: note #1 (not in this state: #1 is closed, and note fires from open or active)",
      "refused 3: assume #1 (not in this state: #1 is closed, and assume fires from open)",
    ]);

    const open = itemToolAnswer(
      viewOf(running([task(AGENT)])),
      { events: [{ verb: "note", item: 1, args: { text: "Still red" } }, { verb: "assume", item: 1 }] },
      { id: "toolu_2" },
    );

    expect(open.text.split("\n")).toEqual([
      "2 refused",
      "refused 1: note #1 (not in the right shape: `text` isn't an argument of note; note needs `words`)",
      "refused 2: assume #1 (a condition is unmet: kind question, has-default; raiser: actor agent)",
    ]);
  });

  test("an edit gives the item's line with its words as edited, under the same id", () => {
    const answer = itemToolAnswer(
      viewOf(running([task(AGENT)])),
      { events: [{ verb: "edit", item: 1, args: { summary: "Run the migration on staging" } }] },
      { id: "toolu_1" },
    );

    expect(answer.text.split("\n")).toEqual(["1 item", "○ ☐ #1 Run the migration on staging · agent"]);
  });

  test("says what was wrong with a refused edit: no words given, none changed, and options a letter can't name as given", () => {
    const fast = { letter: "A", name: "Keep the fast loader" };
    const both = { letter: "C", name: "Keep both loaders" };
    const answer = itemToolAnswer(
      viewOf(running([decision({}, true), task(AGENT)])),
      {
        events: [
          { verb: "edit", item: 1, args: {} },
          { verb: "edit", item: 1, args: { summary: "Which loader to keep" } },
          { verb: "edit", item: 1, args: { options: [fast, { letter: "B", name: "Keep the small loader" }] } },
          { verb: "edit", item: 1, args: { options: [fast, both] } },
          { verb: "edit", item: 1, args: { options: [fast, both, { letter: "B", name: "Keep the safe loader" }] } },
          { verb: "edit", item: 1, args: { options: [both] } },
          { verb: "edit", item: 2, args: { options: [fast] } },
        ],
      },
      { id: "toolu_1" },
    );

    expect(answer.text.split("\n").filter((line) => line.startsWith("refused"))).toEqual([
      "refused 1: edit #1 (not in the right shape: edit needs one of `summary`, `body`, `options` or `default`)",
      "refused 2: edit #1 (not in the right shape: it leaves #1 as it was)",
      "refused 3: edit #1 (not in the right shape: B names another option on #1, so other words take a letter #1 never had)",
      "refused 5: edit #1 (not in the right shape: B is retired on #1, where it named another option)",
      "refused 6: edit #1 (not in the right shape: A is #1's default, so options that leave it out give `default` too, the letter of the default in its place)",
      "refused 7: edit #2 (not in the right shape: #2 has no options)",
    ]);
  });

  test("says what was wrong with a default an edit gives: a letter none of the options has, or a retired one, and accepts one taking the default's place", () => {
    const fast = { letter: "A", name: "Keep the fast loader" };
    const both = { letter: "C", name: "Keep both loaders" };
    const answer = itemToolAnswer(
      viewOf(running([decision({}, true)])),
      {
        events: [
          { verb: "edit", item: 1, args: { options: [fast, both] } },
          { verb: "edit", item: 1, args: { default: "D" } },
          { verb: "edit", item: 1, args: { default: "B" } },
          { verb: "edit", item: 1, args: { options: [both], default: "C" } },
        ],
      },
      { id: "toolu_1" },
    );

    expect(answer.text.split("\n").filter((line) => line.startsWith("refused"))).toEqual([
      "refused 2: edit #1 (not in the right shape: `default` must be the letter of one of the options #1 holds after the edit, and D is none of them)",
      "refused 3: edit #1 (not in the right shape: B is retired on #1, where it named another option)",
    ]);
  });

  test("says why a default an edit gives to a question raised without one is refused", () => {
    const answer = itemToolAnswer(viewOf(running([decision()])), { events: [{ verb: "edit", item: 1, args: { default: "B" } }] }, { id: "toolu_1" });

    expect(answer.text.split("\n").filter((line) => line.startsWith("refused"))).toEqual([
      "refused 1: edit #1 (not in the right shape: #1 was raised with no default, and `default` only moves a default the person was shown)",
    ]);
  });

  test("says which letter a raise or an edit gives that no option takes, and which letters an option takes", () => {
    const fast = { letter: "A", name: "Keep the fast loader" };
    const answer = itemToolAnswer(
      viewOf(running([decision({}, true)])),
      {
        events: [
          {
            verb: "raise",
            args: { preset: "decision", summary: "Which cache", response: { picks: "one", options: [fast, { letter: "b", name: "Keep none" }] } },
          },
          { verb: "edit", item: 1, args: { options: [fast, { letter: "c", name: "Keep both loaders" }] } },
          { verb: "edit", item: 1, args: { default: "b" } },
        ],
      },
      { id: "toolu_1" },
    );

    expect(answer.text.split("\n").filter((line) => line.startsWith("refused"))).toEqual([
      "refused 1: raise (not in the right shape: b is no option's letter: an option takes one capital letter, A to Z)",
      "refused 2: edit #1 (not in the right shape: c is no option's letter: an option takes one capital letter, A to Z)",
      "refused 3: edit #1 (not in the right shape: b is no option's letter: an option takes one capital letter, A to Z)",
    ]);
  });

  test("refuses an input of any other shape whole, by the key it's wrong at, with no place in the call", () => {
    const answerOf = (input: unknown) => itemToolAnswer(viewOf(running()), input, { id: "toolu_1" });

    expect(answerOf({ events: "raise" })).toEqual({ text: "1 refused\nrefused: not in the right shape: `events` isn't a list" });
    expect(answerOf(RAISE).text).toBe(
      "1 refused\nrefused: not in the right shape: `verb` isn't a key of the call's input, which gives its events in `events`",
    );
  });

  test("a call none of whose entries is an event keeps no call", () => {
    expect(itemToolAnswer(viewOf(running()), { events: [{ item: 1 }, 7] }, { id: "toolu_1" }).call).toBeUndefined();
  });

  test("a call with no events gives the board: how many are open, then every item not closed, grouped by its owner's class, in the model's order", () => {
    const turns = running([
      task("user"),
      task(AGENT, { summary: "Rotate the key" }),
      task(AGENT, { summary: "Drop the old loader" }),
      { verb: "resolve", item: 3, by: AGENT, in: FIRST, args: { outcome: "done" } },
    ]);

    expect(itemToolAnswer(viewOf(turns), {}, { id: "toolu_1" })).toEqual({
      text: ["2 open", "you", "  ○ ☐ #1 Run the migration · you", "agent", "  ○ ☐ #2 Rotate the key · agent"].join("\n"),
    });
    expect(itemToolAnswer(viewOf(turns), { events: [] }, { id: "toolu_1" }).text).toContain("agent\n");
    expect(itemToolAnswer(viewOf(running()), {}, { id: "toolu_1" }).text).toBe(NOTHING_OPEN);
  });

  test("a call none of whose events acts on an item, and none refused, says nothing changed", () => {
    expect(callText(viewOf(running()), fold(MODEL, []), [{ accepted: [] }])).toBe(NOTHING_CHANGED);
  });

  test("denies a subagent's call, and one while no turn runs, with the settings' words, keeping neither", () => {
    expect(itemToolAnswer(viewOf(running()), { events: [RAISE] }, { id: "toolu_1", agentId: "a1" })).toEqual({
      text: SUBAGENT_TEXT,
      deny: true,
    });
    expect(itemToolAnswer(viewOf([]), { events: [RAISE] }, { id: "toolu_1" })).toEqual({
      text: SETTINGS["item-tool"]["no-turn"],
      deny: true,
    });
    expect(itemToolAnswer({ ...viewOf([]), texts: { "no-turn": "No turn." } }, {}, { id: "toolu_1" }).text).toBe("No turn.");
  });

  test("steps the events onto the statuses read live, as the pane merges them", () => {
    const pull = "github:o/r#1";
    const review = event("raise", AGENT, { args: { preset: "review", summary: "Review it", links: [{ rel: "about", to: pull }] } });
    const merged: StatusRead = { target: pull, by: "external:github", status: "merged", word: "MERGED", in: FIRST };
    const note = { events: [{ verb: "note", item: 1, args: { words: "Looks fine" } }] };

    expect(itemAt(boardBefore(viewOf(running([review]), [], [merged])), 1)?.state).toBe("closed");
    expect(itemToolAnswer(viewOf(running([review]), [], [merged]), note, { id: "toolu_1" }).text).toContain("refused 1: note #1 (not in this state");
    expect(itemToolAnswer(viewOf(running([review])), note, { id: "toolu_1" }).text).toBe("1 item\n○ 🔍 #1 Review it · you · about github:o/r#1");
  });
});

describe("mayDeclare", () => {
  test("lets the main conversation's calls declare, and no subagent's", () => {
    expect([mayDeclare({}), mayDeclare({ agentId: "a1" })]).toEqual([true, false]);
  });
});

describe("a kept call as the state stores it", () => {
  test("holds its events as JSON text, and reads back as the call it was", () => {
    const call = kept("toolu_1");
    const stored = storedOf(call);

    expect(typeof stored.events).toBe("string");
    expect(keptOf(stored)).toEqual(call);
    expect(keptOf(storedOf({ ...call, events: [] }))).toEqual({ ...call, events: [] });
  });

  test("reads text that holds no list as no events, and leaves out an entry that is no event", () => {
    expect(keptOf({ evidence: "toolu_1", in: FIRST, events: "not json" }).events).toEqual([]);
    expect(keptOf({ evidence: "toolu_1", in: FIRST, events: "{}" }).events).toEqual([]);
    expect(keptOf({ evidence: "toolu_1", in: FIRST, events: JSON.stringify([7, { verb: "start" }, ...kept("toolu_1").events]) }).events).toEqual(
      kept("toolu_1").events,
    );
  });

  test("reads back every call the tool keeps as it was, through a property", () => {
    fc.assert(
      fc.property(fc.array(eventArb(MODEL), { maxLength: 6 }), (events) => {
        const call = { evidence: "toolu_p", in: FIRST, events };

        expect(keptOf(storedOf(call))).toEqual(JSON.parse(JSON.stringify(call)));
      }),
      { numRuns: 60 },
    );
  });
});

describe("failedText", () => {
  test("says the tool failed before it answered, why, and that nothing was declared", () => {
    expect(failedText("the transcript couldn't be read")).toBe(
      "The item tool failed before it answered (the transcript couldn't be read), so nothing was declared; call it again.",
    );
  });
});

describe("the board after a compaction", () => {
  test("is the board a call with no events gives, after the line saying why, the calls not yet written among it", () => {
    const turns = running([task("user"), task(AGENT, { summary: "Rotate the key" })]);
    const call = { evidence: "toolu_1", in: FIRST, events: [{ ...RAISE, by: AGENT, in: FIRST, evidence: "toolu_1" }] };

    expect(boardContext(viewOf(turns), true)).toBe(
      [AFTER_COMPACTION, "2 open", "you", "  ○ ☐ #1 Run the migration · you", "agent", "  ○ ☐ #2 Rotate the key · agent"].join("\n"),
    );
    expect(boardContext(viewOf(turns, [call]), true)).toContain("3 open\n");
    expect(boardContext(viewOf(turns, [call]), true)).toContain("  ○ ☐ #3 Rotate the key · agent");
    expect(boardContext(viewOf(running([task("user")], ["toolu_1"]), [call]), true)).not.toContain("Rotate the key");
  });

  test("is nothing where no item is open", () => {
    expect(boardContext(viewOf(running([task(AGENT)])), true)).not.toBe("");
    expect(boardContext(viewOf(running()), true)).toBe("");
    expect(
      boardContext(viewOf(running([task(AGENT), { verb: "resolve", item: 1, by: AGENT, in: FIRST, args: { outcome: "done" } }])), true),
    ).toBe("");
  });

  test("between turns, is what the next turn's call with no events gives: every turn's end in the log, and no call kept stepped", () => {
    const ended = [turnOf(FIRST, "reassess", { events: [task(AGENT), event("reassess", "user")] as Turn["events"] & object })];
    const next = [...ended, turnOf(SECOND, "and then")];
    const call = { evidence: "toolu_1", in: FIRST, events: [{ ...RAISE, by: AGENT, in: FIRST, evidence: "toolu_1" }] };
    const between = boardContext(viewOf(ended, [call]), false);
    const { calls: _, ...view } = viewOf(next);
    const called = answeredOn(view, {}, { id: "toolu_2" })([call]).answer.text;

    expect(boardContext(viewOf(ended, [call]), true)).toContain("2 open\n");
    expect(called).toBe(NOTHING_OPEN);
    expect(between).toBe("");
  });

  test("between turns, lists the items open as the next turn's call with no events does", () => {
    const ended = [turnOf(FIRST, "go", { events: [task(AGENT), task("user")] as Turn["events"] & object })];
    const { calls: _, ...view } = viewOf([...ended, turnOf(SECOND, "and then")]);

    expect(boardContext(viewOf(ended), false)).toBe(`${AFTER_COMPACTION}\n${answeredOn(view, {}, { id: "toolu_2" })([]).answer.text}`);
  });
});

describe("the board a call is stepped onto", () => {
  const CALL = kept("toolu_1");

  test("holds an earlier call's events while the transcript lacks its result, so a second call of one response sees the first's", () => {
    const answer = itemToolAnswer(viewOf(running(), [CALL]), { events: [{ verb: "start", item: 1 }] }, { id: "toolu_2" });

    expect(answer.text).toBe("1 item\n◐ ☐ #1 Rotate the key · agent");
  });

  test("steps a kept call no more once the turns hold its result, an error's included, or the log cites it, or its turn has ended", () => {
    expect(unwrittenCalls([CALL], running())).toEqual([CALL]);
    expect(unwrittenCalls([CALL], running(CALL.events))).toEqual([]);
    expect(unwrittenCalls([CALL], running([], ["toolu_1"]))).toEqual([]);
    expect(unwrittenCalls([CALL], [...running(), turnOf(SECOND, "and then")])).toEqual([]);
    expect(unwrittenCalls([kept("toolu_0", "ffff0000")], running())).toEqual([]);
    expect(boardItems(boardBefore(viewOf(running(CALL.events), [CALL])))).toHaveLength(1);
  });

  test("a call whose result is an error, though the tool answered it, gives no item to the next call", () => {
    const tool = calledAs(PLUGIN, ITEM_TOOL);
    const records = [
      human(FIRST, "go"),
      toolCall(tool, "toolu_1", { events: [RAISE] }, "6b2f1c3d-0000-4f9b-8c8d-000000000001"),
      {
        ...toolAnswer("toolu_1", "denied"),
        message: { role: "user", content: [{ tool_use_id: "toolu_1", type: "tool_result", content: "denied", is_error: true }] },
      },
    ];
    const answer = itemToolAnswer(viewOf(turnsOf(records), [CALL]), { events: [RAISE] }, { id: "toolu_2" });

    expect(answer.text).toBe("1 item\n○ ☐ #1 Rotate the key · agent");
  });

  test("a call answered as a step of the kept calls is stepped onto theirs, and keeps the running turn's calls, then itself", () => {
    const { calls: _, ...view } = viewOf(running());
    const first = answeredOn(view, { events: [RAISE] }, { id: "toolu_1" })([]);
    const second = answeredOn(view, { events: [RAISE] }, { id: "toolu_2" })(first.calls);
    const other = kept("toolu_0", "ffff0000");

    expect([first.answer.text, second.answer.text]).toEqual(["1 item\n○ ☐ #1 Rotate the key · agent", "1 item\n○ ☐ #2 Rotate the key · agent"]);
    expect(second.calls.map((call) => call.evidence)).toEqual(["toolu_1", "toolu_2"]);
    expect(answeredOn(view, {}, { id: "toolu_3" })([other, ...second.calls])).toEqual({
      answer: { text: ["2 open", "agent", "  ○ ☐ #1 Rotate the key · agent", "  ○ ☐ #2 Rotate the key · agent"].join("\n") },
      calls: second.calls,
    });
  });

  test("keeps no call of an ended turn, so a call interrupted, or one whose result is never written, steps nothing in the next turn", () => {
    const { calls: _, ...view } = viewOf([...running(), turnOf(SECOND, "and then")]);
    const next = answeredOn(view, { events: [RAISE] }, { id: "toolu_2" })([CALL]);

    expect(next.answer.text).toBe("1 item\n○ ☐ #1 Rotate the key · agent");
    expect(next.calls.map((call) => call.evidence)).toEqual(["toolu_2"]);
  });

  test("a call passed on twice is stepped once: the call kept of its id is dropped before it's answered again", () => {
    const { calls: _, ...view } = viewOf(running());
    const once = answeredOn(view, { events: [RAISE] }, { id: "toolu_1" })([]);
    const twice = answeredOn(view, { events: [RAISE] }, { id: "toolu_1" })(once.calls);

    expect(twice.answer.text).toBe(once.answer.text);
    expect(twice.calls).toEqual(once.calls);
  });

  test("a call denied keeps the running turn's calls as they were", () => {
    const { calls: _, ...view } = viewOf(running());

    expect(answeredOn(view, { events: [RAISE] }, { id: "toolu_2", agentId: "a1" })([CALL]).calls).toEqual([CALL]);
  });

  test("never holds the call's own events: the transcript holds a call's events only once its result is written", () => {
    const tool = calledAs(PLUGIN, ITEM_TOOL);
    const before = [human(FIRST, "go"), toolCall(tool, "toolu_1", { events: [RAISE] }, "6b2f1c3d-0000-4f9b-8c8d-000000000001")];
    const turns = turnsOf(before);
    const answer = itemToolAnswer(viewOf(turns), { events: [RAISE] }, { id: "toolu_1" });

    expect(boardItems(boardBefore(viewOf(turns)))).toEqual([]);
    expect(answer.text).toBe("1 item\n○ ☐ #1 Rotate the key · agent");

    const after = turnsOf([...before, toolAnswer("toolu_1", answer.text), stoppedFor("end_turn", assistant("done"))]);
    expect(boardItems(boardBefore(viewOf(after, answer.call === undefined ? [] : [answer.call])))).toHaveLength(1);
  });
});

/** An event as a call gives it: its verb, item and arguments alone. */
const entryOf = ({ verb, item, args }: EventOf): Readonly<Record<string, unknown>> => ({
  verb,
  ...(item === undefined ? {} : { item }),
  ...(args === undefined ? {} : { args }),
});

describe("the tool's verdicts", () => {
  test("are step's: each event of a call is accepted or refused, for the same reason, as the log folded with it would", () => {
    fc.assert(
      fc.property(logArb(MODEL), fc.array(eventArb(MODEL), { maxLength: 8 }), (log, events) => {
        const before = fold(MODEL, log);
        const entries = declaredBy({ events: events.map(entryOf) }, { by: AGENT, in: SECOND, evidence: "toolu_p" });
        const after = fold(MODEL, [...log, ...steppedOf(entries)]);
        const { board, verdicts } = judged(MODEL, before, entries);

        expect(verdicts.flatMap((verdict) => ("refused" in verdict ? [verdict.refused] : []))).toEqual(
          boardRefused(after, refusedCount(before)).map((refusal) => refusal.reason),
        );
        expect(acceptedCount(board)).toBe(acceptedCount(after));
        expect(boardItems(board)).toEqual(boardItems(after));
      }),
    );
  });

  test("count on the board every item not closed, each listed under its owner's class, whatever the log, wild events included", () => {
    fc.assert(
      fc.property(fc.array(fc.oneof(entryArb(MODEL), wildEventArb(MODEL)), { maxLength: 40 }), (log) => {
        const view = viewOf(running(log.filter((entry) => !("ended" in entry))));
        const open = boardItems(boardBefore(view)).filter((item) => categoryOf(MODEL, item.state) !== CLOSED);
        const [head = "", ...lines] = itemToolAnswer(view, {}, { id: "toolu_b" }).text.split("\n");

        expect(open.every((item) => typeof item.owner === "string" && MODEL.actors.includes(classOf(item.owner)))).toBe(true);
        expect(open.length === 0 ? [head, lines] : [head, lines.filter((line) => line.startsWith("  ")).length]).toEqual(
          open.length === 0 ? [NOTHING_OPEN, []] : [`${open.length} ${OPEN}`, open.length],
        );
      }),
    );
  });

  test("leave out none of the log's own: the board before a call is the log's, folded", () => {
    fc.assert(
      fc.property(logArb(MODEL), (log) => {
        const turns: readonly Turn[] = [turnOf(FIRST, "go", { events: log.filter((entry) => !("ended" in entry)) as Turn["events"] & object })];

        expect(boardItems(boardBefore(viewOf(turns)))).toEqual(boardItems(fold(MODEL, logOf(turns, FIRST))));
      }),
    );
  });

  test("answered from the calls kept are those the transcript's records give once each result is written, in the order the calls were answered", () => {
    fc.assert(
      fc.property(
        logArb(MODEL),
        fc.array(
          fc.record({
            events: fc.array(eventArb(MODEL), { maxLength: 4 }),
            extra: fc.constantFrom<Readonly<Record<string, unknown>>>({}, { requestMeta: {} }, { tool: "x" }, { other: 1 }),
          }),
          { minLength: 1, maxLength: 4 },
        ),
        (log, calls) => {
          const base = log.filter((entry) => !("ended" in entry));
          const inputs = calls.map(({ events, extra }) => ({ events: events.map(entryOf), ...extra }));
          const ids = inputs.map((_, n) => `toolu_${n}`);
          const { calls: _, ...view } = viewOf(running(base));
          const fromKept = inputs.reduce<Readonly<{ texts: readonly string[]; calls: readonly DeclaredCall[] }>>(
            (sofar, input, n) => {
              const event = { ...input, tool: calledAs(PLUGIN, ITEM_TOOL), tool_use_id: ids[n] ?? "" };
              const next = answeredOn(view, event, { id: ids[n] ?? "" })(sofar.calls);

              return { texts: [...sofar.texts, next.answer.text], calls: next.calls };
            },
            { texts: [], calls: [] },
          );
          const fromLog = inputs.map((input, n) => {
            const written = inputs.slice(0, n).flatMap((each, k) => [
              toolCall(calledAs(PLUGIN, ITEM_TOOL), ids[k] ?? "", each, `6b2f1c3d-0000-4f9b-8c8d-${String(k).padStart(12, "0")}`),
              toolAnswer(ids[k] ?? "", fromKept.texts[k] ?? "", `5a1e0b2c-0000-4e8a-9b7c-${String(k).padStart(12, "0")}`),
            ]);
            const turns = turnsOf([human(FIRST, "go"), ...written]).map((turn) => ({
              ...turn,
              events: [...(base as Turn["events"] & object), ...(turn.events ?? [])],
            }));

            return itemToolAnswer(viewOf(turns), input, { id: ids[n] ?? "" }).text;
          });

          expect(fromKept.texts).toEqual(fromLog);
        },
      ),
      { numRuns: 60 },
    );
  });

  test("a call whose input holds an envelope's key is read alike by the tool and the transcript, so the next raise takes the next id", () => {
    const { calls: _, ...view } = viewOf(running());
    const input = { events: [RAISE], requestMeta: {} };
    const first = answeredOn(view, { ...input, tool: calledAs(PLUGIN, ITEM_TOOL), tool_use_id: "toolu_1" }, { id: "toolu_1" })([]);
    const records = [
      human(FIRST, "go"),
      toolCall(calledAs(PLUGIN, ITEM_TOOL), "toolu_1", input, "6b2f1c3d-0000-4f9b-8c8d-000000000001"),
      toolAnswer("toolu_1", first.answer.text, "5a1e0b2c-0000-4e8a-9b7c-000000000001"),
    ];

    expect(first.answer.text).toBe("1 item\n○ ☐ #1 Rotate the key · agent");
    expect(itemToolAnswer(viewOf(turnsOf(records), first.calls), { events: [RAISE] }, { id: "toolu_2" }).text).toBe(
      "1 item\n○ ☐ #2 Rotate the key · agent",
    );
  });

  test("keep no call of a turn but the running one", () => {
    fc.assert(
      fc.property(
        fc.array(fc.constantFrom(...TURNS), { maxLength: 4 }),
        fc.array(fc.record({ in: fc.constantFrom(...TURNS, "ffff0000"), id: fc.constantFrom("toolu_1", "toolu_2", "toolu_3") }), { maxLength: 6 }),
        fc.constantFrom("toolu_1", "toolu_4"),
        (order, held, id) => {
          const turns = [...new Set(order)].map((turn) => turnOf(turn, "go"));
          const { calls: _, ...view } = viewOf(turns);
          const after = answeredOn(view, { events: [RAISE] }, { id })(held.map((call) => kept(call.id, call.in)));

          expect(after.calls.every((call) => call.in === turns.at(-1)?.id)).toBe(true);
          expect(after.calls.filter((call) => call.evidence === id).length).toBeLessThanOrEqual(1);
        },
      ),
    );
  });
});
