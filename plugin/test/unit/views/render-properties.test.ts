// The renderer's invariants, each a property over random logs of the
// spec's item model and of the fixture model with other names, with a
// random draft queuing the person's events and a random running turn: a
// card's controls are the transitions the person may fire, one each, and
// each press is what the fold accepts, or asks for the words it accepts,
// or takes a queued event out, and the draft writer writes it into the
// view's draft against the view's board; every control is one row, alone on its
// line, opening on its own emoji or the chosen mark, laid out by the one
// function; every row with a press holds its lead in its target; and each
// density holds the one before it.

import { describe, test } from "node:test";
import { isDeepStrictEqual } from "node:util";
import { expect } from "expect";
import fc from "fast-check";

import type { Board } from "../../../src/items/board.ts";
import { derived } from "../../../src/items/derived.ts";
import { pressedIn, referenceOf, withEventIn, withoutEventIn, withoutWordsIn } from "../../../src/items/draft-references.ts";
import { fold, step } from "../../../src/items/fold.ts";
import { ARG_TYPE, answerRuleOf, argOfType } from "../../../src/protocol/item-model.ts";
import { GRAMMAR } from "../../../src/protocol/reference-grammar.ts";
import { eventsIn } from "../../../src/protocol/references.ts";
import type { PersonEntry } from "../../../src/protocol/references.ts";
import { SPEC } from "../../../src/protocol/spec.ts";
import { askedWith, cardControls, controlRow, DENSITIES, render, sceneOf, SPECIAL } from "../../../src/views/render.ts";
import type { Layout, PersonEvent, Press, RenderSettings, RenderView, Target } from "../../../src/views/render.ts";
import { layoutText, leadText, spansText } from "../../../src/views/render-text.ts";
import type { EventOf, ItemOf, ItemShape, ItemWords, Json } from "../../../types/index.d.ts";
import { TURNS, logArb } from "../../fixtures/events.ts";
import { RENAMED_ITEM } from "../../fixtures/item-spec.ts";
import { RENAMED_SETTINGS, SPEC_SETTINGS } from "../../fixtures/render.ts";

const MODELS: readonly Readonly<{ name: string; model: ItemShape; settings: RenderSettings }>[] = [
  { name: "the spec's", model: SPEC.item, settings: SPEC_SETTINGS },
  { name: "the fixture's, with other names", model: RENAMED_ITEM, settings: RENAMED_SETTINGS },
];

const RUNS = { numRuns: 200 } as const;

const SITE = "site";

/** The words the person writes where a transition takes words. */
const WORDS = "some words";

type Item = ItemOf<ItemShape>;

/** One transition the person may fire on an item: the part of its row's key, and the entry the person writes for it, words given. */
type Transition = Readonly<{ part: string; entry: PersonEvent }>;

/** The person's event on an item, its arguments left out where it gives none. */
const pressed = (model: ItemShape, verb: string, item: number, args: Readonly<Record<string, Json>>): PersonEvent => ({
  verb,
  item,
  by: model.person,
  ...(Object.keys(args).length === 0 ? {} : { args }),
});

/** Whether the fold, stepping the entry onto the board, accepts it on the item itself, rather than refusing it or turning it to another item. */
const accepts = (model: ItemShape, board: Board<ItemShape>, entry: PersonEvent, id: number): boolean => {
  const after = step(model, board, { ...entry, in: TURNS[0] } as EventOf<ItemShape>);

  return after.accepted.length > board.accepted.length && after.accepted.at(-1)?.item === id;
};

/**
 * The transitions the person may fire on an item, as the fold accepts
 * them: where the model answers a question, each option's letter, then the
 * answer in words; then each of the model's controls, with words where
 * its event takes them. Worked out from the fold's guards alone.
 */
const firable = (model: ItemShape, board: Board<ItemShape>, item: Item): readonly Transition[] => {
  const rule = answerRuleOf(model);
  const answer = (payload: Json): PersonEvent =>
    pressed(model, rule?.verb ?? "", item.id, { [rule?.outcomeArg ?? ""]: rule?.outcome ?? "", [rule?.payloadArg ?? ""]: payload });
  const answers =
    rule === undefined || item.response === undefined
      ? []
      : [
          ...item.response.options.map((option) => ({ part: option.letter, entry: answer({ letters: [option.letter] }) })),
          { part: "words", entry: answer({ words: WORDS }) },
        ];
  const controls = Object.entries(model.controls).map(([name, control]) => {
    const event = model.events[control.event];
    const arg = control.form === undefined || event === undefined ? undefined : argOfType(event, ARG_TYPE.words);

    return {
      part: name,
      entry: pressed(model, control.event, item.id, { ...control.args, ...(arg === undefined ? {} : { [arg]: WORDS }) }),
    };
  });

  return [...answers, ...controls].filter((each) => accepts(model, board, each.entry, item.id));
};

/** The draft's entries, as the fold reads them pending, in the running turn. */
const pendingOf = (model: ItemShape, draft: string, running: string | undefined): readonly (EventOf<ItemShape> | ItemWords)[] =>
  eventsIn(model, GRAMMAR, draft).map(({ entry }) => ({ ...entry, in: running ?? "" }) as EventOf<ItemShape> | ItemWords);

/** A draft's entry the fold accepts on an item: the entry as the parse read it, and the event it was accepted as. */
type Queued = Readonly<{ entry: PersonEntry<ItemShape>; event: EventOf<ItemShape> }>;

/** The draft's entries the fold accepts on the item `id`, each stepped onto the board in turn. */
const queuedOn = (model: ItemShape, board: Board<ItemShape>, view: RenderView<ItemShape>, id: number): readonly Queued[] =>
  eventsIn(model, GRAMMAR, view.draft).reduce<Readonly<{ board: Board<ItemShape>; queued: readonly Queued[] }>>(
    (sofar, { entry }) => {
      const after = step(model, sofar.board, { ...entry, in: view.running ?? "" } as EventOf<ItemShape> | ItemWords, view);
      const added = after.accepted.slice(sofar.board.accepted.length).filter((accepted) => accepted.item === id);

      return { board: after, queued: [...sofar.queued, ...added.map((accepted) => ({ entry, event: accepted.event }))] };
    },
    { board, queued: [] },
  ).queued;

/** Whether a special case that holds an item to a line holds of it, by its derived field. */
const isHeld = (model: ItemShape, board: Board<ItemShape>, view: RenderView<ItemShape>, item: Item): boolean => {
  const fields = derived(model, board, item.id, { ...view, pending: pendingOf(model, view.draft, view.running) });

  return Object.entries(model.special).some(
    ([name, special]) =>
      special.field === undefined &&
      (SPECIAL as Readonly<Record<string, { holds: boolean }>>)[name]?.holds === true &&
      fields[name] === true,
  );
};

/** Words that stand in for an option's letter in a reference of words, replaced once it's written. */
const STAND_IN = "stand-in";

/**
 * A line the person types by hand, as the writer never writes it: a
 * transition's reference alone, which may repeat one the draft already
 * holds, on an even pick; an option's letter typed as words, `1: A`, on an
 * odd one; none where the item has neither.
 */
const typedLine = (model: ItemShape, board: Board<ItemShape>, item: Item, pick: number): readonly string[] => {
  const choices = firable(model, board, item);
  const choice = choices[pick % Math.max(1, choices.length)];
  const options = item.response?.options ?? [];
  const letter = options[pick % Math.max(1, options.length)]?.letter;
  const line =
    pick % 2 === 0
      ? choice === undefined
        ? undefined
        : referenceOf(model, GRAMMAR, choice.entry, { board })
      : letter === undefined
        ? undefined
        : referenceOf(model, GRAMMAR, { item: item.id, by: model.person, words: STAND_IN }, { board })?.replace(STAND_IN, letter);

  return line === undefined ? [] : [line];
};

/**
 * A random view of a random log: a draft of the person's entries on its
 * items, each one they may fire, written by the writer, then lines typed
 * by hand after them; and a running turn or none.
 */
const viewArb = (model: ItemShape, settings: RenderSettings): fc.Arbitrary<RenderView<ItemShape>> =>
  fc
    .tuple(
      logArb(model),
      fc.array(fc.nat(), { maxLength: 4 }),
      fc.array(fc.nat(), { maxLength: 3 }),
      fc.option(fc.constantFrom(...TURNS), { nil: undefined }),
    )
    .map(([log, picks, typed, running]) => {
      const board = fold(model, log);
      const itemOf = (pick: number) => board.items[pick % Math.max(1, board.items.length)];
      const written = picks.reduce((sofar, pick) => {
        const item = itemOf(pick);
        const choices = item === undefined ? [] : firable(model, board, item);
        const choice = choices[pick % Math.max(1, choices.length)];

        return choice === undefined ? sofar : withEventIn(model, GRAMMAR, sofar, choice.entry, { board });
      }, "");
      const lines = typed.flatMap((pick) => {
        const item = itemOf(pick);

        return item === undefined ? [] : typedLine(model, board, item, pick);
      });
      const draft = [written.trimEnd(), ...lines].filter((line) => line !== "").join("\n");

      return { site: SITE, model, board, draft, settings, ...(running === undefined ? {} : { running }) };
    });

/** The part of a row's key after the item's: a control's name, an option's letter, or `words`. */
const partOf = (target: Target, id: number): string => target.key.slice(`${SITE}.item-${id}.`.length);

/** The emoji a row's part opens on while the draft doesn't pick it: its control's, its option kind's, or the answer in words'. */
const ownEmoji = (settings: RenderSettings, item: Item, part: string): string =>
  part === "words"
    ? settings.answer.emoji
    : (settings.controls[part]?.emoji ??
      Object.values(SPEC.options.kinds).find((kind) => kind.picks === item.response?.picks)?.glyph ??
      "");

/** Whether the draft picks a row's part: a queued event its control gives, its option's letter in the queued answer, or the answer's words. */
const isPicked = (model: ItemShape, queued: readonly EventOf<ItemShape>[], part: string): boolean => {
  const rule = answerRuleOf(model);
  const answers = queued.flatMap((event) => {
    const payload =
      event.verb === rule?.verb && event.args?.[rule.outcomeArg] === rule.outcome ? event.args?.[rule.payloadArg] : undefined;

    return typeof payload === "object" && payload !== null
      ? [payload as Readonly<{ letters?: readonly string[]; words?: string }>]
      : [];
  });
  const control = model.controls[part];

  return part === "words"
    ? answers.some((answer) => (answer.words ?? "") !== "")
    : control === undefined
      ? answers.some((answer) => (answer.letters ?? []).includes(part))
      : queued.some(
          (event) =>
            event.verb === control.event &&
            Object.entries(control.args ?? {}).every(([arg, value]) => event.args?.[arg] === value),
        );
};

/**
 * Whether a press is one the fold takes, asked of `board`, the board as
 * the log has it, with none of the draft's entries stepped onto it, since
 * a press's entry takes the place of the draft's own on its item: an
 * event it accepts on the item as given; an ask whose event it accepts
 * once the words are in, and not before; an entry of the draft, as its
 * parse reads it, that the fold accepts on the item, to take out or to
 * take its words off; or the item itself, to open.
 */
const isTaken = (model: ItemShape, board: Board<ItemShape>, queued: readonly Queued[], item: Item, press: Press): boolean =>
  "open" in press
    ? press.open === item.id
    : "event" in press
      ? accepts(model, board, press.event, item.id)
      : "ask" in press
        ? !isDeepStrictEqual(askedWith(press.ask, WORDS), press.ask.event) && accepts(model, board, askedWith(press.ask, WORDS), item.id)
        : ("unqueue" in press ? press.unqueue : [press.unsay]).length > 0 &&
          ("unqueue" in press ? press.unqueue : [press.unsay]).every((entry) =>
            queued.some((each) => isDeepStrictEqual(each.entry, entry)),
          );

/** The draft after a take-back press, as the writer takes it, against the board as the log has it, each entry in turn; undefined for any other press. */
const takenBack = (model: ItemShape, view: RenderView<ItemShape>, press: Press): string | undefined =>
  "unqueue" in press
    ? press.unqueue.reduce((draft, entry) => withoutEventIn(model, GRAMMAR, draft, entry, { board: view.board }), view.draft)
    : "unsay" in press
      ? withoutWordsIn(model, GRAMMAR, view.draft, press.unsay, { board: view.board })
      : undefined;

/** The line of a layout's text form each row a press reaches opens on, in `targetsOf`'s order: the head's first, then each control's. */
const rowStarts = (layout: Layout): readonly number[] => {
  const above = rowHeight(layout.head) + layout.lines.reduce((sum, spans) => sum + heightOf(spansText(spans)), 0);

  return [0, ...layout.controls.map((_, n) => above + layout.controls.slice(0, n).reduce((at, each) => at + rowHeight(each), 0))];
};

/** How many lines a text takes. */
const heightOf = (text: string): number => text.split("\n").length;

/** How many lines a row takes in the text form: its text's, and each line's under it. */
const rowHeight = (target: Target): number =>
  heightOf(spansText(target.text)) + target.under.reduce((sum, under) => sum + heightOf(spansText(under.text)), 0);

/** Every row of a layout a press reaches: its head and its controls. */
const targetsOf = (layout: Layout): readonly Target[] => [layout.head, ...layout.controls];

describe("the renderer's invariants", () => {
  for (const { name, model, settings } of MODELS) {
    describe(`over ${name} item model`, () => {
      test("the random views draw drafts that pick rows, with lines typed by hand that name an item twice, and running turns that hold items being reassessed", () => {
        const views = fc.sample(viewArb(model, settings), { numRuns: 300, seed: 1 });
        const drawn = views.map((view) => {
          const scene = sceneOf(view);

          return view.board.items.map((item) => render(item, "card", scene));
        });

        expect(drawn.flat().some((layout) => layout.controls.some((target) => target.chosen))).toBe(true);
        expect(
          views.some((view) => {
            const items = eventsIn(model, GRAMMAR, view.draft).map(({ entry }) => entry.item);

            return new Set(items).size < items.length;
          }),
        ).toBe(true);
        expect(drawn.flat().some((layout) => layout.density === "line")).toBe(true);
        expect(views.some((view) => view.running !== undefined)).toBe(true);
      });

      test("a card's controls are the transitions the person may fire on it, as the fold accepts them, one control each, whatever the draft queues", () => {
        fc.assert(
          fc.property(viewArb(model, settings), (view) => {
            const scene = sceneOf(view);

            return view.board.items.every((item) => {
              const parts = render(item, "card", scene).controls.map((target) => partOf(target, item.id));
              const expected = isHeld(model, view.board, view, item) ? [] : firable(model, view.board, item).map((each) => each.part);

              return isDeepStrictEqual(parts, expected);
            });
          }),
          RUNS,
        );
      });

      test("each press is one the fold takes: accepted as given, accepted once the words it asks for are in, a queued event to take out, or its own item to open", () => {
        fc.assert(
          fc.property(viewArb(model, settings), (view) => {
            const scene = sceneOf(view);

            return view.board.items.every((item) => {
              const queued = queuedOn(model, view.board, view, item.id);

              return DENSITIES.every((density) =>
                targetsOf(render(item, density, scene)).every((target) =>
                  isTaken(model, view.board, queued, item, target.press),
                ),
              );
            });
          }),
          RUNS,
        );
      });

      test("each press the draft writer writes into the view's draft, against the view's board as the log has it: an event or a completed ask written in, never refused, and a take-back leaving its row no longer picked by the fold's reading", () => {
        fc.assert(
          fc.property(viewArb(model, settings), (view) => {
            const scene = sceneOf(view);
            const writing = { board: view.board };

            return view.board.items.every((item) =>
              DENSITIES.every((density) =>
                targetsOf(render(item, density, scene)).every((target) => {
                  const { press } = target;
                  const after = takenBack(model, view, press);

                  return "event" in press
                    ? "draft" in pressedIn(model, GRAMMAR, view.draft, press.event, writing)
                    : "ask" in press
                      ? "draft" in pressedIn(model, GRAMMAR, view.draft, askedWith(press.ask, WORDS), writing)
                      : after === undefined ||
                        (after !== view.draft &&
                          !isPicked(
                            model,
                            queuedOn(model, view.board, { ...view, draft: after }, item.id).map((each) => each.event),
                            partOf(target, item.id),
                          ));
                }),
              ),
            );
          }),
          RUNS,
        );
      });

      test("with nothing queued, every press gives its transition's event, the words it takes asked for rather than given", () => {
        fc.assert(
          fc.property(viewArb(model, settings), (drafted) => {
            const view = { ...drafted, draft: "" };
            const scene = sceneOf(view);

            return view.board.items.every((item) =>
              render(item, "card", scene).controls.every((target) => {
                const transition = firable(model, view.board, item).find((each) => each.part === partOf(target, item.id));
                const press = target.press;

                return (
                  transition !== undefined &&
                  ("event" in press
                    ? isDeepStrictEqual(press.event, transition.entry)
                    : "ask" in press && isDeepStrictEqual(askedWith(press.ask, WORDS), transition.entry))
                );
              }),
            );
          }),
          RUNS,
        );
      });

      test("a closed item offers reopen alone", () => {
        const reopen = Object.entries(model.controls).find(([, control]) =>
          model.events[control.event]?.from?.every((state) => model.states[state]?.category === "closed"),
        );

        fc.assert(
          fc.property(viewArb(model, settings), (view) => {
            const scene = sceneOf(view);

            return view.board.items
              .filter((item) => model.states[item.state]?.category === "closed")
              .every((item) =>
                isDeepStrictEqual(
                  render(item, "card", scene).controls.map((target) => partOf(target, item.id)),
                  [reopen?.[0]],
                ),
              );
          }),
          RUNS,
        );
      });

      test("each control of a card is one row, alone on its line, opening on its own emoji, or the chosen mark where the draft picks it, laid out by the one function", () => {
        fc.assert(
          fc.property(viewArb(model, settings), (view) => {
            const scene = sceneOf(view);

            return view.board.items.every((item) => {
              const card = render(item, "card", scene);
              const queued = queuedOn(model, view.board, view, item.id);
              const lines = layoutText(card).split("\n");
              const [, ...starts] = rowStarts(card);
              const keys = card.controls.map((target) => target.key);

              return (
                isDeepStrictEqual(
                  card.controls,
                  cardControls(item, scene).map(({ control, mark }) => controlRow(control, mark)),
                ) &&
                // On the layout: one target per control, each its own key,
                // its lead one mark and, for an option, its letter alone.
                new Set(keys).size === keys.length &&
                card.controls.every((target, n) => {
                  const part = partOf(target, item.id);
                  const picked = isPicked(
                    model,
                    queued.map((each) => each.event),
                    part,
                  );
                  const isOption = (item.response?.options ?? []).some((option) => option.letter === part);

                  return (
                    target.chosen === picked &&
                    isDeepStrictEqual(target.lead.slice(1), isOption ? [part] : []) &&
                    (target.lead[0] ?? "").trimEnd() === (picked ? settings.marks.chosen : ownEmoji(settings, item, part)) &&
                    lines[starts[n] ?? -1] === `    ${leadText(target.lead)} ${spansText(target.text).split("\n")[0] ?? ""}`
                  );
                })
              );
            });
          }),
          RUNS,
        );
      });

      test("every row with a press, at every density, holds its lead inside its target: keyed by its site and item, its lead's parts none empty, written at the start of the row's own line", () => {
        fc.assert(
          fc.property(viewArb(model, settings), (view) => {
            const scene = sceneOf(view);

            return view.board.items.every((item) =>
              DENSITIES.every((density) => {
                const layout = render(item, density, scene);
                const lines = layoutText(layout).split("\n");
                const starts = rowStarts(layout);

                return targetsOf(layout).every(
                  (target, n) =>
                    target.key.startsWith(`${SITE}.item-${item.id}`) &&
                    target.lead.length > 0 &&
                    target.lead.every((part) => part !== "") &&
                    (lines[starts[n] ?? -1] ?? "").trimStart().startsWith(`${leadText(target.lead).trimStart()} `),
                );
              }),
            );
          }),
          RUNS,
        );
      });

      test("a card's layout holds its line's, and a line's its chip's", () => {
        fc.assert(
          fc.property(viewArb(model, settings), (view) => {
            const scene = sceneOf(view);

            return view.board.items.every((item) => {
              const [chip, line, card] = DENSITIES.map((density) => render(item, density, scene));

              return (
                chip !== undefined &&
                line !== undefined &&
                card !== undefined &&
                isDeepStrictEqual(card.head, line.head) &&
                isDeepStrictEqual(line.head.lead, chip.head.lead) &&
                isDeepStrictEqual(line.head.press, chip.head.press) &&
                isDeepStrictEqual(line.head.text.slice(0, chip.head.text.length), chip.head.text) &&
                chip.lines.length === 0 &&
                chip.controls.length === 0 &&
                line.lines.length === 0 &&
                line.controls.length === 0 &&
                chip.dim === line.dim &&
                line.dim === card.dim
              );
            });
          }),
          RUNS,
        );
      });
    });
  }

  test("the line and the card hold the chip's text", () => {
    const board = fold(SPEC.item, [
      {
        verb: "raise",
        by: "agent:main",
        in: "t",
        args: { kind: "task", owner: "user", summary: "Ship it" },
      },
    ]);
    const [item] = board.items;
    const scene = sceneOf({ site: SITE, model: SPEC.item, board, draft: "", settings: SPEC_SETTINGS });

    expect(item).toBeDefined();
    const texts = DENSITIES.map((density) => (item === undefined ? "" : layoutText(render<ItemShape>(item, density, scene))));

    expect(texts[1]?.startsWith(texts[0] ?? "-")).toBe(true);
    expect(texts[2]?.startsWith(texts[1] ?? "-")).toBe(true);
  });
});
