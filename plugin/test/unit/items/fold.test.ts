import { describe, test } from "node:test";
import { expect } from "expect";

import { boardAccepted, boardItems, boardRefused, emptyBoard } from "../../../src/items/board.ts";
import type { Entry } from "../../../src/items/board.ts";
import { fold, foldOnto, logOf, project, queued, step } from "../../../src/items/fold.ts";
import { notesOf } from "../../../src/items/derived.ts";
import { headOf } from "../../../src/items/links.ts";
import { requiredArgs } from "../../../src/protocol/primitives.ts";
import { SPEC } from "../../../src/protocol/spec.ts";
import type { EventOf, ItemShape, ItemWords, Json, Turn } from "../../../types/index.d.ts";
import { plainBoard } from "../../fixtures/boards.ts";
import { AGENT, TURNS, decision, event, task } from "../../fixtures/events.ts";
import { RENAMED_ITEM } from "../../fixtures/item-spec.ts";

const MODEL = SPEC.item;

const folded = (log: readonly Entry[]) => fold(MODEL, log);

/** The reasons the fold refused a log's events with, in order. */
const reasons = (log: readonly Entry[]): readonly string[] =>
  boardRefused(folded(log)).map((refusal) => refusal.reason);

const itemOf = (log: readonly Entry[], id: number) =>
  boardItems(folded(log)).find((item) => item.id === id);

const [FIRST, SECOND, THIRD] = TURNS;

describe("step", () => {
  test("takes a raise's item, as the next ordinal, with its fields, open, raised by its actor in its turn", () => {
    expect(boardItems(step(MODEL, emptyBoard(), task()))).toEqual([
      {
        id: 1,
        kind: "task",
        summary: "Run the migration",
        "raised-by": AGENT,
        "raised-in": FIRST,
        owner: AGENT,
        state: "open",
        links: [],
      },
    ]);
  });

  test("gives a preset's item its kind and its defaults, under the fields the raise gives", () => {
    const [item] = boardItems(step(MODEL, emptyBoard(), decision()));

    expect(item).toMatchObject({ kind: "question", preset: "decision", owner: "user", state: "open" });
    expect(boardItems(step(MODEL, emptyBoard(), decision({ owner: AGENT })))[0]?.owner).toBe(AGENT);
  });

  test("leaves the items as they were on a refusal, and lists the event with why", () => {
    const shout = event("shout", AGENT);
    const board = step(MODEL, folded([task()]), shout);

    expect(boardItems(board)).toEqual(boardItems(folded([task()])));
    expect(boardRefused(board)).toEqual([{ event: shout, reason: "verb" }]);
  });
});

describe("the fold's refusals", () => {
  test("an argument or a field named as an object's own property, `constructor` or `__proto__`, which no rule or field names", () => {
    const named = (name: string): Readonly<Record<string, Json>> => JSON.parse(`{"${name}": "x"}`) as Readonly<Record<string, Json>>;

    expect(
      ["constructor", "__proto__", "toString"].flatMap((name) =>
        reasons([
          task(AGENT, named(name)),
          task(),
          event("resolve", AGENT, { item: 1, args: { outcome: "done", ...named(name) } }),
          event("note", AGENT, { item: 1, args: { words: "seen", ...named(name) } }),
        ]),
      ),
    ).toEqual(["payload", "payload", "payload", "payload", "payload", "payload", "payload", "payload", "payload"]);
  });

  test("a link, or a raise's links, whose relation an object's prototype holds, `constructor`, `__proto__` or `toString`, which no relation names", () => {
    expect(
      ["constructor", "__proto__", "toString"].flatMap((rel) =>
        reasons([
          task(),
          event("link", AGENT, { item: 1, args: { link: { rel, to: "shell:b1" } } }),
          event("link", AGENT, { item: 1, args: { link: { rel, to: "item:1" } } }),
          task(AGENT, { links: [{ rel, to: "item:1" }] }),
        ]),
      ),
    ).toEqual(Array.from({ length: 9 }, () => "payload"));
  });

  test("a verb the table doesn't hold", () => {
    expect(reasons([event("shout", AGENT)])).toEqual(["verb"]);
  });

  test("a verb an object's prototype holds, `constructor`, `__proto__` or `toString`, which the table doesn't", () => {
    expect(
      ["constructor", "__proto__", "toString", "hasOwnProperty"].flatMap((verb) =>
        reasons([task(), event(verb, AGENT, { item: 1 }), event(verb, AGENT)]),
      ),
    ).toEqual(Array.from({ length: 8 }, () => "verb"));
  });

  test("no such item, for the event's own item and for one its arguments name", () => {
    expect(reasons([event("start", AGENT, { item: 1 })])).toEqual(["item"]);
    expect(reasons([decision({ supersedes: [3] })])).toEqual(["item"]);
  });

  test("a state the verb doesn't fire from", () => {
    expect(reasons([task(), event("pause", AGENT, { item: 1 })])).toEqual(["state"]);
    expect(
      reasons([
        task(),
        event("resolve", AGENT, { item: 1, args: { outcome: "done" } }),
        event("start", AGENT, { item: 1 }),
      ]),
    ).toEqual(["state"]);
  });

  test("an actor without the role", () => {
    expect(
      reasons([task(), event("resolve", "agent:other", { item: 1, args: { outcome: "done" } })]),
    ).toEqual(["role"]);
    expect(reasons([task(), event("reassess", AGENT)])).toEqual(["role"]);
  });

  test("a condition unmet: the person's resolve as failed, and the raiser's done with nothing cited", () => {
    expect(
      reasons([
        task("user"),
        event("resolve", "user", { item: 1, args: { outcome: "failed", payload: "it broke" } }),
      ]),
    ).toEqual(["condition"]);
    expect(
      reasons([task("user"), event("resolve", AGENT, { item: 1, args: { outcome: "done" } })]),
    ).toEqual(["condition"]);
  });

  test("an outcome the kind doesn't have", () => {
    expect(
      reasons([decision(), event("resolve", "user", { item: 1, args: { outcome: "done" } })]),
    ).toEqual(["outcome"]);
  });

  test("a payload of the wrong shape: an answer of letters and another key, or a letter twice, even letters the question can't take, an argument the verb doesn't take, a raise with no kind", () => {
    expect(
      reasons([
        decision(),
        event("resolve", "user", { item: 1, args: { outcome: "answered", payload: { letters: ["C"], colour: "blue" } } }),
        event("resolve", "user", { item: 1, args: { outcome: "answered", payload: { letters: ["A", "A"] } } }),
      ]),
    ).toEqual(["payload", "payload"]);
    expect(reasons([task(), event("start", AGENT, { item: 1, args: { colour: "blue" } })])).toEqual([
      "payload",
    ]);
    expect(reasons([event("raise", AGENT, { args: { owner: AGENT } })])).toEqual(["payload"]);
  });

  test("a link that would close a cycle", () => {
    expect(
      reasons([
        task(),
        task(),
        event("link", AGENT, { item: 1, args: { link: { rel: "blocked-by", to: "item:2" } } }),
        event("link", AGENT, { item: 2, args: { link: { rel: "blocked-by", to: "item:1" } } }),
      ]),
    ).toEqual(["cycle"]);
    expect(
      reasons([
        task(),
        event("link", AGENT, { item: 1, args: { link: { rel: "blocked-by", to: "item:1" } } }),
      ]),
    ).toEqual(["cycle"]);
  });
});

describe("ids", () => {
  test("a refused raise takes none, and each accepted one the next ordinal", () => {
    const board = folded([event("raise", AGENT, { args: {} }), task(), decision()]);

    expect(boardItems(board).map((item) => item.id)).toEqual([1, 2]);
    expect(boardRefused(board)).toHaveLength(1);
  });
});

describe("supersedes", () => {
  const changed = decision({
    supersedes: [1],
    response: { picks: "one", options: [{ letter: "A", name: "Keep both loaders" }] },
  });

  test("closes each item it names as superseded, its payload the newer item", () => {
    const board = folded([decision(), changed]);

    expect(boardItems(board)[0]).toMatchObject({
      state: "closed",
      resolution: { outcome: "superseded", payload: 2, by: AGENT, in: FIRST },
    });
    expect(boardItems(board)[1]?.links).toEqual([{ rel: "supersedes", to: "item:1" }]);
  });

  test("names only an earlier item that's still open", () => {
    expect(reasons([decision({ supersedes: [1] })])).toEqual(["item"]);
    expect(reasons([decision(), changed, decision({ supersedes: [1] })])).toEqual(["state"]);
  });

  test("an answer to a superseded question is refused with its head's id, where the head's options differ", () => {
    const answer = event("resolve", "user", {
      item: 1,
      in: SECOND,
      args: { outcome: "answered", payload: { letters: ["A"] } },
    });
    const board = folded([decision(), changed, answer]);

    expect(boardRefused(board)).toEqual([{ event: answer, reason: "superseded", head: 2 }]);
    expect(boardItems(board)[1]?.state).toBe("open");
  });

  test("the person's note on a superseded question goes on to its head by the same redirect, where the two hold the same options, and is refused as superseded with the head's id where they differ", () => {
    const note = event("note", "user", { item: 1, in: SECOND, args: { words: "how would B work?" } });
    const same = folded([decision(), decision({ supersedes: [1] }), note]);
    const differing = folded([decision(), changed, note]);

    expect([boardRefused(same), boardAccepted(same).at(-1)?.item, notesOf(MODEL, same, 2), boardItems(same)[1]?.state]).toEqual([
      [],
      2,
      [{ words: "how would B work?", by: "user", in: SECOND }],
      "open",
    ]);
    expect([boardRefused(differing), boardItems(differing)[1]?.state]).toEqual([[{ event: note, reason: "superseded", head: 2 }], "open"]);
  });

  test("an answer to a superseded question the head can't take is refused naming the head, as option or picks, the head left open", () => {
    const answered = (letters: readonly string[]) => event("resolve", "user", { item: 1, in: SECOND, args: { outcome: "answered", payload: { letters } } });
    const board = folded([decision(), decision({ supersedes: [1] }), answered(["C"]), answered(["A", "B"])]);

    expect([boardRefused(board).map(({ reason, head }) => ({ reason, head })), boardItems(board)[1]?.state]).toEqual([
      [
        { reason: "option", head: 2 },
        { reason: "picks", head: 2 },
      ],
      "open",
    ]);
  });

  test("an answer to a question superseded twice over that the chain's head can't take is refused naming the chain's head", () => {
    const answer = event("resolve", "user", { item: 1, in: SECOND, args: { outcome: "answered", payload: { letters: ["C"] } } });
    const board = folded([decision(), decision({ supersedes: [1] }), decision({ supersedes: [2] }), answer]);

    expect([boardRefused(board), boardItems(board)[2]?.state]).toEqual([[{ event: answer, reason: "option", head: 3 }], "open"]);
  });

  test("an answer to a superseded question applies to its head, where the options are letter for letter the same", () => {
    const answer = event("resolve", "user", {
      item: 1,
      in: SECOND,
      args: { outcome: "answered", payload: { letters: ["B"] } },
    });
    const board = folded([decision(), decision({ supersedes: [1] }), answer]);

    expect(boardRefused(board)).toEqual([]);
    expect(boardItems(board)[1]).toMatchObject({
      state: "closed",
      resolution: { outcome: "answered", payload: { letters: ["B"] }, by: "user", in: SECOND },
    });
  });

  test("leaves a question's options as they were raised through an event that gives none, an assign or a note", () => {
    const board = folded([
      decision(),
      event("assign", "user", { item: 1, args: { owner: AGENT } }),
      event("note", AGENT, { item: 1, args: { words: "thinking" } }),
    ]);

    expect(boardItems(board)[0]?.response).toEqual(boardItems(folded([decision()]))[0]?.response);
  });
});

describe("who may supersede", () => {
  const OTHER = "agent:other";
  const theirs = (more: Readonly<Record<string, Json>> = {}) =>
    event("raise", OTHER, { args: { kind: "task", owner: OTHER, summary: "Run it another way", ...more } });

  test("an agent that didn't raise the item is refused, by a raise's field, its argument or a link, as role naming the item, which stays open", () => {
    const logs: readonly (readonly Entry[])[] = [
      [task(), theirs({ links: [{ rel: "supersedes", to: "item:1" }] })],
      [task(), theirs({ supersedes: [1] })],
      [task(), theirs(), event("link", OTHER, { item: 2, args: { link: { rel: "supersedes", to: "item:1" } } })],
    ];

    expect(
      logs.map((log) => {
        const board = folded(log);

        return [
          boardRefused(board).map(({ reason, target }) => [reason, target]),
          boardItems(board)[0]?.state,
          boardItems(board)[0]?.resolution,
        ];
      }),
    ).toEqual(Array.from({ length: 3 }, () => [[["role", 1]], "open", undefined]));
  });

  test("the item's raiser may supersede it, and the user may supersede any item", () => {
    const byUser = event("raise", "user", { args: { kind: "task", owner: "user", summary: "Do it my way", supersedes: [1] } });

    expect([reasons([task(), task(AGENT, { supersedes: [1] })]), reasons([task(), byUser])]).toEqual([[], []]);
    expect(boardItems(folded([task(), byUser]))[0]).toMatchObject({ state: "closed", resolution: { outcome: "superseded", payload: 2 } });
  });

  test("the raiser is the actor that raised the item and no other: an item a bare class raised is superseded by no actor of it", () => {
    const bare = event("raise", "agent", { args: { kind: "task", owner: "agent", summary: "Run the migration" } });

    expect(boardRefused(folded([bare, theirs({ supersedes: [1] })])).map(({ reason, target }) => [reason, target])).toEqual([
      ["role", 1],
    ]);
  });

  test("taking a supersedes link off is refused as payload, as the removal can't undo the close, and the item stays superseded by its head", () => {
    const byUser = event("raise", "user", { args: { kind: "task", owner: OTHER, summary: "Do it my way", supersedes: [1] } });
    const board = folded([
      task(),
      byUser,
      event("link", OTHER, { item: 2, args: { link: { rel: "supersedes", to: "item:1", remove: true } } }),
    ]);

    expect([
      boardRefused(board).map(({ event: refused, reason }) => ["verb" in refused ? refused.verb : undefined, reason]),
      boardItems(board)[1]?.links,
      headOf(MODEL, board, 1),
    ]).toEqual([[["link", "payload"]], [{ rel: "supersedes", to: "item:1" }], 2]);
  });
});

describe("the person's words about an item", () => {
  const words = (item: number, text = "Keep it simple"): ItemWords => ({
    item,
    by: "user",
    in: TURNS[0],
    words: text,
    evidence: "prompt-a0000001",
  });

  test("answer a question, closing it as answered with the words, accepted as the resolve they decide", () => {
    const board = folded([decision(), words(1)]);

    expect([boardRefused(board), boardAccepted(board)[1]?.event.verb, boardItems(board)[0]]).toEqual([
      [],
      "resolve",
      expect.objectContaining({
        state: "closed",
        resolution: {
          outcome: "answered",
          payload: { words: "Keep it simple" },
          by: "user",
          in: TURNS[0],
          evidence: "prompt-a0000001",
        },
      }),
    ]);
  });

  test("answer a question with options by the letters of words exactly a pick, refused as option for a letter it doesn't offer and as picks for more than it picks, the question left open", () => {
    const answered = (text: string) => folded([decision(), words(1, text)]);

    expect(boardItems(answered("B"))[0]?.resolution?.payload).toEqual({ letters: ["B"] });
    expect([answered("C"), answered("A, B")].map((board) => [boardRefused(board).map((refusal) => refusal.reason), boardItems(board)[0]?.state])).toEqual([
      [["option"], "open"],
      [["picks"], "open"],
    ]);
  });

  test("answer a question with options by words exactly a pick in lower case as its letters upper-cased, refused as the same pick in capitals is", () => {
    const answered = (text: string) => folded([decision(), words(1, text)]);

    expect(boardItems(answered("b"))[0]?.resolution?.payload).toEqual({ letters: ["B"] });
    expect([answered("d"), answered("a, b")].map((board) => [boardRefused(board).map((refusal) => refusal.reason), boardItems(board)[0]?.state])).toEqual([
      [["option"], "open"],
      [["picks"], "open"],
    ]);
  });

  test("answer a question with no options by words exactly a pick as words, as it has no letters to miss", () => {
    const board = folded([event("raise", AGENT, { args: { kind: "question", owner: "user", summary: "Which day to ship" } }), words(1, "A")]);

    expect([boardRefused(board), boardItems(board)[0]?.resolution?.payload]).toEqual([[], { words: "A" }]);
    expect(
      boardItems(folded([event("raise", AGENT, { args: { kind: "question", owner: "user", summary: "Which day to ship" } }), words(1, "b")]))[0]?.resolution?.payload,
    ).toEqual({
      words: "b",
    });
  });

  test("the person's note on a question is accepted, and the question stays open", () => {
    const note = event("note", "user", { item: 1, args: { words: "how would B work?" } });
    const board = folded([decision(), note]);

    expect([boardRefused(board), boardItems(board)[0]?.state, notesOf(MODEL, board, 1)]).toEqual([[], "open", [{ words: "how would B work?", by: "user", in: FIRST }]]);
  });

  test("are a note on a task, which stays open", () => {
    const board = folded([task(), words(1)]);

    expect([boardRefused(board), boardAccepted(board)[1]?.event.verb, boardItems(board)[0]?.state, notesOf(MODEL, board, 1)]).toEqual([
      [],
      "note",
      "open",
      [{ words: "Keep it simple", by: "user", in: TURNS[0] }],
    ]);
  });

  test("on an item the log hasn't raised are refused as item, kept as given", () => {
    expect(boardRefused(folded([task(), words(2)]))).toEqual([{ event: words(2), reason: "item" }]);
  });

  test("on a closed item are judged as the event they decide, and refused as state", () => {
    const board = folded([decision(), words(1), task(), event("resolve", "user", { item: 2, args: { outcome: "done" } }), words(1, "Again"), words(2)]);

    expect(boardRefused(board).map(({ event: refused, reason }) => [refused.item, "verb" in refused ? refused.verb : undefined, reason])).toEqual([
      [1, "resolve", "state"],
      [2, "note", "state"],
    ]);
  });

  test("pending, are decided and judged the same way, and queue their item", () => {
    const board = folded([task(), decision()]);

    expect([queued(MODEL, board, [words(2)]), boardItems(project(MODEL, board, [words(2), words(5)]))[1]?.state]).toEqual([[2], "closed"]);
    expect(boardRefused(project(MODEL, board, [words(5)]))).toEqual([{ event: words(5), reason: "item" }]);
  });

  test("from an actor who isn't the person are refused as role, kept as given, on an item the actor owns too", () => {
    const agents: ItemWords = { ...words(1), by: AGENT };
    const board = folded([decision({ owner: AGENT }), agents]);

    expect([boardRefused(board), boardItems(board)[0]?.state]).toEqual([[{ event: agents, reason: "role" }], "open"]);
  });

  test("on a superseded question answer it at its head, where the two hold the same options", () => {
    const board = folded([decision(), decision({ supersedes: [1] }), words(1)]);

    expect([boardRefused(board), boardItems(board).map((item) => [item.state, item.resolution?.outcome])]).toEqual([
      [],
      [
        ["closed", "superseded"],
        ["closed", "answered"],
      ],
    ]);
    expect(boardItems(board)[1]?.resolution?.payload).toEqual({ words: "Keep it simple" });
  });
});

describe("a raise's links field", () => {
  test("links only to an item a raise has taken, as the link verb does", () => {
    expect(reasons([task(AGENT, { links: [{ rel: "blocked-by", to: "item:7" }] })])).toEqual(["item"]);
    expect(
      reasons([task(), event("link", AGENT, { item: 1, args: { link: { rel: "blocked-by", to: "item:7" } } })]),
    ).toEqual(["item"]);
  });

  test("closes the earlier, open item a closing link names, and names no later or closed one", () => {
    const superseding = decision({ links: [{ rel: "supersedes", to: "item:1" }] });
    const board = folded([decision(), superseding]);

    expect(boardItems(board)[0]).toMatchObject({ state: "closed", resolution: { outcome: "superseded", payload: 2 } });
    expect(headOf(MODEL, board, 1)).toBe(2);
    expect(boardAccepted(board)[1]?.names).toEqual([1, 2]);
    expect(reasons([superseding])).toEqual(["item"]);
    expect(reasons([decision(), decision({ supersedes: [1] }), superseding])).toEqual(["state"]);
  });

  test("keeps each link once, and takes a repeat, of the field or of an argument, as the same link", () => {
    const blocked = { rel: "blocked-by", to: "github:o/r#1" };
    const supersedes = { rel: "supersedes", to: "item:1" };
    const board = folded([
      task(AGENT, { links: [blocked, blocked] }),
      task(AGENT, { links: [supersedes, supersedes] }),
      task(),
      task(AGENT, { links: [{ rel: "supersedes", to: "item:3" }], supersedes: [3] }),
    ]);

    expect(boardRefused(board)).toEqual([]);
    expect(boardItems(board).map((item) => item.links)).toEqual([
      [blocked],
      [supersedes],
      [],
      [{ rel: "supersedes", to: "item:3" }],
    ]);
  });

  test("refuses a link of the field that would close a cycle", () => {
    expect(reasons([task(), task(AGENT, { links: [{ rel: "blocked-by", to: "item:1" }], frees: [1] })])).toEqual([
      "cycle",
    ]);
  });
});

describe("an answer", () => {
  const options = [
    { letter: "A", name: "Keep the fast loader" },
    { letter: "B", name: "Keep the safe loader" },
  ];

  test("takes no default where the resolve gives no payload: only assume takes it", () => {
    expect(
      reasons([decision({}, true), event("resolve", "user", { item: 1, args: { outcome: "answered", words: "the fast one" } })]),
    ).toEqual(["payload"]);
  });

  test("an assume closes the agent's question with its default", () => {
    const board = folded([decision({ owner: "user" }, true), event("assume", AGENT, { item: 1 })]);

    expect(boardItems(board)[0]).toMatchObject({
      state: "closed",
      resolution: { outcome: "assumed", payload: { letters: ["A"] }, by: AGENT },
    });
  });

  test("an assume on a task is refused by its condition, which the kind fails, before the outcome the kind lacks", () => {
    expect(reasons([task(), event("assume", AGENT, { item: 1 })])).toEqual(["condition"]);
  });

  test("picks one letter of a question that picks one, and any of one that picks any", () => {
    const both = (picks: string) =>
      reasons([
        decision({ response: { picks, options } }),
        event("resolve", "user", { item: 1, args: { outcome: "answered", payload: { letters: ["A", "B"] } } }),
      ]);

    expect([both("one"), both("any")]).toEqual([["picks"], []]);
    expect(reasons([decision({ response: { picks: "many", options } })])).toEqual(["payload"]);
  });

  test("is refused as option where it picks a letter the question doesn't offer, before more than it picks, and as picks where it picks more than one of one that picks one, the question left open", () => {
    const answer = (letters: readonly string[]) => event("resolve", "user", { item: 1, args: { outcome: "answered", payload: { letters } } });
    const board = folded([decision({ response: { picks: "one", options } }), answer(["C"]), answer(["A", "C"]), answer(["A", "B"])]);

    expect([boardRefused(board).map((refusal) => refusal.reason), boardItems(board)[0]?.state]).toEqual([["option", "option", "picks"], "open"]);
  });

  test("to a superseded question is refused where the head's options share its letters but not its names", () => {
    const answer = event("resolve", "user", {
      item: 1,
      in: SECOND,
      args: { outcome: "answered", payload: { letters: ["A"] } },
    });
    const renamed = decision({
      supersedes: [1],
      response: {
        picks: "one",
        options: [
          { letter: "A", name: "Drop both loaders" },
          { letter: "B", name: "Keep the safe loader" },
        ],
      },
    });

    expect(boardRefused(folded([decision(), renamed, answer]))).toEqual([{ event: answer, reason: "superseded", head: 2 }]);
  });

  test("to a superseded question is refused with its head's id where the head picks otherwise, or is closed", () => {
    const answer = event("resolve", "user", { item: 1, in: SECOND, args: { outcome: "answered", payload: { letters: ["A"] } } });
    const anyOf = decision({ supersedes: [1], response: { picks: "any", options } });
    const answeredHead = event("resolve", "user", { item: 2, args: { outcome: "answered", payload: { letters: ["B"] } } });

    expect(boardRefused(folded([decision(), anyOf, answer]))).toEqual([{ event: answer, reason: "superseded", head: 2 }]);
    expect(boardRefused(folded([decision(), decision({ supersedes: [1] }), answeredHead, answer]))).toEqual([
      { event: answer, reason: "state", head: 2 },
    ]);
  });

  test("a superseded item with no response sends no event on to its head", () => {
    expect(
      reasons([
        task("user"),
        task("user", { supersedes: [1] }),
        event("resolve", "user", { item: 1, args: { outcome: "done" } }),
      ]),
    ).toEqual(["state"]);
  });
});

describe("a preset's requires", () => {
  const about = { rel: "about", to: "github:o/r#1" };
  const review = (more: Readonly<Record<string, Json>> = {}) =>
    event("raise", AGENT, { args: { preset: "review", summary: "Look it over", ...more } });
  const approval = (more: Readonly<Record<string, Json>> = {}) =>
    event("raise", AGENT, { args: { preset: "approval", summary: "May I deploy", ...more } });

  test("refuses a review with no about link, and an approval with no about, frees or refused", () => {
    expect(reasons([review(), approval()])).toEqual(["payload", "payload"]);
  });

  test("takes a review through an about link, and an approval through any one of its any-of", () => {
    expect(
      reasons([
        review({ links: [about] }),
        approval({ links: [about] }),
        approval({ frees: [1] }),
        approval({ refused: "the deploy needs a key" }),
      ]),
    ).toEqual([]);
  });

  test("refuses a link's removal that would leave an item's preset without what it requires", () => {
    expect(
      reasons([review({ links: [about] }), event("link", AGENT, { item: 1, args: { link: { ...about, remove: true } } })]),
    ).toEqual(["payload"]);
    expect(
      reasons([
        task(),
        approval({ frees: [1] }),
        event("link", AGENT, { item: 1, args: { link: { rel: "blocked-by", to: "item:2", remove: true } } }),
      ]),
    ).toEqual(["payload"]);
  });

  test("refuses a reopen that would bring back an open item without what its preset requires, which stays closed", () => {
    const board = folded([
      task(),
      approval({ frees: [1] }),
      event("withdraw", "user", { item: 2 }),
      event("link", AGENT, { item: 1, args: { link: { rel: "blocked-by", to: "item:2", remove: true } } }),
      event("reopen", "user", { item: 2 }),
    ]);

    expect([boardRefused(board).map(({ event: refused, reason }) => [refused.item, reason]), boardItems(board)[1]?.state]).toEqual([
      [[2, "payload"]],
      "closed",
    ]);
  });

  test("holds of open items alone: a link's removal is taken where it leaves only a closed item without what it required", () => {
    const board = folded([
      task(),
      approval({ frees: [1] }),
      approval({ supersedes: [2], frees: [1] }),
      event("link", AGENT, { item: 1, args: { link: { rel: "blocked-by", to: "item:2", remove: true } } }),
    ]);

    expect(boardRefused(board)).toEqual([]);
    expect(boardItems(board)[0]?.links).toEqual([{ rel: "blocked-by", to: "item:3" }]);
  });
});

describe("the invariant that an open item owned outside the session is watched", () => {
  const CI = { rel: "blocked-by", to: "ci:o/r/7" } as const;
  const SHELL = { rel: "blocked-by", to: "shell:b1" } as const;
  const outside = (...links: readonly Json[]) => task("external:ci", links.length === 0 ? {} : { links: [...links] });
  const unlink = (link: Readonly<{ rel: string; to: string }>) =>
    event("link", AGENT, { item: 1, args: { link: { ...link, remove: true } } });
  const assign = (owner: string) => event("assign", AGENT, { item: 1, args: { owner } });

  test("refuses a raise owned outside the session with no link a watch rule acts through, and takes one with such a link", () => {
    expect(reasons([outside()])).toEqual(["unwatched"]);
    expect(reasons([outside({ rel: "about", to: "ci:o/r/7" })])).toEqual(["unwatched"]);
    expect(reasons([outside(CI)])).toEqual([]);
    expect(itemOf([outside(CI)], 1)?.links).toEqual([CI]);
  });

  test("checks it after every other refusal, so a raise with no kind is refused as payload", () => {
    expect(reasons([event("raise", AGENT, { args: { owner: "external:ci", summary: "The nightly build" } })])).toEqual(["payload"]);
  });

  test("refuses an assign to an owner outside the session on an item with no watched link, and takes one on an item with one", () => {
    expect(reasons([task(), assign("external:ci")])).toEqual(["unwatched"]);
    expect(itemOf([task(), assign("external:ci")], 1)?.owner).toBe(AGENT);
    expect(reasons([task(AGENT, { links: [CI] }), assign("external:ci")])).toEqual([]);
    expect(itemOf([task(AGENT, { links: [CI] }), assign("external:ci")], 1)?.owner).toBe("external:ci");
  });

  test("takes off one of two watched links, and refuses taking off the last", () => {
    expect(reasons([outside(CI, SHELL), unlink(CI)])).toEqual([]);
    expect(reasons([outside(CI, SHELL), unlink(CI), unlink(SHELL)])).toEqual(["unwatched"]);
    expect(itemOf([outside(CI, SHELL), unlink(CI), unlink(SHELL)], 1)?.links).toEqual([SHELL]);
  });

  test("doesn't hold an item that stops being open, and holds it again where it's opened", () => {
    const closed = [outside(CI), event("resolve", "user", { item: 1, args: { outcome: "done" } })];

    expect(reasons(closed)).toEqual([]);
    expect(itemOf(closed, 1)?.state).toBe("closed");
    expect(reasons([...closed, event("reopen", "user", { item: 1 })])).toEqual([]);

    const recorded = event("record", "external:gh", {
      args: { kind: "question", owner: "external:gh", summary: "Did the deploy pass", payload: { words: "yes" } },
    });

    expect(reasons([recorded])).toEqual([]);
    expect(reasons([recorded, event("reopen", "user", { item: 1 })])).toEqual(["unwatched"]);
  });

  test("holds a log from its first event: a raise that breaks it is refused, and the ids after it move up", () => {
    const log = [outside(), task(), event("start", AGENT, { item: 1 })];

    expect(reasons(log)).toEqual(["unwatched"]);
    expect(itemOf(log, 1)).toMatchObject({ owner: AGENT, state: "active" });
  });

  test("reads a model with other names alike: its observer's class, its relations and its targets", () => {
    const renamed = (links: readonly Json[]): EventOf<ItemShape> => ({
      verb: "file",
      by: "bot:main",
      in: FIRST,
      args: { kind: "chore", owner: "outsider:ci", summary: "The nightly build", links: [...links] },
    });

    expect(
      [[], [{ rel: "concerns", to: "job:b1" }], [{ rel: "waits-on", to: "job:b1" }]].map((links) =>
        boardRefused(fold<ItemShape>(RENAMED_ITEM, [renamed(links)])).map((each) => each.reason),
      ),
    ).toEqual([["unwatched"], ["unwatched"], []]);
  });
});

describe("a malformed item target", () => {
  test("is refused, not taken as an entity, in a raise's links field and in a link", () => {
    expect(
      ["item:01", "item:0", "item:", "item:1.5", "Item:1", " item:1"].flatMap((to) => [
        ...reasons([task(), task(AGENT, { links: [{ rel: "blocked-by", to }] })]),
        ...reasons([task(), event("link", AGENT, { item: 1, args: { link: { rel: "blocked-by", to } } })]),
      ]),
    ).toEqual(Array.from({ length: 12 }, () => "payload"));
  });
});

describe("a withdraw", () => {
  test("closes the agent's own item as withdrawn, and the person's question", () => {
    const board = folded([task(), decision(), event("withdraw", AGENT, { item: 1 }), event("withdraw", "user", { item: 2 })]);

    expect(boardItems(board).map((item) => item.resolution?.outcome)).toEqual(["withdrawn", "withdrawn"]);
  });

  test("by the person, of a task, is refused", () => {
    expect(reasons([task(), event("withdraw", "user", { item: 1 })])).toEqual(["condition"]);
  });

  test("is judged with its own fixed outcome, where a role holds only of some outcomes", () => {
    const { withdraw } = MODEL.events;
    const model: ItemShape = {
      ...MODEL,
      events: {
        ...MODEL.events,
        withdraw: { ...withdraw, by: [{ role: "user", when: { outcome: ["withdrawn"] } }] },
        assume: { ...MODEL.events.assume, by: [{ role: "user", when: { outcome: ["withdrawn"] } }] },
      },
    };

    const log: readonly Entry<ItemShape>[] = [
      task(),
      decision({}, true),
      event("withdraw", "user", { item: 1 }),
      event("assume", "user", { item: 2 }),
    ];

    expect(
      boardRefused(fold(model, log)).map(({ event: refused, reason }) => ["verb" in refused ? refused.verb : undefined, reason]),
    ).toEqual([["assume", "condition"]]);
  });
});

describe("headOf", () => {
  test("follows a chain to the item that stands for it", () => {
    const board = folded([decision(), decision({ supersedes: [1] }), decision({ supersedes: [2] })]);

    expect([1, 2, 3].map((id) => headOf(MODEL, board, id))).toEqual([3, 3, 3]);
  });

  test("follows each branch of a fork to the one item that superseded them both", () => {
    const board = folded([decision(), decision(), decision({ supersedes: [1, 2] }), decision()]);

    expect([1, 2, 3, 4].map((id) => headOf(MODEL, board, id))).toEqual([3, 3, 3, 4]);
  });
});

describe("a task whose command has run, or whose target is already in place", () => {
  test("closes on the agent's resolve as done that cites the command's output, with no word from the person", () => {
    const board = folded([
      task("user"),
      event("resolve", AGENT, {
        item: 1,
        in: SECOND,
        args: { outcome: "done", cites: "bash-output-7" },
        evidence: "call-9",
      }),
    ]);

    expect(boardItems(board)[0]).toMatchObject({
      state: "closed",
      resolution: { outcome: "done", by: AGENT, in: SECOND, evidence: "bash-output-7" },
    });
  });

  test("closes on the agent's resolve that cites its own check of the state, with no run", () => {
    expect(
      itemOf(
        [task("user"), event("resolve", AGENT, { item: 1, args: { outcome: "done", cites: "checked: in place" } })],
        1,
      )?.state,
    ).toBe("closed");
  });

  test("stays open on a note, the agent's or the person's", () => {
    const board = folded([
      task("user"),
      event("note", AGENT, { item: 1, args: { words: "ran it" } }),
      event("note", "user", { item: 1, in: SECOND, args: { words: "did it" } }),
    ]);

    expect(boardItems(board)[0]).toMatchObject({ state: "open" });
    expect(notesOf(MODEL, board, 1)).toEqual([
      { words: "ran it", by: AGENT, in: FIRST },
      { words: "did it", by: "user", in: SECOND },
    ]);
    expect(boardItems(board)[0]?.resolution).toBeUndefined();
  });

  test("a note with no words, or a link with no link, changes nothing and is refused", () => {
    expect(
      reasons([task("user"), event("note", AGENT, { item: 1 }), event("link", AGENT, { item: 1, args: {} })]),
    ).toEqual(["payload", "payload"]);
  });

  test("a link that would change nothing, one the item holds or a removal of one it doesn't, is refused, and marks no item queued", () => {
    const held = { rel: "blocked-by", to: "github:o/r#1" };
    const board = folded([task(AGENT, { links: [held] })]);
    const again = event("link", AGENT, { item: 1, args: { link: held } });
    const unheld = event("link", AGENT, { item: 1, args: { link: { rel: "about", to: "github:o/r#2", remove: true } } });

    expect(reasons([task(AGENT, { links: [held] }), again, unheld])).toEqual(["payload", "payload"]);
    expect(queued(MODEL, board, [again, unheld])).toEqual([]);
  });

  test("a resolve and a withdraw keep the words they carry as the item's notes", () => {
    const board = folded([
      task(),
      task(),
      event("resolve", AGENT, { item: 1, args: { outcome: "done", cites: "bash-output-1", words: "migrated" } }),
      event("withdraw", AGENT, { item: 2, in: SECOND, args: { words: "no longer needed" } }),
    ]);

    expect([notesOf(MODEL, board, 1), notesOf(MODEL, board, 2)]).toEqual([
      [{ words: "migrated", by: AGENT, in: FIRST }],
      [{ words: "no longer needed", by: AGENT, in: SECOND }],
    ]);
  });
});

describe("a resolve by the user that the agent records", () => {
  test("closes the person's item, citing the person's prompt, and reopen undoes it", () => {
    const answered = event("resolve", "user", {
      item: 1,
      in: SECOND,
      args: { outcome: "answered", payload: { words: "the fast one" }, cites: "prompt:a0000002" },
    });
    const closed = folded([decision(), answered]);

    expect(boardItems(closed)[0]).toMatchObject({
      state: "closed",
      resolution: { outcome: "answered", by: "user", evidence: "prompt:a0000002" },
    });
    expect(
      boardItems(foldOnto(MODEL, closed, [event("reopen", "user", { item: 1, in: THIRD })]))[0],
    ).toMatchObject({ state: "open" });
  });
});

describe("a reassess", () => {
  // Four of the agent's tasks it covers, and one the person raised, which it doesn't.
  const raised = [
    task(),
    task(),
    task(),
    task(),
    event("raise", "user", { args: { kind: "task", owner: AGENT, summary: "Tidy the README" } }),
  ];
  const during = [
    event("reassess", "user", { in: SECOND, evidence: "prompt:a0000002" }),
    event("keep", AGENT, { item: 1, in: SECOND, args: { words: "still on it" } }),
    event("raise", AGENT, {
      in: SECOND,
      args: { kind: "task", owner: AGENT, summary: "Run the migration again", supersedes: [2] },
    }),
    event("resolve", AGENT, { item: 4, in: SECOND, args: { outcome: "done" } }),
  ];

  test("withdraws, at its turn's final response, each item it covers that the turn neither kept, raised again nor resolved", () => {
    const board = folded([...raised, ...during, { ended: SECOND, answered: true }]);

    expect(boardItems(board).map((item) => [item.id, item.state, item.resolution?.outcome])).toEqual([
      [1, "open", undefined],
      [2, "closed", "superseded"],
      [3, "closed", "withdrawn"],
      [4, "closed", "done"],
      [5, "open", undefined],
      [6, "open", undefined],
    ]);
    expect(boardItems(board)[2]?.resolution).toEqual({
      outcome: "withdrawn",
      by: "user",
      in: SECOND,
      evidence: "prompt:a0000002",
    });
  });

  test("withdraws nothing when its turn ends with no final response", () => {
    const board = folded([...raised, ...during, { ended: SECOND, answered: false }]);

    expect(boardItems(board)[2]?.state).toBe("open");
  });

  test("withdraws nothing at another turn's end", () => {
    expect(boardItems(folded([...raised, ...during, { ended: THIRD, answered: true }]))[2]?.state).toBe("open");
  });

  test("keeps an item edited in its turn open at the turn's end, by the edit's keep effect, and withdraws one left alone", () => {
    const board = folded([
      task(),
      task(),
      event("reassess", "user", { in: SECOND, evidence: "prompt:a0000002" }),
      event("edit", AGENT, { item: 1, in: SECOND, args: { summary: "Run the migration on staging" } }),
      { ended: SECOND, answered: true },
    ]);

    expect(boardItems(board).map((item) => [item.id, item.state, item.resolution?.outcome])).toEqual([
      [1, "open", undefined],
      [2, "closed", "withdrawn"],
    ]);
  });
});

describe("an edit", () => {
  const OTHER = "agent:other";
  const raisedWith = [
    task(AGENT, { body: "Before the release.", links: [{ rel: "about", to: "github:o/r#1" }] }),
    event("start", AGENT, { item: 1 }),
  ];
  const edited = (args: Readonly<Record<string, Json>>, by: string = AGENT) =>
    folded([...raisedWith, event("edit", by, { item: 1, in: SECOND, args })]);

  test("changes the summary, the body, or both, the item's id, state, owner, raiser and links kept", () => {
    const before = boardItems(folded(raisedWith))[0];
    const changes: readonly Readonly<Record<string, Json>>[] = [
      { summary: "Run the migration on staging" },
      { body: "After the release." },
      { summary: "Run the migration on staging", body: "After the release." },
    ];

    expect(changes.map((args) => boardItems(edited(args))[0])).toEqual(changes.map((args) => ({ ...before, ...args })));
    expect(changes.map((args) => boardRefused(edited(args)))).toEqual([[], [], []]);
  });

  test("names its item, and keeps no words as a note", () => {
    const board = edited({ summary: "Run the migration on staging" });

    expect(boardAccepted(board).at(-1)).toMatchObject({ item: 1, names: [1] });
    expect(notesOf(MODEL, board, 1)).toEqual([]);
  });

  test("is refused, each by its rule: by an agent that didn't raise the item, by the person, on a closed item, giving nothing, and changing nothing", () => {
    const closed = folded([...raisedWith, event("resolve", AGENT, { item: 1, args: { outcome: "done" } })]);
    const refusedOn = (board: ReturnType<typeof folded>, edit: Entry): readonly string[] =>
      boardRefused(step(MODEL, board, edit)).map((refusal) => refusal.reason);

    expect([
      ...refusedOn(folded(raisedWith), event("edit", OTHER, { item: 1, args: { summary: "Theirs" } })),
      ...refusedOn(folded(raisedWith), event("edit", "user", { item: 1, args: { summary: "Mine" } })),
      ...refusedOn(closed, event("edit", AGENT, { item: 1, args: { summary: "Too late" } })),
      ...refusedOn(folded(raisedWith), event("edit", AGENT, { item: 1 })),
      ...refusedOn(folded(raisedWith), event("edit", AGENT, { item: 1, args: {} })),
      ...refusedOn(folded(raisedWith), event("edit", AGENT, { item: 1, args: { summary: "Run the migration", body: "Before the release." } })),
      ...refusedOn(folded(raisedWith), event("edit", AGENT, { item: 1, args: { summary: "" } })),
      ...refusedOn(folded(raisedWith), event("edit", AGENT, { item: 1, args: { owner: "user" } })),
    ]).toEqual(["role", "role", "state", "payload", "payload", "payload", "payload", "payload"]);
  });

  test("is fired by an item's raiser alone, an agent, in the model with other names too", () => {
    const filed = { verb: "file", by: "bot:main", in: FIRST, args: { kind: "chore", owner: "bot:main", summary: "Sweep" } };
    const board = fold(RENAMED_ITEM, [
      filed,
      { verb: "amend", item: 1, by: "bot:main", in: FIRST, args: { body: "The whole floor." } },
      { verb: "amend", item: 1, by: "bot:other", in: FIRST, args: { body: "Half of it." } },
      { verb: "amend", item: 1, by: "bot:main", in: FIRST, args: { body: "The whole floor." } },
    ] as readonly Entry<typeof RENAMED_ITEM>[]);

    expect(boardItems(board)[0]).toMatchObject({ summary: "Sweep", body: "The whole floor.", state: "todo" });
    expect(boardRefused(board).map((refusal) => refusal.reason)).toEqual(["role", "payload"]);
  });
});

describe("an edit of a question's options", () => {
  const FAST = { letter: "A", name: "Keep the fast loader" };
  const SAFE = { letter: "B", name: "Keep the safe loader" };
  const BOTH = { letter: "C", name: "Keep both loaders" };
  const editOf = (args: Readonly<Record<string, Json>>, by: string = AGENT): Entry =>
    event("edit", by, { item: 1, in: SECOND, args });
  const answerOf = (...letters: readonly string[]) =>
    event("resolve", "user", { item: 1, in: THIRD, args: { outcome: "answered", payload: { letters } } });
  const responseAfter = (...edits: readonly Readonly<Record<string, Json>>[]) =>
    boardItems(folded([decision(), ...edits.map((args) => editOf(args))]))[0]?.response;

  test("replaces the options in the order given: another order, one added under a letter the item never had, one taken away, each letter dropped retired", () => {
    expect([
      responseAfter({ options: [SAFE, FAST] }),
      responseAfter({ options: [FAST, SAFE, BOTH] }),
      responseAfter({ options: [FAST, BOTH] }),
      responseAfter({ options: [FAST] }, { options: [FAST, BOTH] }),
    ]).toEqual([
      { picks: "one", options: [SAFE, FAST] },
      { picks: "one", options: [FAST, SAFE, BOTH] },
      { picks: "one", options: [FAST, BOTH], retired: ["B"] },
      { picks: "one", options: [FAST, BOTH], retired: ["B"] },
    ]);
  });

  test("changes the options with the summary and the body, the item's id, state, owner, raiser and links kept", () => {
    const before = boardItems(folded([decision()]))[0];
    const board = folded([decision(), editOf({ summary: "Which loaders to keep", body: "Both build.", options: [FAST, BOTH] })]);

    expect(boardItems(board)[0]).toEqual({
      ...before,
      summary: "Which loaders to keep",
      body: "Both build.",
      response: { picks: "one", options: [FAST, BOTH], retired: ["B"] },
    });
    expect(boardRefused(board)).toEqual([]);
  });

  test("is refused, each by its rule: a task's options, a letter the item has had given other words, a retired letter given again, no options, a letter twice, the default's letter taken away, and the same options", () => {
    const refusedAfter = (raise: Entry, ...edits: readonly Readonly<Record<string, Json>>[]): readonly string[] =>
      reasons([raise, ...edits.map((args) => editOf(args))]);

    expect([
      ...refusedAfter(task(), { options: [FAST] }),
      ...refusedAfter(decision(), { options: [FAST, { letter: "B", name: "Keep the small loader" }] }),
      ...refusedAfter(decision(), { options: [FAST] }, { options: [FAST, SAFE] }),
      ...refusedAfter(decision(), { options: [] }),
      ...refusedAfter(decision(), { options: [FAST, { ...BOTH, letter: "A" }] }),
      ...refusedAfter(decision({}, true), { options: [SAFE] }),
      ...refusedAfter(decision(), { options: [FAST, SAFE] }),
    ]).toEqual(["payload", "payload", "payload", "payload", "payload", "payload", "payload"]);
  });

  test("reads an option that adds only what's drawn of none, an empty consequence, pros or cons, as the same option: alone it's no change, and beside a change it's no other words for its letter", () => {
    expect([
      reasons([decision(), editOf({ options: [{ ...FAST, pros: [] }, SAFE] })]),
      reasons([decision(), editOf({ options: [{ ...FAST, consequence: "" }, SAFE] })]),
      reasons([decision(), editOf({ options: [{ ...FAST, cons: [] }, SAFE], summary: "Which loader to ship" })]),
    ]).toEqual([["payload"], ["payload"], []]);
  });

  test("an answer naming a retired letter is refused as edited, one naming a letter the item never had as option, and one naming an option the edit left alone or added is accepted", () => {
    const edited = [decision(), editOf({ options: [FAST, BOTH] })];

    expect([
      reasons([...edited, answerOf("B")]),
      reasons([...edited, answerOf("D")]),
      reasons([...edited, answerOf("A")]),
      reasons([...edited, answerOf("C")]),
    ]).toEqual([["edited"], ["option"], [], []]);
    expect(itemOf([...edited, answerOf("A")], 1)?.resolution?.payload).toEqual({ letters: ["A"] });
  });

  test("an answer of several letters naming one the edit retired is refused whole as edited, the letters it left as they were with it, and one naming none stays queued", () => {
    const MATCHERS = { letter: "A", name: "Matchers" };
    const NAMES = { letter: "C", name: "Names" };
    const board = folded([
      decision({ response: { picks: "any", options: [MATCHERS, { letter: "B", name: "Fixtures" }, NAMES] } }),
      editOf({ options: [MATCHERS, NAMES, { letter: "D", name: "Docs" }] }),
    ]);

    expect([queued(MODEL, board, [answerOf("A", "B")]), queued(MODEL, board, [answerOf("A", "C")])]).toEqual([[], [1]]);
    expect(boardRefused(project(MODEL, board, [answerOf("A", "B")])).map((refusal) => refusal.reason)).toEqual(["edited"]);
  });

  test("a pick queued before the edit is refused as edited once the edit lands, where it retired the letter, and stays queued where it left it", () => {
    const board = folded([decision(), editOf({ options: [FAST, BOTH] })]);

    expect([queued(MODEL, board, [answerOf("B")]), queued(MODEL, board, [answerOf("A")])]).toEqual([[], [1]]);
    expect(boardRefused(project(MODEL, board, [answerOf("B")])).map((refusal) => refusal.reason)).toEqual(["edited"]);
  });

  test("in the model with other names, an amend gives the choices, and an answer naming a retired letter is refused as edited", () => {
    const yes = { letter: "A", name: "Yes" };
    const board = fold(RENAMED_ITEM, [
      {
        verb: "file",
        by: "bot:main",
        in: FIRST,
        args: { template: "choice", summary: "Ship it?", response: { picks: "one", options: [yes, { letter: "B", name: "No" }] } },
      },
      { verb: "amend", item: 1, by: "bot:main", in: FIRST, args: { choices: [yes, { letter: "C", name: "Not yet" }] } },
      { verb: "amend", item: 1, by: "bot:main", in: FIRST, args: { choices: [yes, { letter: "B", name: "Later" }] } },
      { verb: "settle", item: 1, by: "human", in: SECOND, args: { outcome: "replied", payload: { letters: ["B"] } } },
    ] as readonly Entry<typeof RENAMED_ITEM>[]);

    expect(boardItems(board)[0]?.response).toEqual({ picks: "one", options: [yes, { letter: "C", name: "Not yet" }], retired: ["B"] });
    expect(boardRefused(board).map((refusal) => refusal.reason)).toEqual(["payload", "edited"]);
  });
});

describe("an edit of a question's default", () => {
  const FAST = { letter: "A", name: "Keep the fast loader" };
  const SAFE = { letter: "B", name: "Keep the safe loader" };
  const FASTER = { letter: "C", name: "Keep the fast loader, warmed" };
  const editOf = (args: Readonly<Record<string, Json>>): Entry => event("edit", AGENT, { item: 1, in: SECOND, args });
  const assumed = event("assume", AGENT, { item: 1, in: THIRD });

  test("gives the default's words a new letter where the edit names it the default, the old letter retired, the rest of the item kept", () => {
    const before = boardItems(folded([decision({}, true)]))[0];
    const board = folded([decision({}, true), editOf({ options: [FASTER, SAFE], default: "C" })]);

    expect(boardItems(board)[0]).toEqual({
      ...before,
      response: { picks: "one", options: [FASTER, SAFE], default: "C", retired: ["A"] },
    });
    expect(boardRefused(board)).toEqual([]);
  });

  test("moves the default among the options held where the edit gives it alone", () => {
    expect(boardItems(folded([decision({}, true), editOf({ default: "B" })]))[0]?.response).toEqual({
      picks: "one",
      options: [FAST, SAFE],
      default: "B",
    });
  });

  test("gives no default to a question raised without one: the edit is refused as payload, alone or beside options, the item left as it was, and an assume after it is refused as its condition is unmet", () => {
    const before = boardItems(folded([decision({ owner: "user" })]))[0];
    const edits = [editOf({ default: "B" }), editOf({ options: [FAST, SAFE, FASTER], default: "C" })];

    expect(edits.map((edit) => reasons([decision({ owner: "user" }), edit]))).toEqual([["payload"], ["payload"]]);
    expect(edits.map((edit) => boardItems(folded([decision({ owner: "user" }), edit]))[0])).toEqual([before, before]);
    expect(reasons([decision({ owner: "user" }), editOf({ default: "B" }), assumed])).toEqual(["payload", "condition"]);
  });

  test("in the model with other names, an amend's fallback on a choice filed without one is refused as payload", () => {
    const board = fold(RENAMED_ITEM, [
      {
        verb: "file",
        by: "bot:main",
        in: FIRST,
        args: { template: "choice", summary: "Ship it?", response: { picks: "one", options: [{ letter: "A", name: "Yes" }, { letter: "B", name: "No" }] } },
      },
      { verb: "amend", item: 1, by: "bot:main", in: FIRST, args: { fallback: "B" } },
    ] as readonly Entry<typeof RENAMED_ITEM>[]);

    expect([boardRefused(board).map((refusal) => refusal.reason), boardItems(board)[0]?.response?.default]).toEqual([["payload"], undefined]);
  });

  test("an assume after the edit answers with the default the edit gave", () => {
    expect([
      itemOf([decision({ owner: "user" }, true), editOf({ options: [FASTER, SAFE], default: "C" }), assumed], 1)?.resolution?.payload,
      itemOf([decision({ owner: "user" }, true), editOf({ default: "B" }), assumed], 1)?.resolution?.payload,
    ]).toEqual([{ letters: ["C"] }, { letters: ["B"] }]);
  });

  test("is refused, each as payload: the default's letter left out with no default given, a default no option after the edit has, a retired one, one on a task, and the default it already is", () => {
    expect([
      ...reasons([decision({}, true), editOf({ options: [FASTER, SAFE] })]),
      ...reasons([decision({}, true), editOf({ options: [FASTER, SAFE], default: "A" })]),
      ...reasons([decision({}, true), editOf({ default: "C" })]),
      ...reasons([decision({}, true), editOf({ options: [FAST, FASTER] }), editOf({ default: "B" })]),
      ...reasons([task(), editOf({ default: "A" })]),
      ...reasons([decision({}, true), editOf({ default: "A" })]),
      ...reasons([decision({}, true), editOf({ default: "" })]),
    ]).toEqual(["payload", "payload", "payload", "payload", "payload", "payload", "payload"]);
  });
});

describe("an option's letter, one of the reference grammar's alone", () => {
  const FAST = { letter: "A", name: "Keep the fast loader" };
  const SAFE = { letter: "B", name: "Keep the safe loader" };
  const editOf = (args: Readonly<Record<string, Json>>): Entry => event("edit", AGENT, { item: 1, in: SECOND, args });

  test("a raise whose options or default name another letter, a small one, two or a digit, is refused as payload, and one of the grammar's letters, the last among them, is accepted", () => {
    const raisedWith = (options: readonly Json[], more: Readonly<Record<string, Json>> = {}) =>
      reasons([decision({ response: { picks: "one", options: [...options], ...more } })]);

    expect([
      raisedWith([FAST, { ...SAFE, letter: "b" }]),
      raisedWith([{ ...FAST, letter: "a" }, SAFE], { default: "a" }),
      raisedWith([FAST, { ...SAFE, letter: "BB" }]),
      raisedWith([FAST, { ...SAFE, letter: "2" }]),
      raisedWith([FAST, { ...SAFE, letter: "Z" }]),
    ]).toEqual([["payload"], ["payload"], ["payload"], ["payload"], []]);
  });

  test("an edit whose options or default name another letter is refused as payload, and the item is left as it was", () => {
    const before = boardItems(folded([decision({}, true)]))[0];
    const edits: readonly Readonly<Record<string, Json>>[] = [
      { options: [FAST, SAFE, { letter: "c", name: "Keep both" }] },
      { options: [SAFE, { letter: "b", name: "Keep it fast" }], default: "b" },
      { default: "b" },
    ];

    expect(edits.map((args) => reasons([decision({}, true), editOf(args)]))).toEqual([["payload"], ["payload"], ["payload"]]);
    expect(edits.map((args) => boardItems(folded([decision({}, true), editOf(args)]))[0])).toEqual([before, before, before]);
  });

  test("in the model with other names, a filing and an amend whose choices name a small letter are each refused as payload", () => {
    const yes = { letter: "A", name: "Yes" };
    const filed = (options: readonly Json[]): Entry<typeof RENAMED_ITEM> => ({
      verb: "file",
      by: "bot:main",
      in: FIRST,
      args: { template: "choice", summary: "Ship it?", response: { picks: "one", options: [...options] } },
    });
    const amended: Entry<typeof RENAMED_ITEM> = { verb: "amend", item: 1, by: "bot:main", in: FIRST, args: { choices: [yes, { letter: "b", name: "Later" }] } };
    const refusedIn = (log: readonly Entry<typeof RENAMED_ITEM>[]) => boardRefused(fold(RENAMED_ITEM, log)).map((refusal) => refusal.reason);

    expect([
      refusedIn([filed([yes, { letter: "b", name: "No" }])]),
      refusedIn([filed([yes, { letter: "B", name: "No" }]), amended]),
      refusedIn([filed([yes, { letter: "B", name: "No" }])]),
    ]).toEqual([["payload"], ["payload"], []]);
  });
});

describe("an event that must change its item, by its effects", () => {
  const ON_ITEM = { from: ["open", "active"], by: [{ role: "raiser", when: { actor: ["agent"] } }] };
  const model: ItemShape = {
    ...MODEL,
    events: {
      ...MODEL.events,
      choose: { ...ON_ITEM, args: { options: "options" }, effects: ["options"] },
      jot: { ...ON_ITEM, args: { summary: "text", words: "words" }, effects: [{ set: "summary", optional: true }, "note"] },
      pick: { ...ON_ITEM, args: { options: "options", fallback: "letter" }, effects: ["options"] },
    },
  };
  const FAST = { letter: "A", name: "Keep the fast loader" };
  const SAFE = { letter: "B", name: "Keep the safe loader" };
  const reasonsAfter = (raise: ReturnType<typeof decision>, ...events: readonly Readonly<{ verb: string; args: Readonly<Record<string, Json>> }>[]): readonly string[] =>
    boardRefused(
      fold(model, [raise, ...events.map((each) => ({ ...each, item: 1, by: AGENT, in: SECOND }))] as readonly Entry<ItemShape>[]),
    ).map((refusal) => refusal.reason);
  const reasonsIn = (...events: readonly Readonly<{ verb: string; args: Readonly<Record<string, Json>> }>[]): readonly string[] =>
    reasonsAfter(decision(), ...events);

  test("an event whose only effect is options, taking options and a default's letter, needs neither alone: the default given alone moves it, the options alone change them, and neither given, or the same default, is refused", () => {
    expect([requiredArgs(model.events["pick"] ?? { by: [] }), requiredArgs(model.events["choose"] ?? { by: [] })]).toEqual([[], ["options"]]);
    expect([
      reasonsAfter(decision({}, true), { verb: "pick", args: { fallback: "B" } }),
      reasonsAfter(decision({}, true), { verb: "pick", args: { options: [SAFE, FAST] } }),
      reasonsAfter(decision({}, true), { verb: "pick", args: {} }),
      reasonsAfter(decision({}, true), { verb: "pick", args: { fallback: "A" } }),
    ]).toEqual([[], [], ["payload"], ["payload"]]);
    expect(
      boardItems(fold(model, [decision({}, true), { verb: "pick", item: 1, by: AGENT, in: SECOND, args: { fallback: "B" } }] as readonly Entry<ItemShape>[]))[0]
        ?.response?.default,
    ).toBe("B");
  });

  test("an event whose only effect is options is refused where it leaves the options as they were, and accepted where it changes them", () => {
    expect([
      reasonsIn({ verb: "choose", args: { options: [FAST, SAFE] } }),
      reasonsIn({ verb: "choose", args: { options: [SAFE, FAST] } }),
    ]).toEqual([["payload"], []]);
  });

  test("an event with an optional set beside a note isn't refused for leaving the field alone, the note being a change of its own", () => {
    expect([
      reasonsIn({ verb: "jot", args: { words: "Both build." } }),
      reasonsIn({ verb: "jot", args: { summary: "Which loader to keep", words: "Both build." } }),
    ]).toEqual([[], []]);
  });
});

describe("project", () => {
  const board = folded([decision(), task()]);
  const pick = event("resolve", "user", {
    item: 1,
    in: SECOND,
    args: { outcome: "answered", payload: { letters: ["A"] } },
  });

  test("steps the pending events onto the folded items, as the fold would", () => {
    expect(plainBoard(project(MODEL, board, [pick]))).toEqual(plainBoard(folded([decision(), task(), pick])));
    expect(project(MODEL, board, [])).toBe(board);
  });

  test("lists a pending event the table refuses, and changes nothing for it", () => {
    const wrong = event("resolve", "user", { item: 2, args: { outcome: "answered" } });

    expect(boardItems(project(MODEL, board, [wrong]))).toEqual(boardItems(board));
    expect(boardRefused(project(MODEL, board, [wrong]))).toEqual([{ event: wrong, reason: "outcome" }]);
  });
});

describe("queued", () => {
  const board = folded([decision(), task("user")]);
  const pick = event("resolve", "user", {
    item: 1,
    in: SECOND,
    args: { outcome: "answered", payload: { letters: ["A"] } },
  });
  const done = event("resolve", "user", { item: 2, in: SECOND, args: { outcome: "done" } });

  test("is the items an accepted pending event names", () => {
    expect(queued(MODEL, board, [pick, done])).toEqual([1, 2]);
    expect(queued(MODEL, board, [pick, pick])).toEqual([1]);
  });

  test("leaves out an item whose pending event the table refuses", () => {
    expect(queued(MODEL, board, [event("start", "user", { item: 1 })])).toEqual([]);
  });

  test("names the items a pending reassess covers: the open ones an agent raised", () => {
    const mixed = folded([
      task(),
      event("raise", "user", { args: { kind: "task", owner: AGENT, summary: "Tidy the README" } }),
      task(),
      event("resolve", AGENT, { item: 3, args: { outcome: "done" } }),
    ]);

    expect(queued(MODEL, mixed, [event("reassess", "user", { in: SECOND })])).toEqual([1]);
  });
});

describe("logOf", () => {
  const turn = (id: string, events: readonly EventOf[], unanswered?: true): Turn => ({
    id,
    prompt: { owner: "user", text: "Go on.", reportNames: undefined },
    replies: [],
    decide: [],
    messages: [],
    ...(events.length === 0 ? {} : { events }),
    ...(unanswered === undefined ? {} : { unanswered }),
  });

  test("is each turn's events in turn order, each turn that has ended closed by its end", () => {
    const raise = task();
    const reassess = event("reassess", "user", { in: SECOND });

    expect(
      logOf([turn(FIRST, [raise]), turn(SECOND, [reassess], true), turn(THIRD, [])], THIRD),
    ).toEqual([
      raise,
      { ended: FIRST, answered: true },
      reassess,
      { ended: SECOND, answered: false },
    ]);
  });

  test("leaves the running turn open, and closes a last turn that isn't running", () => {
    expect(logOf([turn(FIRST, [], true)], FIRST)).toEqual([]);
    expect(logOf([turn(FIRST, [], true)], undefined)).toEqual([{ ended: FIRST, answered: false }]);
    expect(logOf([turn(FIRST, [])], undefined)).toEqual([{ ended: FIRST, answered: true }]);
  });
});
