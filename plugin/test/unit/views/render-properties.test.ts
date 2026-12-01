// The renderer's invariants, each a property over random logs of the
// spec's item model and of the fixture model with other names, with a
// random draft queuing the person's events and a random running turn: a
// card's controls are the transitions the person may fire, one each, and
// each press is what the fold accepts, or asks for the words it accepts,
// or takes a queued event, a letter or the words back, and the draft
// writer writes it into the view's draft against the view's board; every
// control is one row, alone on its line, opening on its own emoji, or an
// option the draft picks on the chosen mark, laid out by the one
// function; every row with a press holds its lead in its target; and each
// density holds the one before it.

import { describe, test } from "node:test";
import { isDeepStrictEqual } from "node:util";
import { expect } from "expect";
import fc from "fast-check";

import { acceptedCount, boardAccepted, boardItems, boardRefused, itemAt, itemCount, refusedCount } from "../../../src/items/board.ts";
import type { Board, Entry, Refusal } from "../../../src/items/board.ts";
import { derived } from "../../../src/items/derived.ts";
import { closingRelations } from "../../../src/items/links.ts";
import {
  pressedIn,
  referenceOf,
  withEventIn,
  withoutAnswerWordsIn,
  withoutEventIn,
  withoutLetterIn,
} from "../../../src/items/draft-references.ts";
import type { TakenBack } from "../../../src/items/draft-references.ts";
import { fold, step } from "../../../src/items/fold.ts";
import { brokenBy } from "../../../src/items/predicates.ts";
import { answerReadingOf, lettersOf } from "../../../src/items/shapes.ts";
import { isObject } from "../../../src/json/fields.ts";
import type { Fields } from "../../../src/json/fields.ts";
import { ANSWER_WORDS, ARG_TYPE, answerRuleOf, argOfType, creates, eventOfWords } from "../../../src/protocol/item-model.ts";
import { GRAMMAR } from "../../../src/protocol/reference-grammar.ts";
import { eventsIn } from "../../../src/protocol/references.ts";
import type { PersonEntry } from "../../../src/protocol/references.ts";
import { SPEC } from "../../../src/protocol/spec.ts";
import { LAYOUT } from "../../../src/views/layout.ts";
import { askedWith, cardControls, controlRow, DENSITIES, render, sceneOf, shownMark, SPECIAL } from "../../../src/views/render.ts";
import type { Layout, PersonEvent, Press, RenderSettings, RenderView, Target } from "../../../src/views/render.ts";
import { layoutText, leadOf, rowLeadText, spansText } from "../../../src/views/render-text.ts";
import { cellWidth, widestCells } from "../../../src/text/cells.ts";
import type { EventOf, ItemOf, ItemShape, ItemWords, Json } from "../../../types/index.d.ts";
import { TURNS, actorsOf, logArb } from "../../fixtures/events.ts";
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

/** One transition the person may fire on an item: the part of its row's key, its role then its name, and the entry the person writes for it, words given. */
type Transition = Readonly<{ part: string; entry: PersonEvent }>;

/** A row's part of its key: a control's, `control.<name>`; an option's, `option.<letter>`; the answer in words', `words`. */
const CONTROL = "control";
const OPTION = "option";
const WORDS_ROW = "words";

/** A part's role and its name among the rows of that role. */
const roleOf = (part: string): Readonly<{ role: string; name: string }> => {
  const [role = "", ...name] = part.split(".");

  return { role, name: name.join(".") };
};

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

  return acceptedCount(after) > acceptedCount(board) && boardAccepted(after).at(-1)?.item === id;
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
          ...item.response.options.map((option) => ({ part: `${OPTION}.${option.letter}`, entry: answer({ letters: [option.letter] }) })),
          { part: WORDS_ROW, entry: answer({ words: WORDS }) },
        ];
  // A control whose `when` names kinds is drawn on an item of those alone.
  const drawn = Object.entries(model.controls).filter(([, control]) => control.when?.kind === undefined || control.when.kind.includes(item.kind));
  const controls = drawn.map(([name, control]) => {
    const event = model.events[control.event];
    const arg = control.form === undefined || event === undefined ? undefined : argOfType(event, ARG_TYPE.words);

    return {
      part: `${CONTROL}.${name}`,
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
      const added = boardAccepted(after, acceptedCount(sofar.board)).filter((accepted) => accepted.item === id);

      return { board: after, queued: [...sofar.queued, ...added.map((accepted) => ({ entry, event: accepted.event }))] };
    },
    { board, queued: [] },
  ).queued;

/** An entry of the draft the fold refuses, and its refusal. */
type Rejected = Readonly<{ entry: PersonEntry<ItemShape>; refusal: Refusal<ItemShape> }>;

/** The draft's entries the fold refuses, each stepped onto the board in turn, in the draft's order. */
const refusedIn = (model: ItemShape, view: RenderView<ItemShape>): readonly Rejected[] =>
  eventsIn(model, GRAMMAR, view.draft).reduce<Readonly<{ board: Board<ItemShape>; refused: readonly Rejected[] }>>(
    (sofar, { entry }) => {
      const after = step(model, sofar.board, { ...entry, in: view.running ?? "" } as EventOf<ItemShape> | ItemWords, view);

      return { board: after, refused: [...sofar.refused, ...boardRefused(after, refusedCount(sofar.board)).map((refusal) => ({ entry, refusal }))] };
    },
    { board: view.board, refused: [] },
  ).refused;

/** The status clause's parts of an item's head, as its text holds them after its summary. */
const clausesOf = (layout: Layout): readonly string[] =>
  layout.head.text
    .filter((span) => !span.isCode)
    .map((span) => span.text)
    .filter((text) => text.startsWith(LAYOUT.divider))
    .map((text) => text.slice(LAYOUT.divider.length));

/** The answer an event gives, by the model's answer rule: its payload; none for any other event. */
const answerPayloadOf = (model: ItemShape, event: EventOf<ItemShape>): Fields | undefined =>
  ((rule) =>
    ((payload) => (isObject(payload) ? payload : undefined))(
      rule === undefined || event.verb !== rule.verb || event.args?.[rule.outcomeArg] !== rule.outcome ? undefined : event.args?.[rule.payloadArg],
    ))(answerRuleOf(model));

/** An answer as typed: its letters, one alone or in the grammar's braces parted by its separator, then its words after the label separator. */
const answerTyped = (settings: RenderSettings, payload: Fields): string =>
  ((letters) =>
    [
      letters.length < 2 ? letters.join("") : `${GRAMMAR.letters.braces.open}${letters.join(GRAMMAR.letters.separator)}${GRAMMAR.letters.braces.close}`,
      typeof payload["words"] === "string" ? payload["words"] : "",
    ]
      .filter((part) => part !== "")
      .join(settings.labels.separators.label))(Array.isArray(payload["letters"]) ? payload["letters"].map(String) : []);

/** An event as typed by the control that gives it: the control's word, or its name where it has none; the verb where no control gives it. */
const controlTyped = (model: ItemShape, event: EventOf<ItemShape>): string =>
  ((control) => (control === undefined ? event.verb : (control[1].word ?? control[0])))(
    Object.entries(model.controls).find(
      ([, each]) => each.event === event.verb && Object.entries(each.args ?? {}).every(([name, value]) => event.args?.[name] === value),
    ),
  );

/**
 * What a refused entry's part of the refused clause says was typed, by the
 * test's own reading: words that decide no event as they are; an answer as
 * `answerTyped` reads it; any other event as `controlTyped` reads it.
 */
const typedOf = (model: ItemShape, settings: RenderSettings, event: EventOf<ItemShape> | ItemWords): string =>
  !("verb" in event)
    ? event.words
    : ((payload) => (payload === undefined ? controlTyped(model, event) : answerTyped(settings, payload)))(answerPayloadOf(model, event));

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

/** Words of a second answer, other than those the writer gives an answer in words. */
const OTHER_WORDS = "other words";

/** Words another item's reference opens a line with, before a reference between words, and those after it. */
const BEFORE = "rotated it";
const AFTER = "thanks";

/** Words a transition's reference between words is written with. */
const WHY = "why";

/**
 * A line the person types by hand, as the writer never writes it, by the
 * pick's remainder by seven: a transition's reference alone, which may
 * repeat one the draft already holds; an option's letter typed as words,
 * `1: A`; an answer in other words, `1: other words`; an answer picking
 * two letters, its first two options', `1.{A,B}`, whatever the response
 * picks; a transition's reference between another item's words and more,
 * `2: rotated it, 1 done, thanks`, which the writer can't take off its
 * line without running the words on; the same with words of its own,
 * `2: rotated it, 1 done: why, thanks`, where its event takes words; or
 * the letter after its last option's typed as words, `1: C`, which the
 * fold refuses as no option; none where the item has none of these.
 */
const typedLine = (model: ItemShape, board: Board<ItemShape>, item: Item, pick: number): readonly string[] => {
  const choices = firable(model, board, item);
  const choice = choices[pick % Math.max(1, choices.length)];
  const options = item.response?.options ?? [];
  const letter = options[pick % Math.max(1, options.length)]?.letter;
  const last = options.at(-1)?.letter;
  const past = last === undefined ? undefined : String.fromCodePoint((last.codePointAt(0) ?? 0) + 1);
  const rule = answerRuleOf(model);
  const wordsOn = (id: number, text: string) => referenceOf(model, GRAMMAR, { item: id, by: model.person, words: text }, { board });
  const words = (text: string) => wordsOn(item.id, text);
  const other = boardItems(board).find((each) => each.id !== item.id);
  const between = (reference: string | undefined) =>
    ((opening) => (opening === undefined || reference === undefined ? undefined : `${opening}, ${reference}, ${AFTER}`))(
      other === undefined ? undefined : wordsOn(other.id, BEFORE),
    );
  const eventRule = choice === undefined ? undefined : model.events[choice.entry.verb];
  const wordsArg = eventRule === undefined ? undefined : argOfType(eventRule, ARG_TYPE.words);
  const withWords =
    choice === undefined || wordsArg === undefined
      ? undefined
      : referenceOf(model, GRAMMAR, { ...choice.entry, args: { ...choice.entry.args, [wordsArg]: WHY } }, { board });
  const line = [
    () => (choice === undefined ? undefined : referenceOf(model, GRAMMAR, choice.entry, { board })),
    () => (letter === undefined ? undefined : words(STAND_IN)?.replace(STAND_IN, letter)),
    () => (options.length === 0 ? undefined : words(OTHER_WORDS)),
    () =>
      options.length < 2 || rule === undefined
        ? undefined
        : referenceOf(
            model,
            GRAMMAR,
            pressed(model, rule.verb, item.id, {
              [rule.outcomeArg]: rule.outcome,
              [rule.payloadArg]: { letters: options.slice(0, 2).map((option) => option.letter) },
            }),
            { board },
          ),
    () => between(choice === undefined ? undefined : referenceOf(model, GRAMMAR, choice.entry, { board })),
    () => between(withWords),
    () => (past === undefined ? undefined : words(STAND_IN)?.replace(STAND_IN, past)),
  ][pick % 7]?.();

  return line === undefined ? [] : [line];
};

/**
 * The opening of a log a superseded question gives: a question of the
 * person's with two options, raised by an agent, then a second with the
 * same options, which picks as the first does or not, raised by the same
 * agent superseding it through the creating verb's argument that links by
 * a closing relation; so the person's answer to the first is redirected to
 * its head, or refused naming it. None where the model has no such verb,
 * argument or kind of question.
 */
const supersededArb = (model: ItemShape): fc.Arbitrary<readonly Entry<ItemShape>[]> => {
  const raising = Object.entries(model.events).find(([, rule]) => creates(rule));
  const closing = closingRelations(model);
  const arg = (raising?.[1].effects ?? []).flatMap((effect) =>
    typeof effect !== "string" && effect["link-to"] !== undefined && closing.includes(effect.rel ?? "") ? [effect["link-to"]] : [],
  )[0];
  const kind = Object.entries(model.kinds).find(([, each]) => each.words === ANSWER_WORDS)?.[0];
  const by = actorsOf(model).find((actor) => actor !== model.person);
  const options = [
    { letter: "A", name: "First" },
    { letter: "B", name: "Second" },
  ];
  const raise = (picks: string, more: Readonly<Record<string, Json>>): Entry<ItemShape> =>
    ({
      verb: raising?.[0],
      by,
      in: TURNS[0],
      args: { kind, owner: model.person, summary: "Which loader to keep", response: { picks, options }, ...more },
    }) as Entry<ItemShape>;

  return raising === undefined || arg === undefined || kind === undefined || by === undefined
    ? fc.constant([])
    : fc.constantFrom("one", "any").map((picks) => [raise("one", {}), raise(picks, { [arg]: [1] })]);
};

/**
 * A random view of a random log, which opens now and then on a superseded
 * question: a draft of the person's entries on its items, each one they
 * may fire, written by the writer, then lines typed by hand after them;
 * and a running turn or none.
 */
const viewArb = (model: ItemShape, settings: RenderSettings): fc.Arbitrary<RenderView<ItemShape>> =>
  fc
    .tuple(
      fc.oneof(
        { weight: 3, arbitrary: logArb(model) },
        { weight: 1, arbitrary: fc.tuple(supersededArb(model), logArb(model)).map(([opening, rest]) => [...opening, ...rest]) },
      ),
      fc.array(fc.nat(), { maxLength: 4 }),
      fc.array(fc.nat(), { maxLength: 4 }),
      fc.option(fc.constantFrom(...TURNS), { nil: undefined }),
    )
    .map(([log, picks, typed, running]) => {
      const board = fold(model, log);
      const itemOf = (pick: number) => boardItems(board)[pick % Math.max(1, itemCount(board))];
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

/** The part of a row's key after the item's: `control.<name>`, `option.<letter>`, or `words`. */
const partOf = (target: Target, id: number): string => target.key.slice(`${SITE}.item-${id}.`.length);

/** The emoji a row's part opens on while the draft doesn't pick it: its control's, its option kind's, or the answer in words'. */
const ownEmoji = (settings: RenderSettings, item: Item, part: string): string => {
  const { role, name } = roleOf(part);

  return role === WORDS_ROW
    ? settings.answer.emoji
    : role === CONTROL
      ? (settings.controls[name]?.emoji ?? "")
      : (Object.values(SPEC.options.kinds).find((kind) => kind.picks === item.response?.picks)?.glyph ?? "");
};

/** Whether the draft picks a row's part: a queued event its control gives, its option's letter in the queued answer, or the answer's words. */
const isPicked = (model: ItemShape, queued: readonly EventOf<ItemShape>[], part: string): boolean => {
  const { role, name } = roleOf(part);
  const rule = answerRuleOf(model);
  const answers = queued.flatMap((event) => {
    const payload =
      event.verb === rule?.verb && event.args?.[rule.outcomeArg] === rule.outcome ? event.args?.[rule.payloadArg] : undefined;

    return typeof payload === "object" && payload !== null
      ? [payload as Readonly<{ letters?: readonly string[]; words?: string }>]
      : [];
  });
  const control = role === CONTROL ? model.controls[name] : undefined;

  return role === WORDS_ROW
    ? answers.some((answer) => (answer.words ?? "") !== "")
    : role === OPTION
      ? answers.some((answer) => (answer.letters ?? []).includes(name))
      : control !== undefined &&
        queued.some(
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
 * once the words are in, and not before; entries of the draft, as its
 * parse reads them, that the fold accepts on the item, to take out; a
 * letter of the item's that the fold's reading picks, or the words of the
 * item's answer where it reads some, to take back; or the item itself, to
 * open.
 */
const isTaken = (model: ItemShape, board: Board<ItemShape>, queued: readonly Queued[], item: Item, press: Press): boolean => {
  const events = queued.map((each) => each.event);

  return "open" in press
    ? press.open === item.id
    : "event" in press
      ? accepts(model, board, press.event, item.id)
      : "ask" in press
        ? !isDeepStrictEqual(askedWith(press.ask, WORDS), press.ask.event) && accepts(model, board, askedWith(press.ask, WORDS), item.id)
        : "unpick" in press
          ? press.unpick.item === item.id && isPicked(model, events, `${OPTION}.${press.unpick.letter}`)
          : "unsay" in press
            ? press.unsay.item === item.id && isPicked(model, events, WORDS_ROW)
            : press.unqueue.length > 0 && press.unqueue.every((entry) => queued.some((each) => isDeepStrictEqual(each.entry, entry)));
};

/** A take-back as a caller reads it: the draft after it, and the items of the answers the writer names kept, each read by the grammar and counted on the item the fold applies it to. */
type Taken = Readonly<{ draft: string; keptOn: readonly number[] }>;

/** An entry of a text, read by the grammar, and the items the fold applies it to. */
type Applied = Readonly<{ entry: PersonEntry<ItemShape>; items: readonly number[] }>;

/**
 * Each entry of a text, read by the grammar, beside the items the fold
 * applies it to as the text's entries step onto the view's board in the
 * running turn: those it accepts it on, a superseded question's answer on
 * its head among them; for one it refuses for the state of a superseded
 * question's head, that head, where it would apply once the head's state
 * lets it; or, for one it refuses for any other reason, the item it names.
 */
const appliedIn = (model: ItemShape, view: RenderView<ItemShape>, text: string): readonly Applied[] =>
  eventsIn(model, GRAMMAR, text).reduce<Readonly<{ board: Board<ItemShape>; applied: readonly Applied[] }>>(
    (sofar, { entry }) => {
      const after = step(model, sofar.board, { ...entry, in: view.running ?? "" } as EventOf<ItemShape> | ItemWords, view);
      const accepted = boardAccepted(after, acceptedCount(sofar.board)).flatMap((each) => (each.item === undefined ? [] : [each.item]));
      const heads = boardRefused(after, refusedCount(sofar.board)).flatMap((each) => (each.reason === "state" && each.head !== undefined ? [each.head] : []));
      const named = entry.item === undefined ? [] : [entry.item];

      return {
        board: after,
        applied: [...sofar.applied, { entry, items: accepted.length > 0 ? accepted : heads.length > 0 ? heads : named }],
      };
    },
    { board: view.board, applied: [] },
  ).applied;

/** A writer's take-back of answers as a caller reads it: the items its kept answers are applied to. */
const answersTaken = (model: ItemShape, view: RenderView<ItemShape>, taken: TakenBack): Taken => ({
  draft: taken.draft,
  keptOn: taken.kept.flatMap((kept) => appliedIn(model, view, kept.text).flatMap(({ items }) => items)),
});

/** Whether the draft still reads the entry, by the grammar, as written anywhere in it. */
const reads = (model: ItemShape, draft: string, entry: PersonEntry<ItemShape>): boolean =>
  eventsIn(model, GRAMMAR, draft).some((each) => isDeepStrictEqual(each.entry, entry));

/**
 * Whether the draft holds a reference the fold applies to item `id` that
 * the writer's `withoutEvent` leaves in place, one between words: taking
 * out its own entry leaves the draft still reading it.
 */
const holdsStuck = (model: ItemShape, view: RenderView<ItemShape>, draft: string, id: number): boolean =>
  appliedIn(model, view, draft)
    .filter(({ items }) => items.includes(id))
    .some(({ entry }) => reads(model, withoutEventIn(model, GRAMMAR, draft, entry, { board: view.board }).draft, entry));

/** An entry as the fold decides it on the item it names on the board: the person's words as the event the item's kind reads them as. */
const decidedOn = (model: ItemShape, board: Board<ItemShape>, entry: PersonEvent | PersonEntry<ItemShape>): EventOf | undefined =>
  "verb" in entry
    ? (entry as EventOf)
    : ((item) => (item === undefined ? undefined : eventOfWords(model, item.kind, { ...entry, in: "" } as ItemWords, answerReadingOf(item.response ?? undefined))))(
        itemAt(board, entry.item),
      );

/** The words an event gives, in its words argument or its payload's, where it gives some. */
const wordsGiven = (model: ItemShape, event: EventOf | undefined): string | undefined => {
  const rule = event === undefined ? undefined : model.events[event.verb];
  const arg = rule === undefined ? undefined : argOfType(rule, ARG_TYPE.words);
  const payload = rule === undefined ? undefined : event?.args?.[argOfType(rule, ARG_TYPE.payload) ?? ""];
  const said = (arg === undefined ? undefined : event?.args?.[arg]) ?? (isObject(payload) ? payload["words"] : undefined);

  return typeof said === "string" ? said : undefined;
};

/** Whether a press replaces an entry: both move the item's state, from a state in common. */
const replacesOn = (model: ItemShape, press: EventOf | undefined, entry: EventOf | undefined): boolean =>
  ((a, b) => a?.to !== undefined && b?.to !== undefined && (a.from ?? []).some((state) => (b.from ?? []).includes(state)))(
    press === undefined ? undefined : model.events[press.verb],
    entry === undefined ? undefined : model.events[entry.verb],
  );

/** Whether an event moves its item's state, a transition with a state it goes to. */
const movesOn = (model: ItemShape, event: EventOf | undefined): boolean => event !== undefined && model.events[event.verb]?.to !== undefined;

/**
 * What the fold makes of item `id`, stepping entries onto the view's
 * board in turn in the running turn: whether it takes the press, the
 * entry at `at`, as the item's last accepted event that moves its state,
 * not an equal one typed before it, the item then in the state its event
 * moves it to; and how many entries on the item it accepts that the press
 * doesn't replace.
 */
const settledWith = (
  model: ItemShape,
  view: RenderView<ItemShape>,
  entries: readonly (PersonEvent | PersonEntry<ItemShape>)[],
  at: number,
  id: number,
  press: EventOf | undefined,
): Readonly<{ takes: boolean; others: number }> => {
  const boards = entries.reduce<readonly Board<ItemShape>[]>(
    (sofar, entry) => [...sofar, step(model, sofar.at(-1) ?? view.board, { ...entry, in: view.running ?? "" } as EventOf<ItemShape> | ItemWords, view)],
    [view.board],
  );
  const after = boards.at(-1) ?? view.board;
  const countAt = (n: number): number => ((board) => (board === undefined ? 0 : acceptedCount(board)))(boards[n]);
  const before = countAt(at);
  const theirs = boardAccepted(after, acceptedCount(view.board)).filter((each) => each.item === id);

  return {
    takes:
      press !== undefined &&
      countAt(at + 1) > before &&
      boardAccepted(after).findLastIndex((each, n) => n >= acceptedCount(view.board) && each.item === id && movesOn(model, each.event)) === before &&
      itemAt(after, id)?.state === model.events[press.verb]?.to,
    others: theirs.filter((each) => !replacesOn(model, press, each.event)).length,
  };
};

/**
 * How a press that moves item `id`'s state meets the references it
 * replaces, by the draft's entries as the fold applies them: how many stay
 * between words, as `withoutEvent` leaves them; and whether it may be
 * refused: one stays, and the fold, the others taken out, takes the press
 * neither after them at the draft's end nor in place of the last that
 * stays, or the press may not go there, as where a reference of the item
 * after it moves its state, where the press gives words or would carry
 * words typed on one it takes out, either running on into the words after
 * the one between words, or where the fold there accepts fewer of the
 * item's other entries than at the end.
 */
const meetsStaying = (
  model: ItemShape,
  view: RenderView<ItemShape>,
  id: number,
  event: PersonEvent | PersonEntry<ItemShape>,
): Readonly<{ staying: number; refusable: boolean }> => {
  const press = decidedOn(model, view.board, event);
  const applied = appliedIn(model, view, view.draft);
  const between = (entry: PersonEntry<ItemShape>): boolean => reads(model, withoutEventIn(model, GRAMMAR, view.draft, entry, { board: view.board }).draft, entry);
  const replaced = applied.flatMap((each, n) => (each.items.includes(id) && replacesOn(model, press, decidedOn(model, view.board, each.entry)) ? [n] : []));
  const staying = replaced.filter((n) => ((each) => each !== undefined && between(each.entry))(applied[n]));
  const gone = new Set(replaced.filter((n) => !staying.includes(n)));
  const kept = applied.flatMap((each, n) => (gone.has(n) ? [] : [{ entry: each.entry, items: each.items, n }]));
  const at = staying.at(-1);
  const end = settledWith(model, view, [...kept.map((each) => each.entry), event], kept.length, id, press);
  const there =
    at === undefined
      ? undefined
      : settledWith(
          model,
          view,
          kept.map((each) => (each.n === at ? event : each.entry)),
          kept.findIndex((each) => each.n === at),
          id,
          press,
        );
  const rule = press === undefined ? undefined : model.events[press.verb];
  const takesWords = rule !== undefined && (argOfType(rule, ARG_TYPE.words) !== undefined || argOfType(rule, ARG_TYPE.payload) !== undefined);
  const carried = takesWords && [...gone].some((n) => ((each) => each !== undefined && wordsGiven(model, decidedOn(model, view.board, each.entry)) !== undefined)(applied[n]));
  const later = at !== undefined && kept.some((each) => each.n > at && each.items.includes(id) && movesOn(model, decidedOn(model, view.board, each.entry)));

  return {
    staying: staying.length,
    refusable:
      there !== undefined &&
      !end.takes &&
      (!there.takes || later || wordsGiven(model, press) !== undefined || carried || there.others < end.others),
  };
};

/**
 * The draft after a take-back press, as the writer takes it, against the
 * board as the log has it, and the items of the answers it kept: each
 * entry in turn for `unqueue`, whose kept references the writer names but
 * this model leaves aside, counting none, since whether its row stays
 * chosen is the fold's reading of the draft after; the letter
 * off every answer of the item; the words off every answer of the item;
 * undefined for any other press, and for a letter the writer refuses.
 */
const takenBack = (model: ItemShape, view: RenderView<ItemShape>, press: Press): Taken | undefined => {
  const writing = { board: view.board };
  const letter =
    "unpick" in press ? withoutLetterIn(model, GRAMMAR, view.draft, press.unpick.item, press.unpick.letter, writing) : undefined;

  return "unqueue" in press
    ? { draft: press.unqueue.reduce((draft, entry) => withoutEventIn(model, GRAMMAR, draft, entry, writing).draft, view.draft), keptOn: [] }
    : letter !== undefined
      ? "draft" in letter
        ? answersTaken(model, view, letter)
        : undefined
      : "unsay" in press
        ? answersTaken(model, view, withoutAnswerWordsIn(model, GRAMMAR, view.draft, press.unsay.item, writing))
        : undefined;
};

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
      test("the random views draw drafts that pick rows, an option among them and a row that isn't one, opening on an emoji of its own other than the chosen mark, with lines typed by hand that name an item twice, and running turns that hold items being reassessed", () => {
        const views = fc.sample(viewArb(model, settings), { numRuns: 300, seed: 1 });
        const drawn = views.map((view) => {
          const scene = sceneOf(view);

          return boardItems(view.board).map((item) => render(item, "card", scene));
        });
        const chosen = views.flatMap((view) => {
          const scene = sceneOf(view);

          return boardItems(view.board).flatMap((item) =>
            render(item, "card", scene)
              .controls.filter((target) => target.chosen)
              .map((target) => ({ item, part: partOf(target, item.id) })),
          );
        });

        expect(chosen.some(({ part }) => roleOf(part).role === OPTION)).toBe(true);
        expect(
          chosen.some(({ item, part }) => roleOf(part).role !== OPTION && ownEmoji(settings, item, part) !== settings.marks.chosen),
        ).toBe(true);
        expect(
          views.some((view) => {
            const items = eventsIn(model, GRAMMAR, view.draft).map(({ entry }) => entry.item);

            return new Set(items).size < items.length;
          }),
        ).toBe(true);
        expect(drawn.flat().some((layout) => layout.density === "line")).toBe(true);
        expect(views.some((view) => view.running !== undefined)).toBe(true);
      });

      test("a card's controls are the transitions the person may fire on it, as the fold accepts them, one control each where its control is drawn on the item's kind, whatever the draft queues", () => {
        fc.assert(
          fc.property(viewArb(model, settings), (view) => {
            const scene = sceneOf(view);

            return boardItems(view.board).every((item) => {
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

            return boardItems(view.board).every((item) => {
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

      test("each press the draft writer writes into the view's draft, against the view's board as the log has it: an event or a completed ask written in, never refused but as unaccepted, for one moving the item's state where a reference it replaces stays between words and the fold takes the press neither at the draft's end nor in that one's place, or it can't go there, as where words would go with it; a take-back written, never refused, leaving its row no longer picked by the fold's reading, but where the writer names an answer on the row's item kept, or, for a control's or a note's, where a reference on it stays between words; and a letter's or the words' take-back leaving every other option the answer picked still picked", () => {
        fc.assert(
          fc.property(viewArb(model, settings), (view) => {
            const scene = sceneOf(view);
            const writing = { board: view.board };

            return boardItems(view.board).every((item) => {
              const queued = queuedOn(model, view.board, view, item.id);
              const before = queued.map((each) => each.event);
              const letters = (item.response?.options ?? []).map((option) => `${OPTION}.${option.letter}`);
              // A press the writer can't write while a reference on the item it would replace stays between words, as `meetsStaying` tells: refused as unaccepted.
              const written = (event: PersonEvent | PersonEntry<ItemShape>) =>
                ((result) => "draft" in result || (result.refused === "unaccepted" && meetsStaying(model, view, item.id, event).refusable))(
                  pressedIn(model, GRAMMAR, view.draft, event, writing),
                );

              return DENSITIES.every((density) =>
                targetsOf(render(item, density, scene)).every((target) => {
                  const { press } = target;
                  const part = partOf(target, item.id);
                  const after = takenBack(model, view, press);
                  const isKept = after !== undefined && after.keptOn.includes(item.id);
                  const picked = (each: string) =>
                    isPicked(
                      model,
                      queuedOn(model, view.board, { ...view, draft: after?.draft ?? view.draft }, item.id).map((queued) => queued.event),
                      each,
                    );
                  const othersKept = letters.filter((each) => each !== part && isPicked(model, before, each)).every(picked);
                  // A take-back leaves its row picked only where a reference stays: for a control's or a note's, one on the item between words; for a letter's or the words', one the writer names kept.
                  const unqueued = (taken: Taken) =>
                    picked(part) ? holdsStuck(model, view, taken.draft, item.id) : taken.draft !== view.draft;

                  return "event" in press
                    ? written(press.event)
                    : "ask" in press
                      ? written(askedWith(press.ask, WORDS))
                      : "open" in press ||
                        (after !== undefined &&
                          ("unqueue" in press
                            ? unqueued(after)
                            : (picked(part) ? isKept : after.draft !== view.draft) && (isKept || othersKept)));
                }),
              );
            });
          }),
          RUNS,
        );
      });

      test("the random views reach a press refused as `meetsStaying` excuses it, and one written in place of a reference between words", () => {
        const presses = fc.sample(viewArb(model, settings), { numRuns: 300, seed: 1 }).flatMap((view) =>
          boardItems(view.board).flatMap((item) =>
            targetsOf(render(item, "card", sceneOf(view))).flatMap(({ press }) =>
              ((event) =>
                event === undefined
                  ? []
                  : [{ view, item, event, result: pressedIn(model, GRAMMAR, view.draft, event, { board: view.board }), meets: meetsStaying(model, view, item.id, event) }])(
                "event" in press ? press.event : "ask" in press ? askedWith(press.ask, WORDS) : undefined,
              ),
            ),
          ),
        );
        const excused = presses.some(({ result, meets }) => "refused" in result && meets.refusable);
        const inPlace = presses.some(
          ({ view, event, result, meets }) =>
            "draft" in result &&
            meets.staying > 0 &&
            ((reference) => reference !== undefined && result.draft.includes(`, ${reference}, ${AFTER}`))(referenceOf(model, GRAMMAR, event, { board: view.board })),
        );

        expect({ excused, inPlace }).toEqual({ excused: true, inPlace: true });
      });

      test("an answer in words alone asked of a question with options, with nothing queued, and given as a pick it can't take, a letter it doesn't offer, in either case, or more than it picks, is refused as unstated, as the fold reads such words as letters it refuses", () => {
        const { first, last } = SPEC.reference.letters;
        const range = Array.from({ length: last.charCodeAt(0) - first.charCodeAt(0) + 1 }, (_, n) => String.fromCharCode(first.charCodeAt(0) + n));
        // A letter of the range the item's response doesn't offer, as typed in either case, and, where it picks one, two it offers.
        const unfit = (response: NonNullable<ItemOf<ItemShape>["response"]>): readonly Readonly<{ fault: string; words: string }>[] =>
          ((unoffered) => [
            ...(unoffered === undefined ? [] : [{ fault: "option", words: unoffered }, { fault: "option", words: unoffered.toLowerCase() }]),
            ...(response.picks === "one" && response.options.length > 1 ? [{ fault: "picks", words: lettersOf(response).slice(0, 2).join(", ") }] : []),
          ])(range.find((letter) => !lettersOf(response).includes(letter)));
        const asked = fc.sample(viewArb(model, settings), { numRuns: 300, seed: 1 }).flatMap((drafted) =>
          ((view) =>
            boardItems(view.board).flatMap((item) =>
              item.response === undefined || item.response.options.length === 0
                ? []
                : ((response) =>
                    targetsOf(render(item, "card", sceneOf(view))).flatMap(({ press }) =>
                      "ask" in press && press.ask.takes === ARG_TYPE.payload
                        ? unfit(response).map(({ fault, words }) => ({
                            fault,
                            words,
                            result: pressedIn(model, GRAMMAR, view.draft, askedWith(press.ask, words), { board: view.board }),
                          }))
                        : [],
                    ))(item.response),
            ))({ ...drafted, draft: "" }),
        );

        expect(asked.some(({ fault }) => fault === "option") && asked.some(({ fault }) => fault === "picks")).toBe(true);
        expect(asked.filter(({ result }) => !("refused" in result && result.refused === "unstated"))).toEqual([]);
      });

      test("with nothing queued, every press gives its transition's event, the words it takes asked for rather than given", () => {
        fc.assert(
          fc.property(viewArb(model, settings), (drafted) => {
            const view = { ...drafted, draft: "" };
            const scene = sceneOf(view);

            return boardItems(view.board).every((item) =>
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

      test("a closed item offers reopen alone, and nothing where the item it opens would break an invariant", () => {
        const reopen = Object.entries(model.controls).find(([, control]) =>
          model.events[control.event]?.from?.every((state) => model.states[state]?.category === "closed"),
        );
        const to = model.events[reopen?.[1].event ?? ""]?.to ?? "";

        fc.assert(
          fc.property(viewArb(model, settings), (view) => {
            const scene = sceneOf(view);

            return boardItems(view.board)
              .filter((item) => model.states[item.state]?.category === "closed")
              .every((item) =>
                isDeepStrictEqual(
                  render(item, "card", scene).controls.map((target) => partOf(target, item.id)),
                  brokenBy(model, view.board, { ...item, state: to } as Item) === undefined
                    ? [`${CONTROL}.${reopen?.[0] ?? ""}`]
                    : [],
                ),
              );
          }),
          RUNS,
        );
      });

      test("each control of a card is one row, alone on its line, opening on its own emoji, or, for an option the draft picks, the chosen mark, laid out by the one function", () => {
        fc.assert(
          fc.property(viewArb(model, settings), (view) => {
            const scene = sceneOf(view);

            return boardItems(view.board).every((item) => {
              const card = render(item, "card", scene);
              const queued = queuedOn(model, view.board, view, item.id);
              const lines = layoutText(card).split("\n");
              const [, ...starts] = rowStarts(card);
              const keys = card.controls.map((target) => target.key);

              return (
                isDeepStrictEqual(
                  card.controls,
                  cardControls(item, scene).map(({ control, mark, pad }) => controlRow(control, mark, pad)),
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
                  const { role, name } = roleOf(part);

                  return (
                    target.chosen === picked &&
                    isDeepStrictEqual(
                      target.mark,
                      [shownMark(picked && role === OPTION ? settings.marks.chosen : ownEmoji(settings, item, part))].filter((each) => each !== ""),
                    ) &&
                    isDeepStrictEqual(target.tail, role === OPTION ? [name] : []) &&
                    lines[starts[n] ?? -1] === `    ${rowLeadText(target)}${spansText(target.text).split("\n")[0] ?? ""}`
                  );
                })
              );
            });
          }),
          RUNS,
        );
      });

      test("no row but an option the draft picks opens on the chosen mark, unless its own emoji is that mark, and every option the draft picks does, and is chosen", () => {
        fc.assert(
          fc.property(viewArb(model, settings), (view) => {
            const scene = sceneOf(view);

            return boardItems(view.board).every((item) => {
              const queued = queuedOn(model, view.board, view, item.id).map((each) => each.event);

              return render(item, "card", scene).controls.every((target) => {
                const part = partOf(target, item.id);
                const isOption = roleOf(part).role === OPTION;
                const picked = isPicked(model, queued, part);
                const onMark = target.mark[0] === settings.marks.chosen;

                return isOption && picked
                  ? onMark && target.chosen
                  : !onMark || ownEmoji(settings, item, part) === settings.marks.chosen;
              });
            });
          }),
          RUNS,
        );
      });

      test("every row with a press, at every density, holds its lead inside its target: keyed by its site and item, no part of its lead empty, its lead and its text's first line its own line, past the card's indent for a control", () => {
        fc.assert(
          fc.property(viewArb(model, settings), (view) => {
            const scene = sceneOf(view);

            return boardItems(view.board).every((item) =>
              DENSITIES.every((density) => {
                const layout = render(item, density, scene);
                const lines = layoutText(layout).split("\n");
                const starts = rowStarts(layout);

                return targetsOf(layout).every(
                  (target, n) =>
                    target.key.startsWith(`${SITE}.item-${item.id}`) &&
                    leadOf(target).every((part) => part !== "") &&
                    lines[starts[n] ?? -1] ===
                      `${" ".repeat(n === 0 ? 0 : LAYOUT.cardIndent)}${rowLeadText(target)}${spansText(target.text).split("\n")[0] ?? ""}`,
                );
              }),
            );
          }),
          RUNS,
        );
      });

      test("the random views refuse a letter no option has, more letters than a question picks, and an answer judged on a superseded question's head, and draw a card that queues one entry and refuses another", () => {
        const views = fc.sample(viewArb(model, settings), { numRuns: 300, seed: 1 });
        const refused = views.flatMap((view) => refusedIn(model, view));
        const opens = (text: string, label: string) => text.startsWith(`${label}${settings.labels.separators.label}`);
        const both = views.some((view) => {
          const scene = sceneOf(view);

          return boardItems(view.board).some((item) => {
            const parts = clausesOf(render(item, "line", scene));

            return parts.some((part) => opens(part, settings.labels.queued)) && parts.some((part) => opens(part, settings.labels.refused));
          });
        });

        expect(refused.some(({ refusal }) => refusal.reason === "option")).toBe(true);
        expect(refused.some(({ refusal }) => refusal.reason === "picks")).toBe(true);
        expect(refused.some(({ refusal }) => refusal.head !== undefined)).toBe(true);
        expect(both).toBe(true);
      });

      test("every refused entry of the draft is drawn once, in the refused clause of the head the fold judged it on, else of the item it names: the id of the item typed where that isn't the item drawn, what was typed, and its reason's label; and nothing else is drawn as refused", () => {
        fc.assert(
          fc.property(viewArb(model, settings), (view) => {
            const scene = sceneOf(view);
            const refused = refusedIn(model, view);
            const { label, list, word } = settings.labels.separators;
            const opener = `${settings.labels.refused}${label}`;

            return boardItems(view.board).every((item) => {
              const expected = refused
                .filter(({ entry, refusal }) => (refusal.head ?? entry.item) === item.id)
                .map(({ entry, refusal }) =>
                  [
                    entry.item === item.id ? "" : `${model["id-mark"]}${entry.item}${word}`,
                    typedOf(model, settings, refusal.event),
                    ` (${settings.labels.refusals[refusal.reason] ?? refusal.reason})`,
                  ].join(""),
                );
              const clause = clausesOf(render(item, "line", scene)).filter((part) => part.startsWith(opener));

              return isDeepStrictEqual(clause, expected.length === 0 ? [] : [`${opener}${expected.join(list)}`]);
            });
          }),
          RUNS,
        );
      });

      test("a card's layout holds its line's, and a line's its chip's", () => {
        fc.assert(
          fc.property(viewArb(model, settings), (view) => {
            const scene = sceneOf(view);

            return boardItems(view.board).every((item) => {
              const [chip, line, card] = DENSITIES.map((density) => render(item, density, scene));

              return (
                chip !== undefined &&
                line !== undefined &&
                card !== undefined &&
                isDeepStrictEqual(card.head, line.head) &&
                isDeepStrictEqual(leadOf(line.head), leadOf(chip.head)) &&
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
    const [item] = boardItems(board);
    const scene = sceneOf({ site: SITE, model: SPEC.item, board, draft: "", settings: SPEC_SETTINGS });

    expect(item).toBeDefined();
    const texts = DENSITIES.map((density) => (item === undefined ? "" : layoutText(render<ItemShape>(item, density, scene))));

    expect(texts[1]?.startsWith(texts[0] ?? "-")).toBe(true);
    expect(texts[2]?.startsWith(texts[1] ?? "-")).toBe(true);
  });
});

/** The settings with the emoji of each control `chosen` names, and of the answer in words where it names `answer`, set to `emoji`. */
const withEmoji = (settings: RenderSettings, chosen: (name: string) => boolean, emoji: string): RenderSettings => ({
  ...settings,
  controls: Object.fromEntries(Object.entries(settings.controls).map(([name, control]) => [name, chosen(name) ? { ...control, emoji } : control])),
  answer: chosen("answer") ? { ...settings.answer, emoji } : settings.answer,
});

/** Settings with each control's emoji empty in turn, the answer in words' with the control `answer`, and with every one empty. */
const EMPTIED = MODELS.flatMap(({ name, model, settings }) => [
  ...Object.keys(settings.controls)
    .toSorted()
    .map((control) => ({ name: `${name}, ${control}'s emoji empty`, model, settings: withEmoji(settings, (each) => each === control, ""), every: false })),
  { name: `${name}, every control's emoji empty`, model, settings: withEmoji(settings, () => true, ""), every: true },
]);

/** Settings whose marks differ in width: a chosen mark 1 cell wide, one 4 cells wide, and every other control's emoji 1 cell wide. */
const WIDENED = MODELS.flatMap(({ name, model, settings }) => [
  { name: `${name}, a chosen mark 1 cell wide`, model, settings: { ...settings, marks: { ...settings.marks, chosen: "*" } } },
  { name: `${name}, a chosen mark 4 cells wide`, model, settings: { ...settings, marks: { ...settings.marks, chosen: "👉👉" } } },
  {
    name: `${name}, every other control's emoji 1 cell wide`,
    model,
    settings: withEmoji(settings, (each) => Object.keys(settings.controls).toSorted().indexOf(each) % 2 === 0, "*"),
  },
]);

/** The cells a card's row's mark and the pad after it take, none for a row with no lead: one width for every row of a card. */
const markCells = (target: Target): number => cellWidth(target.mark[0] ?? "") + target.pad;

/**
 * The cells a card's mark column takes, worked out from the settings
 * alone: the widest of its rows' own emojis and, on a card with an
 * option, the chosen mark, a mark only of white space counting as none.
 */
const columnOf = (settings: RenderSettings, item: Item, card: Layout): number => {
  const parts = card.controls.map((target) => partOf(target, item.id));
  const chosen = parts.some((part) => roleOf(part).role === OPTION) ? [settings.marks.chosen] : [];

  return widestCells([...parts.map((part) => ownEmoji(settings, item, part)), ...chosen].map((mark) => (mark.trim() === "" ? "" : mark)));
};

/** Each card a view draws, beside the same card drawn with no draft. */
const comparedOf = (view: RenderView<ItemShape>) => {
  const scene = sceneOf(view);
  const unpicked = sceneOf({ ...view, draft: "" });

  return boardItems(view.board).map((item) => ({ item, card: render(item, "card", scene), plain: render(item, "card", unpicked) }));
};

/** Whether a card and the same card drawn with no draft hold the same rows, so the one can be laid over the other. */
const sameRows = (card: Layout, plain: Layout): boolean =>
  isDeepStrictEqual(
    card.controls.map((target) => target.key),
    plain.controls.map((target) => target.key),
  );

describe("an empty emoji", () => {
  for (const { name, model, settings, every } of EMPTIED) {
    describe(`over ${name}`, () => {
      test("the random views draw a card with a row whose emoji is empty and, where only one is empty, beside a row with an emoji, unless that control only ever stands alone on its card", () => {
        const cards = fc.sample(viewArb(model, settings), { numRuns: 300, seed: 1 }).flatMap((view) => {
          const scene = sceneOf(view);

          return boardItems(view.board).map((item) => render(item, "card", scene).controls);
        });
        const withLeadless = cards.filter((controls) => controls.some((target) => leadOf(target).length === 0));

        expect(withLeadless.length).toBeGreaterThan(0);
        expect(every ? withLeadless.some((controls) => controls.some((target) => target.chosen)) : true).toBe(true);
        expect(
          every
            ? withLeadless.some((controls) => controls.every((target) => leadOf(target).length === 0))
            : withLeadless.some((controls) => controls.some((target) => leadOf(target).length > 0)) ||
                withLeadless.every((controls) => controls.length === 1),
        ).toBe(true);
      });
    });
  }
});

describe("a card's mark column", () => {
  for (const { name, model, settings } of [...EMPTIED, ...WIDENED]) {
    describe(`over ${name}`, () => {
      test("the random views compare a card the draft picks an option of with the same card unpicked, and most cards hold the same rows with the draft and without", () => {
        const compared = fc.sample(viewArb(model, settings), { numRuns: 300, seed: 1 }).flatMap(comparedOf);
        const same = compared.filter(({ card, plain }) => sameRows(card, plain));

        expect(same.some(({ item, card }) => card.controls.some((target) => target.chosen && roleOf(partOf(target, item.id)).role === OPTION))).toBe(true);
        expect(same.length).toBeGreaterThan(compared.length / 2);
      });

      test("no lead holds an empty part; a card's rows open their tails and labels past one column, as wide as its widest own emoji and, with an option, the chosen mark; a card with no emoji starts its labels at the row's start; and a pick moves no text", () => {
        fc.assert(
          fc.property(viewArb(model, settings), (view) =>
            comparedOf(view).every(
              ({ item, card, plain }) =>
                DENSITIES.every((density) =>
                  targetsOf(render(item, density, sceneOf(view))).every((target) => leadOf(target).every((part) => part !== "")),
                ) &&
                card.controls.every((target) => markCells(target) === columnOf(settings, item, card)) &&
                (card.controls.some((target) => leadOf(target).length > 0) || card.controls.every((target) => rowLeadText(target) === "")) &&
                (!sameRows(card, plain) ||
                  isDeepStrictEqual(
                    card.controls.map((target) => cellWidth(rowLeadText(target))),
                    plain.controls.map((target) => cellWidth(rowLeadText(target))),
                  )),
            ),
          ),
          RUNS,
        );
      });
    });
  }
});
