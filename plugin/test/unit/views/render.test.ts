// The one renderer: an item as a chip, a line or a card, each as its
// layout and as text; its controls from the transition table, its marks
// from the spec and the settings, what's special by the spec's `special`
// entries, and what the draft queues from the draft's text alone.

import { describe, test } from "node:test";
import { expect } from "expect";

import type { Entry } from "../../../src/items/board.ts";
import { pressedIn, withoutAnswerWordsIn, withoutEventIn, withoutLetterIn } from "../../../src/items/draft-references.ts";
import type { TakenBack } from "../../../src/items/draft-references.ts";
import { GRAMMAR } from "../../../src/protocol/reference-grammar.ts";
import { fold, step } from "../../../src/items/fold.ts";
import { SPEC } from "../../../src/protocol/spec.ts";
import { targetType, unblockedThrough } from "../../../src/protocol/targets.ts";
import { cellWidth } from "../../../src/text/cells.ts";
import { askedWith, controlRow, render, renderSettingsOf, sceneOf, SPECIAL } from "../../../src/views/render.ts";
import type { Control, Density, Layout, Press, RenderView } from "../../../src/views/render.ts";
import { itemText, layoutText, leadText } from "../../../src/views/render-text.ts";
import type { ItemShape, Settings } from "../../../types/index.d.ts";
import { SETTINGS } from "../../fixtures/settings.ts";
import { AGENT, TURNS, decision, event, sampleTargets, task } from "../../fixtures/events.ts";
import { SPEC_SETTINGS } from "../../fixtures/render.ts";
import { LINEAR_GROWTH, growth } from "../../fixtures/growth.ts";

const MODEL: ItemShape = SPEC.item;
const [FIRST, SECOND] = TURNS;

/** The settings with the chosen mark set apart from every control's emoji, so a pick shows. */
const PICKING: Settings = { ...SETTINGS, marks: { ...SETTINGS.marks, chosen: "👉" } };

/** The view of a log: the site, the spec's model, the board it folds to, the draft, and the settings. */
const viewOf = (log: readonly Entry<ItemShape>[], more: Partial<RenderView<ItemShape>> = {}): RenderView<ItemShape> => ({
  site: "test",
  model: MODEL,
  board: fold(MODEL, log),
  draft: "",
  settings: renderSettingsOf(SETTINGS),
  ...more,
});

/** Item `id` of a view's board. */
const itemIn = (view: RenderView<ItemShape>, id: number) => {
  const item = view.board.items.find((each) => each.id === id);

  if (item === undefined) {
    throw new Error(`no item ${id}`);
  }

  return item;
};

/** Item `id` of the log drawn at `density`, as text. */
const textOf = (
  log: readonly Entry<ItemShape>[],
  id: number,
  density: Density,
  more: Partial<RenderView<ItemShape>> = {},
): string => {
  const view = viewOf(log, more);

  return itemText(itemIn(view, id), density, sceneOf(view));
};

/** Item `id` of the log drawn at `density`, as its layout. */
const layoutOf = (
  log: readonly Entry<ItemShape>[],
  id: number,
  density: Density,
  more: Partial<RenderView<ItemShape>> = {},
): Layout => {
  const view = viewOf(log, more);

  return render(itemIn(view, id), density, sceneOf(view));
};

/** The part of a card row's key a test names it by: an option's by its letter, the answer in words' as `words`, and a control's by its name. */
const rowPart = (name: string): string => (/^[A-Z]$/u.test(name) ? `option.${name}` : name === "words" ? name : `control.${name}`);

/** The press of the card row of item `id` that `rowPart` names `name`. */
const pressOf = (log: readonly Entry<ItemShape>[], id: number, name: string, more: Partial<RenderView<ItemShape>> = {}): Press | undefined =>
  layoutOf(log, id, "card", more).controls.find((target) => target.key === `test.item-${id}.${rowPart(name)}`)?.press;

const BODY = "The old one expires on Friday.";
const yours = task("user", { body: BODY });
const started = event("start", "user", { item: 1 });
const finished = event("resolve", "user", { item: 1, args: { outcome: "done" } });
const loader = decision({
  response: {
    picks: "one",
    options: [
      {
        letter: "A",
        name: "Keep the fast loader",
        consequence: "it survives restarts",
        pros: ["faster cold starts"],
        cons: ["disk use"],
      },
      { letter: "B", name: "Keep the small loader" },
    ],
  },
});
const cleanups = event("raise", AGENT, {
  args: {
    kind: "question",
    owner: "user",
    summary: "Which cleanups",
    response: {
      picks: "any",
      options: [
        { letter: "A", name: "Matchers" },
        { letter: "B", name: "Fixtures" },
        { letter: "C", name: "Names" },
      ],
    },
  },
});
const answered = event("resolve", "user", { item: 1, args: { outcome: "answered", payload: { letters: ["B"] } } });

describe("a task", () => {
  test("open: a chip, a line and a card, its controls the transitions the person may fire, in the spec's order", () => {
    expect(textOf([yours], 1, "chip")).toBe("○ ☐ #1 Run the migration");
    expect(textOf([yours], 1, "line")).toBe("○ ☐ #1 Run the migration · you");
    expect(textOf([yours], 1, "card")).toBe(
      [
        "○ ☐ #1 Run the migration · you",
        `    ${BODY}`,
        "    ✅ Done",
        "    🚫 Skip",
        "    ▶️ Start",
        "    ↪️ To agent",
        "    ✏️ Add a note",
      ].join("\n"),
    );
  });

  test("active: its mark the active state's, and no start", () => {
    expect(textOf([yours, started], 1, "chip")).toBe("◐ ☐ #1 Run the migration");
    expect(textOf([yours, started], 1, "line")).toBe("◐ ☐ #1 Run the migration · you");
    expect(textOf([yours, started], 1, "card")).toBe(
      [
        "◐ ☐ #1 Run the migration · you",
        `    ${BODY}`,
        "    ✅ Done",
        "    🚫 Skip",
        "    ↪️ To agent",
        "    ✏️ Add a note",
      ].join("\n"),
    );
  });

  test("closed: dim, its resolution in its status clause, and reopen alone", () => {
    expect(textOf([yours, finished], 1, "chip")).toBe("● ☐ #1 Run the migration");
    expect(textOf([yours, finished], 1, "line")).toBe("● ☐ #1 Run the migration · you · done");
    expect(textOf([yours, finished], 1, "card")).toBe(
      ["● ☐ #1 Run the migration · you · done", `    ${BODY}`, "    🔁 Reopen"].join("\n"),
    );
    expect(layoutOf([yours, finished], 1, "card").dim).toBe(true);
    expect(layoutOf([yours], 1, "card").dim).toBe(false);
  });

  test("of the agent's, offers the person no start, which only its owner fires", () => {
    expect(textOf([task()], 1, "card")).toBe(
      ["○ ☐ #1 Run the migration · agent", "    ✅ Done", "    🚫 Skip", "    ↪️ To agent", "    ✏️ Add a note"].join("\n"),
    );
  });

  test("of an external actor's, names it by its own name", () => {
    expect(textOf([task("external:github")], 1, "line")).toBe("○ ☐ #1 Run the migration · github");
  });

  test("a body over several lines keeps its indent on each", () => {
    expect(textOf([task("user", { body: "First line.\nSecond line." })], 1, "card").split("\n").slice(1, 3)).toEqual([
      "    First line.",
      "    Second line.",
    ]);
  });
});

describe("a question", () => {
  test("open: its options in place of its answer's control, each with its pros and cons under it, then an answer in words, then its controls", () => {
    expect(textOf([loader], 1, "chip")).toBe("○ 🧠 #1 Which loader to keep");
    expect(textOf([loader], 1, "line")).toBe("○ 🧠 #1 Which loader to keep · you");
    expect(textOf([loader], 1, "card")).toBe(
      [
        "○ 🧠 #1 Which loader to keep · you",
        "    🔘 A Keep the fast loader: it survives restarts",
        "         ➕ faster cold starts",
        "         ➖ disk use",
        "    🔘 B Keep the small loader",
        "    ✏️ Answer in words",
        "    🗑️ Withdraw",
        "    ↪️ To agent",
      ].join("\n"),
    );
  });

  test("closed: dim, its answer in its status clause, and reopen alone", () => {
    expect(textOf([loader, answered], 1, "chip")).toBe("● 🧠 #1 Which loader to keep");
    expect(textOf([loader, answered], 1, "line")).toBe("● 🧠 #1 Which loader to keep · you · answered B");
    expect(textOf([loader, answered], 1, "card")).toBe(
      ["● 🧠 #1 Which loader to keep · you · answered B", "    🔁 Reopen"].join("\n"),
    );
  });

  test("of no preset, opens on its kind's glyph; a checkbox question's options on the checkbox glyph", () => {
    expect(textOf([cleanups], 1, "card").split("\n").slice(0, 2)).toEqual([
      "○ ? #1 Which cleanups · you",
      "    🔲 A Matchers",
    ]);
  });

  test("an option's text over several lines keeps its indent on each, and a pro's under the pro's text", () => {
    const long = decision({
      response: { picks: "one", options: [{ letter: "A", name: "Keep it\nfor now", pros: ["fast\nand small"] }] },
    });

    expect(textOf([long], 1, "card").split("\n").slice(1, 5)).toEqual([
      "    🔘 A Keep it",
      "         for now",
      "         ➕ fast",
      "            and small",
    ]);
  });
});

describe("a pending event", () => {
  test("turns the control the draft picks to the chosen mark, and the status clause says what is queued, the item in the state the event gives it", () => {
    const settings = renderSettingsOf(PICKING);
    const card = textOf([yours], 1, "card", { draft: "1 done", settings });

    expect(card.split("\n")[0]).toBe("● ☐ #1 Run the migration · you · queued: done");
    expect(card).toContain("    👉 Done\n    🚫 Skip\n    ▶️ Start");
    expect(layoutOf([yours], 1, "line", { draft: "1 done", settings }).dim).toBe(true);
  });

  test("turns the option the draft picks to the chosen mark, the item keeping the controls it had", () => {
    const settings = renderSettingsOf(PICKING);
    const card = textOf([loader], 1, "card", { draft: "1.B", settings });

    expect(card).toBe(
      [
        "● 🧠 #1 Which loader to keep · you · queued: B",
        "    🔘 A Keep the fast loader: it survives restarts",
        "         ➕ faster cold starts",
        "         ➖ disk use",
        "    👉 B Keep the small loader",
        "    ✏️ Answer in words",
        "    🗑️ Withdraw",
        "    ↪️ To agent",
      ].join("\n"),
    );
  });

  test("an answer in words marks the words' row, and a note the note's", () => {
    const settings = renderSettingsOf(PICKING);

    expect(textOf([loader], 1, "card", { draft: "1: the fast one, for now", settings })).toContain("    👉 Answer in words");
    expect(textOf([yours], 1, "card", { draft: "1: after lunch", settings })).toContain("    👉 Add a note");
  });

  test("comes from the draft's text alone: a line taken out of it takes the mark and the clause with it, and a line edited by hand moves them", () => {
    const settings = renderSettingsOf(PICKING);
    const log = [loader, yours];
    const both = textOf(log, 1, "card", { draft: "1.B\n2 done", settings });
    const taken = textOf(log, 1, "card", { draft: "2 done", settings });
    const edited = textOf(log, 1, "card", { draft: "1.A\n2 done", settings });

    expect(both).toContain("    👉 B Keep the small loader");
    expect(taken).toBe(textOf(log, 1, "card", { settings }));
    expect(edited.split("\n")[0]).toBe("● 🧠 #1 Which loader to keep · you · queued: A");
    expect(edited).toContain("    👉 A Keep the fast loader");
    expect(edited).toContain("    🔘 B Keep the small loader");
  });

  test("on a closed item, takes the resolution's place: the mark, the resolution and the queued clause all read the draft's state", () => {
    expect(textOf([yours, finished], 1, "line", { draft: "1 reopen" })).toBe(
      "○ ☐ #1 Run the migration · you · queued: reopen",
    );
  });

  test("a pick of a mark wider or narrower than a row's emoji moves no text: every mark of a card is padded to the widest", () => {
    const narrow = renderSettingsOf({ ...SETTINGS, marks: { ...SETTINGS.marks, chosen: "*" } });
    const wide = renderSettingsOf({ ...SETTINGS, actions: { ...SETTINGS.actions, done: { emoji: "*", label: "Done" } } });
    const at = (card: string, label: string): number => {
      const line = card.split("\n").find((each) => each.includes(label)) ?? "";

      return cellWidth(line.slice(0, line.indexOf(label)));
    };

    for (const settings of [narrow, wide]) {
      const plain = textOf([yours], 1, "card", { settings });
      const picked = textOf([yours], 1, "card", { draft: "1 done", settings });

      expect(["Done", "Skip", "Start"].map((label) => at(picked, label))).toEqual(
        ["Done", "Skip", "Start"].map((label) => at(plain, label)),
      );
      expect(new Set(["Done", "Skip", "Start"].map((label) => at(plain, label))).size).toBe(1);
    }
  });
});

/** A draft after a take-back press, as a caller has the writer take it, against the log's board, with the answers the writer kept; undefined for any other press, and for one the writer refuses. */
const takenBy = (log: readonly Entry<ItemShape>[], draft: string, press: Press | undefined): TakenBack | undefined => {
  const writing = { board: fold(MODEL, log) };
  const letter = press !== undefined && "unpick" in press ? withoutLetterIn(MODEL, GRAMMAR, draft, press.unpick.item, press.unpick.letter, writing) : undefined;

  return press === undefined
    ? undefined
    : letter !== undefined
      ? "draft" in letter
        ? letter
        : undefined
      : "unsay" in press
        ? withoutAnswerWordsIn(MODEL, GRAMMAR, draft, press.unsay.item, writing)
        : undefined;
};

/** The keys of a card's rows the draft picks. */
const chosenOf = (log: readonly Entry<ItemShape>[], id: number, draft: string): readonly string[] =>
  layoutOf(log, id, "card", { draft })
    .controls.filter((target) => target.chosen)
    .map((target) => target.key);

describe("a press on a row the draft picks", () => {
  test("on a radio option, takes its letter back off the item's answers; on another option, picks that one in its place", () => {
    const draft = "1.B";
    const queued = { verb: "resolve", item: 1, by: "user", args: { outcome: "answered", payload: { letters: ["B"] } } };

    expect(pressOf([loader], 1, "B", { draft })).toEqual({ unpick: { item: 1, letter: "B" } });
    expect(takenBy([loader], draft, pressOf([loader], 1, "B", { draft }))).toEqual({ draft: "", kept: [] });
    expect(pressOf([loader], 1, "A", { draft })).toEqual({
      event: { ...queued, args: { outcome: "answered", payload: { letters: ["A"] } } },
    });
  });

  test("on a checkbox option, takes its letter back and keeps the rest, the answer going with none left, and adds an unpicked one to the pick", () => {
    const answer = (letters: readonly string[]) => ({
      verb: "resolve",
      item: 1,
      by: "user",
      args: { outcome: "answered", payload: { letters } },
    });

    expect(pressOf([cleanups], 1, "A", { draft: "1.{A,C}" })).toEqual({ unpick: { item: 1, letter: "A" } });
    expect(takenBy([cleanups], "1.{A,C}", pressOf([cleanups], 1, "A", { draft: "1.{A,C}" }))?.draft).toBe("1.C");
    expect(takenBy([cleanups], "1.A", pressOf([cleanups], 1, "A", { draft: "1.A" }))?.draft).toBe("");
    expect(pressOf([cleanups], 1, "B", { draft: "1.{A,C}" })).toEqual({ event: answer(["A", "B", "C"]) });
  });

  test("on an option, takes its letter back off every answer of the item, not only the one the fold reads, so after `1.A` then `1.{A,C}` the draft is `1.C`, and C shows picked though the fold read only A before", () => {
    const draft = "1.A\n1.{A,C}";
    const press = pressOf([cleanups], 1, "A", { draft });
    const after = takenBy([cleanups], draft, press);

    expect(chosenOf([cleanups], 1, draft)).toEqual(["test.item-1.option.A"]);
    expect(press).toEqual({ unpick: { item: 1, letter: "A" } });
    expect(after).toEqual({ draft: "1.C", kept: [] });
    expect(chosenOf([cleanups], 1, after?.draft ?? "")).toEqual(["test.item-1.option.C"]);
  });

  test("on the words' row, takes the words back off every answer of the item: `1: fine` then `1: other` leaves nothing, and `1.B: fine` leaves `1.B`, B still chosen", () => {
    const twice = "1: fine\n1: other";
    const picked = "1.B: fine";

    expect(pressOf([loader], 1, "words", { draft: twice })).toEqual({ unsay: { item: 1 } });
    expect(takenBy([loader], twice, pressOf([loader], 1, "words", { draft: twice }))).toEqual({ draft: "", kept: [] });
    expect(pressOf([loader], 1, "words", { draft: picked })).toEqual({ unsay: { item: 1 } });
    expect(takenBy([loader], picked, pressOf([loader], 1, "words", { draft: picked }))).toEqual({ draft: "1.B", kept: [] });
    expect(chosenOf([loader], 1, "1.B")).toEqual(["test.item-1.option.B"]);
  });

  test("on an option of the question that supersedes another with the same options, an answer written on the superseded one is the head's, chosen on the head's card and taken back off by its own press", () => {
    const log = [yours, yours, yours, yours, decision(), decision({ links: [{ rel: "supersedes", to: "item:5" }] })];
    const draft = "5.A";
    const press = pressOf(log, 6, "A", { draft });

    expect(chosenOf(log, 6, draft)).toEqual(["test.item-6.option.A"]);
    expect(press).toEqual({ unpick: { item: 6, letter: "A" } });
    expect(takenBy(log, draft, press)).toEqual({ draft: "", kept: [] });
  });

  test("on the head of a question it supersedes, a press that moves its state replaces the head's own reference and is written; it is refused, unaccepted, where the writer finds no reference under the head's id to replace, or where an answer under the superseded id, refused before, would close the head after it", () => {
    const log: readonly Entry<ItemShape>[] = [yours, yours, yours, yours, decision(), decision({ links: [{ rel: "supersedes", to: "item:5" }] })];
    const writing = { board: fold(MODEL, log) };
    const wrote = (draft: string, name: string) =>
      ((press) => (press !== undefined && "event" in press ? pressedIn(MODEL, GRAMMAR, draft, press.event, writing) : press))(
        pressOf(log, 6, name, { draft }),
      );
    const refused = { refused: "unaccepted" };

    expect(["B", "withdraw", "hand-over"].map((name) => wrote("6.A\n5: B", name))).toEqual([
      { draft: "6.B\n5: B" },
      { draft: "6 withdraw\n5: B" },
      refused,
    ]);
    expect(["A", "withdraw", "hand-over"].map((name) => wrote("5: B", name))).toEqual([refused, refused, refused]);
  });

  test("on a control of the head of a question it supersedes, takes out the head's queued event, and the same event under the superseded id, refused before, then queues on the head, its row still chosen", () => {
    const log: readonly Entry<ItemShape>[] = [yours, yours, yours, yours, decision(), decision({ links: [{ rel: "supersedes", to: "item:5" }] })];
    const draft = "6 withdraw\n5 withdraw";
    const press = pressOf(log, 6, "withdraw", { draft });
    const after = press !== undefined && "unqueue" in press ? press.unqueue.reduce((sofar, entry) => withoutEventIn(MODEL, GRAMMAR, sofar, entry, { board: fold(MODEL, log) }), draft) : draft;

    expect(press).toEqual({ unqueue: [{ verb: "withdraw", item: 6, by: "user" }] });
    expect(after).toBe("5 withdraw");
    expect(chosenOf(log, 6, after)).toEqual(["test.item-6.control.withdraw"]);
  });

  test("on a control, takes its queued event out", () => {
    expect(pressOf([yours], 1, "done", { draft: "1 done" })).toEqual({
      unqueue: [{ verb: "resolve", item: 1, by: "user", args: { outcome: "done" } }],
    });
    expect(pressOf([yours], 1, "skip", { draft: "1 done" })).toEqual({
      event: { verb: "resolve", item: 1, by: "user", args: { outcome: "dropped" } },
    });
  });

  test("on the note's row, names the entry to take out as the draft's parse reads it, its words with it", () => {
    expect(pressOf([yours], 1, "note", { draft: "1: after lunch" })).toEqual({
      unqueue: [{ item: 1, by: "user", words: "after lunch" }],
    });
  });

  test("on an option an answer with words picks, takes the answer's words with its letter where it picks no other", () => {
    const draft = "1.B: because it's small";

    expect(takenBy([loader], draft, pressOf([loader], 1, "B", { draft }))).toEqual({ draft: "", kept: [] });
  });

  test("on the note's row, names every note of a long draft in the draft's order, each beside the entry it came from", () => {
    const notes = ["a", "b", "c", "d", "e", "f", "g"];

    expect(pressOf([yours], 1, "note", { draft: notes.map((words) => `1: ${words}`).join("\n") })).toEqual({
      unqueue: notes.map((words) => ({ item: 1, by: "user", words })),
    });
  });

  test("on the note's row, names every note the draft queues, so one press takes them all out", () => {
    const press = pressOf([yours], 1, "note", { draft: "1: after lunch\n1: B" });

    expect(press).toEqual({
      unqueue: [
        { item: 1, by: "user", words: "after lunch" },
        { item: 1, by: "user", words: "B" },
      ],
    });
  });

  test("says the row is chosen, and no other", () => {
    const card = layoutOf([loader], 1, "card", { draft: "1.B" });

    expect(card.controls.filter((target) => target.chosen).map((target) => target.key)).toEqual(["test.item-1.option.B"]);
    expect(card.head.chosen).toBe(false);
  });
});

describe("a press that asks for words", () => {
  test("the note's row and the answer in words ask for them, and the fold accepts each once they're given", () => {
    const notePress = pressOf([yours], 1, "note");
    const wordsPress = pressOf([loader], 1, "words");

    expect(notePress).toEqual({ ask: { event: { verb: "note", item: 1, by: "user" }, arg: "words", takes: "words" } });
    expect(wordsPress).toEqual({
      ask: {
        event: { verb: "resolve", item: 1, by: "user", args: { outcome: "answered" } },
        arg: "payload",
        takes: "payload",
      },
    });
    const cases: readonly (readonly [Press | undefined, readonly Entry<ItemShape>[]])[] = [
      [notePress, [yours]],
      [wordsPress, [loader]],
    ];

    for (const [press, log] of cases) {
      const board = fold(MODEL, log);
      const asked = press !== undefined && "ask" in press ? askedWith(press.ask, "for now") : undefined;
      const after = asked === undefined ? board : step(MODEL, board, { ...asked, in: FIRST });

      expect(after.accepted.length).toBe(board.accepted.length + 1);
    }
  });

  test("askedWith gives the words as words to an ask that takes words, and as an answer's words, beside its letters, to one that takes a payload", () => {
    const note = { event: { verb: "note", item: 1, by: "user" }, arg: "words", takes: "words" } as const;
    const answer = {
      event: { verb: "resolve", item: 1, by: "user", args: { outcome: "answered", payload: { letters: ["A"] } } },
      arg: "payload",
      takes: "payload",
    } as const;

    expect(askedWith(note, "soon")).toEqual({ verb: "note", item: 1, by: "user", args: { words: "soon" } });
    expect(askedWith(answer, "soon").args).toEqual({ outcome: "answered", payload: { letters: ["A"], words: "soon" } });
  });

  test("the words' row keeps the letters the draft picks beside the words it asks for", () => {
    expect(pressOf([cleanups], 1, "words", { draft: "1.{A,C}" })).toEqual({
      ask: {
        event: { verb: "resolve", item: 1, by: "user", args: { outcome: "answered", payload: { letters: ["A", "C"] } } },
        arg: "payload",
        takes: "payload",
      },
    });
  });

  test("words that are a pick, given to the answer in words, are refused where they're written, and the ask says it takes a payload", () => {
    const view = viewOf([loader]);
    const press = pressOf([loader], 1, "words");
    const ask = press !== undefined && "ask" in press ? press.ask : undefined;

    expect(ask?.takes).toBe("payload");
    expect(ask === undefined ? undefined : pressedIn(MODEL, GRAMMAR, "", askedWith(ask, "B"), { board: view.board })).toEqual({
      refused: "unstated",
    });
    expect(ask === undefined ? undefined : pressedIn(MODEL, GRAMMAR, "", askedWith(ask, "for now"), { board: view.board })).toEqual({
      draft: "1: for now\n",
    });
  });
});

describe("the status clause", () => {
  const deploy = event("raise", AGENT, {
    args: { kind: "task", owner: AGENT, summary: "Deploy", links: [{ rel: "blocked-by", to: "item:1" }] },
  });

  test("names what the item's links point at, and an item the agent's open item waits on blocks the agent", () => {
    expect(textOf([task("user"), deploy], 1, "line")).toBe(
      "○ ☐ #1 Run the migration · you · blocks the agent · frees #2",
    );
    expect(textOf([task("user"), deploy], 2, "line")).toBe("○ ☐ #2 Deploy · agent · blocked by #1");
  });

  test("reads the target's state from the board: a closed blocker is no blocker, and frees nothing", () => {
    const resolved = event("resolve", "user", { item: 1, args: { outcome: "done" } });

    expect(textOf([task("user"), deploy, resolved], 2, "line")).toBe("○ ☐ #2 Deploy · agent");
    expect(textOf([task("user"), deploy, resolved], 1, "line")).toBe("● ☐ #1 Run the migration · you · done");
  });

  test("reads the linker's state from the board: an open item frees no closed item that waited on it", () => {
    const deployed = event("resolve", AGENT, { item: 2, args: { outcome: "done" } });

    expect(textOf([task("user"), deploy, deployed], 1, "line")).toBe("○ ☐ #1 Run the migration · you");
  });

  test("names a target that's no item by itself, with its live state where it has one", () => {
    const about = task("user", { links: [{ rel: "about", to: "github:o/r#1" }] });

    expect(textOf([about], 1, "line")).toBe("○ ☐ #1 Run the migration · you · about github:o/r#1");
    expect(textOf([about], 1, "line", { statuses: new Map([["github:o/r#1", "open"]]) })).toBe(
      "○ ☐ #1 Run the migration · you · about github:o/r#1 (open)",
    );
  });

  test("draws a target's status from the log as the predicates read it, the board's final one over a live read", () => {
    const waits = task("user", { links: [{ rel: "blocked-by", to: "shell:b1" }] });
    const observed = (status: string) => event("observe", "external:shell", { in: FIRST, args: { target: "shell:b1", status } });

    expect(textOf([waits, observed("running")], 1, "line")).toBe("○ ☐ #1 Run the migration · you · blocked by shell:b1 (running)");
    expect(textOf([waits, observed("failed")], 1, "line", { statuses: new Map([["shell:b1", "running"]]) })).toBe(
      "○ ☐ #1 Run the migration · you · after shell:b1 (failed) ❗",
    );
    expect(textOf([waits, observed("running")], 1, "line", { statuses: new Map([["shell:b1", "killed"]]) })).toBe(
      "○ ☐ #1 Run the migration · you · after shell:b1 (killed) ❗",
    );
  });

  test("names a link an unblocking status acts through by its relation's released label, with the warning mark, once its target's status unblocks the item with a warning; leaves it out once one unblocks it without; and draws every other as it is", () => {
    const waits = task("user", { links: [{ rel: "blocked-by", to: "shell:b1" }] });
    const observed = (status: string) => event("observe", "external:shell", { in: FIRST, args: { target: "shell:b1", status } });
    const about = task("user", { links: [{ rel: "about", to: "github:o/r#12" }] });

    // A running shell behind `blocked-by` still blocks the item.
    expect(textOf([waits, observed("running")], 1, "line")).toBe("○ ☐ #1 Run the migration · you · blocked by shell:b1 (running)");
    // A completed one unblocks it, and warns of nothing.
    expect(textOf([waits, observed("completed")], 1, "line")).toBe("○ ☐ #1 Run the migration · you");
    // A failed or a killed one unblocks it too, but warns, so the clause says so, by the released label.
    expect(textOf([waits, observed("failed")], 1, "line")).toBe("○ ☐ #1 Run the migration · you · after shell:b1 (failed) ❗");
    expect(textOf([waits, observed("killed")], 1, "line")).toBe("○ ☐ #1 Run the migration · you · after shell:b1 (killed) ❗");
    // An `about` link blocks nothing, so a merged pull request is named as it is.
    expect(textOf([about], 1, "line", { statuses: new Map([["github:o/r#12", "merged"]]) })).toBe(
      "○ ☐ #1 Run the migration · you · about github:o/r#12 (merged)",
    );
  });

  test("names a relation's holding links before its released ones, each clause by its own label", () => {
    const waits = task("user", {
      links: [
        { rel: "blocked-by", to: "shell:b1" },
        { rel: "blocked-by", to: "shell:b2" },
        { rel: "blocked-by", to: "shell:b3" },
      ],
    });
    const statuses = new Map([
      ["shell:b1", "failed"],
      ["shell:b2", "running"],
      ["shell:b3", "killed"],
    ]);

    expect(textOf([waits], 1, "line", { statuses })).toBe(
      "○ ☐ #1 Run the migration · you · blocked by shell:b2 (running) · after shell:b1 (failed) ❗, shell:b3 (killed) ❗",
    );
  });

  test("names a released link by its relation's own label, with the warning mark, where the model gives the relation no released name", () => {
    const { released: _, ...unreleased } = MODEL.relations["blocked-by"] ?? { to: [] };
    const model: ItemShape = { ...MODEL, relations: { ...MODEL.relations, "blocked-by": unreleased } };
    const log: readonly Entry<ItemShape>[] = [task("user", { links: [{ rel: "blocked-by", to: "shell:b1" }] })];

    expect(textOf(log, 1, "line", { model, board: fold(model, log), statuses: new Map([["shell:b1", "failed"]]) })).toBe(
      "○ ☐ #1 Run the migration · you · blocked by shell:b1 (failed) ❗",
    );
  });

  test("has a default label for every name the spec's relations read by: each relation's own, its inverse and its released name", () => {
    const names = Object.entries(MODEL.relations).flatMap(([rel, { inverse, released }]) =>
      [rel, inverse, released].flatMap((name) => (name === undefined ? [] : [name])),
    );

    expect(names).toContain("after");
    expect(names.filter((name) => !Object.hasOwn(SETTINGS.labels.relations, name))).toEqual([]);
  });

  test("names a link whose target's status warns without unblocking the item by its relation's own label, with the warning mark: a closed pull request", () => {
    const statuses = new Map([["github:o/r#12", "closed"]]);
    const about = task("user", { links: [{ rel: "about", to: "github:o/r#12" }] });
    const waits = task("user", { links: [{ rel: "blocked-by", to: "github:o/r#12" }] });

    expect(textOf([about], 1, "line", { statuses })).toBe("○ ☐ #1 Run the migration · you · about github:o/r#12 (closed) ❗");
    expect(textOf([waits], 1, "line", { statuses })).toBe("○ ☐ #1 Run the migration · you · blocked by github:o/r#12 (closed) ❗");
  });

  test("names a target by its relation's own label while its link holds, by the released label once its status unblocks the item with a warning, not at all once one unblocks it without, and with the warning mark after every status that warns, for every relation, target type and status the spec gives", () => {
    const { relations } = SPEC_SETTINGS.labels;
    const { word } = SPEC_SETTINGS.labels.separators;
    const mark = `${word}${SPEC_SETTINGS.marks.warns}`;
    const drawn = Object.entries(MODEL.relations).flatMap(([rel, relation]) =>
      sampleTargets(MODEL)
        .filter((to) => relation.to.includes(targetType(MODEL, to)?.of ?? ""))
        .flatMap((to) =>
          Object.entries(targetType(MODEL, to)?.statuses ?? {}).map(([status, rule]) => {
            const linked = task("user", { links: [{ rel, to }] });
            const line = textOf([linked], 1, "line", { statuses: new Map([[to, status]]) });
            const warns = rule.warns === true;
            const target = `${to} (${status})${warns ? mark : ""}`;

            return {
              rel,
              to,
              status,
              unblocks: unblockedThrough(MODEL).includes(rel) && rule.unblocks === true,
              warns,
              held: line.includes(`${relations[rel]}${word}${target}`),
              released: line.includes(`${relations[relation.released ?? rel]}${word}${target}`),
              blocking: line.includes(`${relations[rel]}${word}${to}`),
              named: line.includes(to),
              marked: line.includes(mark),
            };
          }),
        ),
    );

    expect(drawn.filter((each) => each.unblocks && each.blocking)).toEqual([]);
    expect(drawn.filter((each) => each.unblocks && each.warns && !each.released)).toEqual([]);
    expect(drawn.filter((each) => each.unblocks && !each.warns && each.named)).toEqual([]);
    expect(drawn.filter((each) => !each.unblocks && !each.held)).toEqual([]);
    expect(drawn.filter((each) => !each.unblocks && each.warns && !each.marked)).toEqual([]);
    expect(drawn.filter((each) => !each.warns && each.marked)).toEqual([]);
    // Every case the rules tell apart is among them.
    expect(new Set(drawn.map((each) => `${each.unblocks}/${each.warns}`))).toEqual(
      new Set(["true/true", "true/false", "false/true", "false/false"]),
    );
  });

  test("leaves the owner out under a node that already groups by it", () => {
    expect(textOf([task("user"), deploy], 1, "line", { grouped: ["owner"] })).toBe(
      "○ ☐ #1 Run the migration · blocks the agent · frees #2",
    );
  });

  test("parts its words by the settings' separators", () => {
    const settings = renderSettingsOf({
      ...SETTINGS,
      labels: { ...SETTINGS.labels, separators: { label: " = ", list: " + ", word: "_" } },
    });
    const both = event("raise", AGENT, {
      args: {
        kind: "task",
        owner: AGENT,
        summary: "Deploy",
        links: [
          { rel: "blocked-by", to: "item:1" },
          { rel: "blocked-by", to: "item:2" },
        ],
      },
    });

    expect(textOf([task("user"), task("user"), both], 3, "line", { settings })).toBe(
      "○ ☐ #3 Deploy · agent · blocked by_#1 + #2",
    );
    expect(textOf([loader, answered], 1, "line", { settings })).toBe("● 🧠 #1 Which loader to keep · you · answered_B");
    expect(textOf([loader], 1, "line", { settings, draft: "1.B: for now" })).toBe(
      "● 🧠 #1 Which loader to keep · you · queued = B = for now",
    );
  });
});

describe("an item being reassessed", () => {
  const log = [loader, event("reassess", "user", { in: SECOND })];

  test("is drawn dim, at line density, with the clause and no control, wherever it's drawn, a chip too", () => {
    const view = viewOf(log, { running: SECOND });
    const item = itemIn(view, 1);

    for (const density of ["chip", "line", "card"] as const) {
      expect(itemText(item, density, sceneOf(view))).toBe("○ 🧠 #1 Which loader to keep · you · being reassessed");
      expect(render(item, density, sceneOf(view))).toMatchObject({ density: "line", dim: true, controls: [], lines: [] });
    }
    expect(layoutOf(log, 1, "card", { running: FIRST }).controls.length).toBeGreaterThan(0);
  });
});

describe("a field drawn by its type", () => {
  test("a summary's code spans are spans of code, written back between backticks", () => {
    const coded = task("user", { summary: "Run `migrate` now" });

    expect(layoutOf([coded], 1, "chip").head.text).toEqual([
      { text: "Run ", isCode: false },
      { text: "migrate", isCode: true },
      { text: " now", isCode: false },
    ]);
    expect(textOf([coded], 1, "chip")).toBe("○ ☐ #1 Run `migrate` now");
  });
});

describe("a row that takes a press", () => {
  test("a chip or a line opens its item; a control gives its event, and nothing else", () => {
    const card = layoutOf([yours], 1, "card");

    expect(layoutOf([yours], 1, "chip").head.press).toEqual({ open: 1 });
    expect(card.head.press).toEqual({ open: 1 });
    expect(card.controls.map((target) => target.press)).toEqual([
      { event: { verb: "resolve", item: 1, by: "user", args: { outcome: "done" } } },
      { event: { verb: "resolve", item: 1, by: "user", args: { outcome: "dropped" } } },
      { event: { verb: "start", item: 1, by: "user" } },
      { event: { verb: "assign", item: 1, by: "user", args: { owner: "agent" } } },
      { ask: { event: { verb: "note", item: 1, by: "user" }, arg: "words", takes: "words" } },
    ]);
  });

  test("an option gives its answer, its letter the payload's", () => {
    const [first] = layoutOf([loader], 1, "card").controls;

    expect(first?.press).toEqual({
      event: { verb: "resolve", item: 1, by: "user", args: { outcome: "answered", payload: { letters: ["A"] } } },
    });
    expect(first?.lead).toEqual(["🔘", "A"]);
    expect(first?.under).toEqual([
      { lead: "➕", text: [{ text: "faster cold starts", isCode: false }] },
      { lead: "➖", text: [{ text: "disk use", isCode: false }] },
    ]);
  });

  test("is keyed by the site it's drawn in, so one item drawn in two sites keys its rows apart", () => {
    const pane = layoutOf([yours], 1, "card", { site: "pane" });
    const reply = layoutOf([yours], 1, "card", { site: "reply-9efb08a1" });

    expect([pane.head.key, pane.controls[0]?.key]).toEqual(["pane.item-1", "pane.item-1.control.done"]);
    expect([reply.head.key, reply.controls[0]?.key]).toEqual(["reply-9efb08a1.item-1", "reply-9efb08a1.item-1.control.done"]);
  });

  test("keys a control, an option and the answer in words apart by their role, so a control named `words` or as a letter shares no key with a row of the card", () => {
    const withdraw = MODEL.controls["withdraw"];
    const handOver = MODEL.controls["hand-over"];
    const clashing: ItemShape = {
      ...MODEL,
      controls: { ...MODEL.controls, ...(withdraw === undefined || handOver === undefined ? {} : { words: withdraw, B: handOver }) },
    };
    const view = { ...viewOf([loader]), model: clashing };
    const keys = render(itemIn(view, 1), "card", sceneOf(view)).controls.map((target) => target.key);

    expect(keys).toEqual(expect.arrayContaining(["test.item-1.option.B", "test.item-1.words", "test.item-1.control.words", "test.item-1.control.B"]));
    expect(new Set(keys).size).toBe(keys.length);
  });

  test("a control with no setting is drawn by its name, its label lined up with the others' under blanks as wide as their marks", () => {
    const settings = renderSettingsOf(SETTINGS);
    const { done: _done, ...rest } = settings.controls;
    const card = textOf([yours], 1, "card", { settings: { ...settings, controls: rest } });

    expect(card.split("\n").slice(2, 4)).toEqual(["       done", "    🚫 Skip"]);
  });
});

describe("one layout function for every control", () => {
  const control: Control = {
    key: "k",
    label: [{ text: "Done", isCode: false }],
    under: [],
    press: { open: 1 },
    chosen: false,
  };

  test("takes a control and its mark, and nothing else", () => {
    expect(controlRow.length).toBe(2);
    expect(controlRow(control, "✅")).toEqual({
      key: "k",
      lead: ["✅"],
      text: control.label,
      under: [],
      press: { open: 1 },
      chosen: false,
    });
    expect(controlRow({ ...control, letter: "B" }, "🔘").lead).toEqual(["🔘", "B"]);
  });

  test("whose control names no item, kind or preset", () => {
    // Each line fails to type-check if `Control` gains the field.
    const noItem: "item" extends keyof Control ? false : true = true;
    const noKind: "kind" extends keyof Control ? false : true = true;
    const noPreset: "preset" extends keyof Control ? false : true = true;

    expect([noItem, noKind, noPreset]).toEqual([true, true, true]);
  });
});

describe("the special cases", () => {
  test("are looked up in a table whose keys are the spec's `special` names, and no other", () => {
    expect(Object.keys(SPECIAL).toSorted()).toEqual(Object.keys(SPEC.item.special).toSorted());
  });
});

describe("the settings a card is drawn with", () => {
  test("give every control of the spec that fires an item's event its emoji and label, by the control's name", () => {
    const { controls } = renderSettingsOf(SETTINGS);
    const onItems = Object.entries(SPEC.item.controls).filter(
      ([, control]) => (SPEC.item.events[control.event] as { scope?: string }).scope !== "session",
    );

    expect(onItems.length).toBeGreaterThan(0);
    for (const [name] of onItems) {
      expect(controls[name]).toEqual(SETTINGS.actions[name as keyof Settings["actions"]]);
    }
  });

  test("hold no list's actions among the controls", () => {
    expect(Object.keys(renderSettingsOf(SETTINGS).controls)).not.toContain("todo");
  });
});

describe("the text form", () => {
  test("writes a lead's parts parted by a space, and the lines under a row under its text", () => {
    expect(leadText(["🔘", "A"])).toBe("🔘 A");
    const layout: Layout = {
      item: 1,
      density: "card",
      dim: false,
      head: {
        key: "h",
        lead: ["○", "☐", "#1"],
        text: [{ text: "Ship", isCode: false }],
        under: [],
        press: { open: 1 },
        chosen: false,
      },
      lines: [[{ text: "Why", isCode: false }]],
      controls: [
        {
          key: "c",
          lead: ["🔘", "A"],
          text: [{ text: "Now", isCode: false }],
          under: [{ lead: "➕", text: [{ text: "soon", isCode: false }] }],
          press: { open: 1 },
          chosen: false,
        },
      ],
    };

    expect(layoutText(layout)).toBe(["○ ☐ #1 Ship", "    Why", "    🔘 A Now", "         ➕ soon"].join("\n"));
  });
});

describe("drawing every item of a board", () => {
  // Tasks each blocked by the one before, and decisions among them, the
  // draft queuing a few: a renderer that parses the draft, projects it or
  // scans the board once per item grows with the square of the items. The
  // draft is held to the same three lines at every size, so the test
  // measures the renderer's cost in the items alone: stepping each of the
  // draft's entries onto the board costs the fold time in the board's
  // size, so a draft grown with the items would measure the fold's cost,
  // not the renderer's.
  const sized = (n: number): RenderView<ItemShape> =>
    viewOf(
      Array.from({ length: n }, (_, k) =>
        k % 3 === 2 ? decision() : task("user", k === 0 ? {} : { links: [{ rel: "blocked-by", to: `item:${k}` }] }),
      ),
      { draft: "1 done\n3.B\n2: after lunch" },
    );

  test("costs time near linear in the items, the view read once into a scene", () => {
    const grew = growth(
      (view: RenderView<ItemShape>) => {
        const scene = sceneOf(view);

        return view.board.items.map((item) => render(item, "card", scene));
      },
      sized,
      300,
      { repeats: 2 },
    );

    expect(grew).toBeGreaterThan(LINEAR_GROWTH.least);
    expect(grew).toBeLessThan(LINEAR_GROWTH.most);
  });
});
