// The one renderer: an item, as the fold has it, drawn at one of three
// densities, a chip, a line or a card, each holding everything the one
// before it does, as a neutral layout the hooks map onto the engine's
// elements and render-text.ts writes as text. Every row has one grammar,
// `<state> <kind> #<id> <summary> · <owner> · <status clause>`, and each
// field one visual channel: the state its mark, and dimming once closed;
// the kind its glyph, or its preset's; the owner the word after the
// summary. A card's controls come from the transition table: one row for
// each of the model's controls whose event the person may fire on the item,
// as the fold's guards and the model's invariants say of the item as the
// log has it, each laid out by
// the one function, `controlRow`, that takes a control, its mark and the
// blank after it, and nothing of the item. What's special is looked up by
// the model's `special` names in `SPECIAL`, and nothing else branches on
// what an item is. What the draft queues, and what the fold refuses of it
// and why, come from the parse of its text alone, read once for every
// item a site draws, with the board, into a scene. Pure.

import { acceptedCount, boardAccepted, boardItems, boardRefused, boardStatuses, linkersOf, refusedCount } from "../items/board.ts";
import type { Accepted, Board, Refusal } from "../items/board.ts";
import { rolesOf } from "../items/actors.ts";
import { derivedByItem } from "../items/derived.ts";
import type { View } from "../items/derived.ts";
import { step } from "../items/fold.ts";
import { groupedBy } from "../items/grouped.ts";
import { itemOfTarget, itemTarget } from "../items/links.ts";
import { brokenBy, categoryOf } from "../items/predicates.ts";
import { FIELD_TYPE, fieldOfType } from "../protocol/primitives.ts";
import { statusOf } from "../items/statuses.ts";
import {
  ARG_TYPE,
  CLOSED,
  PICKS,
  ROLE,
  answerRuleOf,
  argOfType,
  classOf,
  closingArg,
  drawnOn,
  effectValues,
  guardRefusal,
} from "../protocol/item-model.ts";
import type { AnswerRule, SpecItem } from "../protocol/item-model.ts";
import { pickText } from "../protocol/picks.ts";
import { GRAMMAR } from "../protocol/reference-grammar.ts";
import { eventsIn } from "../protocol/references.ts";
import type { PersonEntry } from "../protocol/references.ts";
import { SPEC } from "../protocol/spec.ts";
import type { Spec } from "../protocol/spec.ts";
import { statusRule, unblockedThrough } from "../protocol/targets.ts";
import { cellWidth, widestCells } from "../text/cells.ts";
import type {
  Answer,
  ControlLabel,
  EventOf,
  ItemOf,
  ItemShape,
  ItemWords,
  Json,
  Payload,
  ResponseOption,
  Settings,
} from "../../types/index.d.ts";
import { codeSpans, LAYOUT } from "./layout.ts";

/** How much of an item a drawing holds, each density everything the one before it does: a chip, a line, a card. */
export const DENSITIES = ["chip", "line", "card"] as const;

/** One of the densities. */
export type Density = (typeof DENSITIES)[number];

/** A run of a field's text: prose, or a code span. */
export type Span = Readonly<{ text: string; isCode: boolean }>;

/** The person's event on an item, as a press gives it: no turn yet, which the fold reads it in once it's sent. */
export type PersonEvent = Omit<EventOf<ItemShape>, "in">;

/**
 * What a press that asks for words gives once they're written: its event,
 * with the words in its argument `arg`; and what that argument takes, its
 * type in the model: words alone, as a note's, or an answer's payload,
 * whose words sit beside its letters and are read as no pick, so words a
 * draft would read as a letter are refused where they're written.
 */
export type Ask = Readonly<{ event: PersonEvent; arg: string; takes: typeof ARG_TYPE.words | typeof ARG_TYPE.payload }>;

/**
 * What a press gives, which the renderer writes nowhere and sends nowhere:
 * the person's event, `event`; an event that takes the person's words,
 * `ask`, which `askedWith` completes once they're written; the entries of
 * the draft a control's row or a note's row stands for, as the draft's
 * parse read them, every note among them, to take out of the draft, their
 * words with them, `unqueue`; a letter to take back off every answer of
 * the item in the draft, `unpick`, as the writer's `withoutLetter` takes
 * it; the words to take back off every answer of the item in the draft,
 * `unsay`, as the writer's `withoutAnswerWords` takes them; or the item a
 * chip or a line opens, `open`. A caller writes the draft from the press
 * and the view's board, which the view already holds, and says where the
 * writer refused a press or kept an answer it couldn't change, the row
 * still chosen.
 */
export type Press =
  | Readonly<{ event: PersonEvent }>
  | Readonly<{ ask: Ask }>
  | Readonly<{ unqueue: readonly PersonEntry<ItemShape>[] }>
  | Readonly<{ unpick: Readonly<{ item: number; letter: string }> }>
  | Readonly<{ unsay: Readonly<{ item: number }> }>
  | Readonly<{ open: number }>;

/** A line under a row, part of its target: what opens it, `➕` or `➖`, and its text. */
export type Under = Readonly<{ lead: string; text: readonly Span[] }>;

/**
 * A row a press reaches, named once as one target: its key; what a press on
 * any part of it gives; its lead in two, its mark, the emoji, the option's
 * glyph or the chosen mark, or the item's state mark, one part or none,
 * and its tail, the letter, or the item's glyph and id, no part of either
 * empty; the blank cells after its mark's column, `pad`, that line its
 * tail and its text up with the other rows of its card, mark or no mark;
 * its text; the lines under it; and whether the draft picks it.
 */
export type Target = Readonly<{
  key: string;
  press: Press;
  mark: readonly string[];
  tail: readonly string[];
  pad: number;
  text: readonly Span[];
  under: readonly Under[];
  chosen: boolean;
}>;

/**
 * An item drawn: its id, the density it's drawn at, whether it's dim, its
 * head, the row the row grammar writes, which opens the item; and, on a
 * card, its other text fields' lines and its controls, a row each.
 */
export type Layout = Readonly<{
  item: number;
  density: Density;
  dim: boolean;
  head: Target;
  lines: readonly (readonly Span[])[];
  controls: readonly Target[];
}>;

/**
 * A control as the one layout function takes it: its key, its label, its
 * letter where it has one, the lines under it, what a press gives, and
 * whether the draft picks it.
 */
export type Control = Readonly<{
  key: string;
  label: readonly Span[];
  letter?: string;
  under: readonly Under[];
  press: Press;
  chosen: boolean;
}>;

/** A mark as a card draws it: none for one that is empty or only white space, which would draw a blank. */
export const shownMark = (mark: string): string => (mark.trim() === "" ? "" : mark);

/**
 * A control's row: the mark it opens on, none where `shownMark` draws
 * none; its letter, its tail; the `pad` blank cells after its mark's
 * column, so its letter and its label stand where a sibling's do whether
 * or not it has a mark; beside its label, the lines under it and its
 * press, one target.
 */
export const controlRow = (control: Control, mark: string, pad: number): Target => ({
  key: control.key,
  mark: [shownMark(mark)].filter((part) => part !== ""),
  tail: control.letter === undefined ? [] : [control.letter],
  pad,
  text: control.label,
  under: control.under,
  press: control.press,
  chosen: control.chosen,
});

/**
 * What the renderer draws with of the settings, keyed by the model's names:
 * each control's emoji and label, by its name; the answer in words'; the
 * chosen mark and the warning mark; and the labels an actor's class, a
 * relation, a special case, the queued clause, the refused clause and each
 * reason the fold refuses for are drawn with, and what parts a row's words.
 */
export type RenderSettings = Readonly<{
  controls: Readonly<Record<string, ControlLabel>>;
  answer: ControlLabel;
  marks: Readonly<{ chosen: string; warns: string }>;
  labels: Readonly<{
    actors: Readonly<Record<string, string>>;
    relations: Readonly<Record<string, string>>;
    special: Readonly<Record<string, string>>;
    queued: string;
    refused: string;
    refusals: Readonly<Record<string, string>>;
    separators: Settings["labels"]["separators"];
  }>;
}>;

/** Whether a setting is a control's row: an emoji and a label. */
const isControlLabel = (value: unknown): value is ControlLabel =>
  typeof value === "object" &&
  value !== null &&
  typeof (value as Record<string, unknown>)["emoji"] === "string" &&
  typeof (value as Record<string, unknown>)["label"] === "string";

/** The renderer's settings from the plugin's: each `actions` entry that's a control's row, the lists' actions beside them left out. */
export const renderSettingsOf = (settings: Pick<Settings, "actions" | "marks" | "labels">): RenderSettings => ({
  controls: Object.fromEntries(
    Object.entries(settings.actions).flatMap(([name, value]) => (isControlLabel(value) ? [[name, value] as const] : [])),
  ),
  answer: settings.actions.answer,
  marks: { chosen: settings.marks.chosen, warns: settings.marks.warns },
  labels: settings.labels,
});

/**
 * What a drawing reads besides the item: the site it's drawn in, which
 * opens every row's key, so one item drawn in two sites keys its rows
 * apart; the model and the board the fold gave; the prompt draft's text,
 * which the renderer parses for what's queued; the facets the node it's
 * drawn under groups by; the settings; and what a derived field reads, the
 * targets' statuses, the turns and the time.
 */
export type RenderView<M extends ItemShape = SpecItem> = Omit<View<M>, "pending"> &
  Readonly<{
    site: string;
    model: M;
    board: Board<M>;
    draft: string;
    grouped?: readonly string[];
    settings: RenderSettings;
  }>;

// The renderer works on any model, by the shape alone, as the fold does.
type L = ItemShape;
type LItem = ItemOf<L>;
type LEvent = EventOf<L>;

/** An entry of the draft the fold accepts: the entry as the draft's parse read it, and the event the fold accepted it as. */
export type Queued<M extends ItemShape = SpecItem> = Readonly<{ entry: PersonEntry<M>; event: EventOf<M> }>;

/**
 * An entry of the draft the fold refuses: the entry as the draft's parse
 * read it, and the fold's refusal of it, with why, and the superseded
 * question's head where the fold judged it there.
 */
export type Refused<M extends ItemShape = SpecItem> = Readonly<{ entry: PersonEntry<M>; refusal: Refusal<M> }>;

/**
 * The item whose card draws a refused entry: the head the fold judged it
 * on, where it judged it on a superseded question's head, as an accepted
 * entry redirected there is queued on the head; else the item it names;
 * none for an entry that names none.
 */
export const refusedOn = <M extends ItemShape>(refused: Refused<M>): number | undefined =>
  refused.refusal.head ?? refused.entry.item;

/**
 * A view read once for every item a site draws: the view; the board's
 * items by id; each item as the draft's entries leave it; the draft's
 * entries the fold accepts, by the item they're on; those it refuses, by
 * the item `refusedOn` draws each on; and each item's derived fields. The
 * items linking to each are read from the board's own index.
 */
export type Scene<M extends ItemShape = SpecItem> = Readonly<{
  view: RenderView<M>;
  items: ReadonlyMap<number, ItemOf<M>>;
  drawn: ReadonlyMap<number, ItemOf<M>>;
  pending: ReadonlyMap<number, readonly Queued<M>[]>;
  refused: ReadonlyMap<number, readonly Refused<M>[]>;
  derived: ReadonlyMap<number, Readonly<Record<string, boolean>>>;
}>;

/** An accepted event of the draft's, beside the entry it came from. */
type Walked = Readonly<{ entry: PersonEntry<L>; accepted: Accepted<L> }>;

/** What one entry of the draft gave: the events the fold accepted of it, and its refusals. */
type Run = Readonly<{ accepted: readonly Walked[]; refused: readonly Refused<L>[] }>;

/** The board after the draft's entries so far, and what each of them gave, a run per entry, in order. */
type Walk = Readonly<{ board: Board<L>; runs: readonly Run[] }>;

/**
 * The draft's entries, read by the model's own words, stepped onto the
 * board each in the running turn, as the fold reads pending entries, and
 * each accepted event and each refusal beside the entry it came from. Each
 * entry adds its own run to the list of runs, and the runs are flattened
 * once at the end, so what the entries so far gave is never copied at an
 * entry.
 */
const walked = (view: RenderView<L>): Readonly<{ board: Board<L>; accepted: readonly Walked[]; refused: readonly Refused<L>[] }> =>
  ((walk) => ({
    board: walk.board,
    accepted: walk.runs.flatMap((run) => run.accepted),
    refused: walk.runs.flatMap((run) => run.refused),
  }))(
    eventsIn(view.model, GRAMMAR, view.draft).reduce<Walk>(
      (sofar, { entry }) =>
        ((after) => ({
          board: after,
          runs: [
            ...sofar.runs,
            {
              accepted: boardAccepted(after, acceptedCount(sofar.board)).map((accepted) => ({ entry, accepted })),
              refused: boardRefused(after, refusedCount(sofar.board)).map((refusal) => ({ entry, refusal })),
            },
          ],
        }))(step(view.model, sofar.board, { ...entry, in: view.running ?? "" } as LEvent | ItemWords, view)),
      { board: view.board, runs: [] },
    ),
  );

/** The view read once: the draft parsed and stepped onto the board, and the board's lookups built, for every item a site draws. */
export const sceneOf = <M extends ItemShape = SpecItem>(view: RenderView<M>): Scene<M> => {
  const loose = view as unknown as RenderView<L>;
  const walk = walked(loose);
  const scene: Scene<L> = {
    view: loose,
    items: new Map(boardItems(loose.board).map((item) => [item.id, item] as const)),
    drawn: new Map(boardItems(walk.board).map((item) => [item.id, item] as const)),
    pending: groupedBy(
      walk.accepted.flatMap(({ entry, accepted }) =>
        accepted.item === undefined ? [] : [[accepted.item, { entry, event: accepted.event }] as const],
      ),
    ),
    refused: groupedBy(
      walk.refused.flatMap((refused) => ((on) => (on === undefined ? [] : [[on, refused] as const]))(refusedOn(refused))),
    ),
    derived: derivedByItem(loose.model, loose.board, {
      ...loose,
      queued: new Set(walk.accepted.flatMap(({ accepted }) => accepted.names)),
    }),
  };

  return scene as unknown as Scene<M>;
};

/** `record`'s own value at `key`; undefined where it has none. */
const own = <T>(record: Readonly<Record<string, T>>, key: string): T | undefined =>
  Object.hasOwn(record, key) ? record[key] : undefined;

/** A text as its spans; none for no text. */
const spansOf = (text: string): readonly Span[] => codeSpans(text);

/**
 * What a drawing knows of the item: the scene, the item as the log has it
 * and as the draft's events leave it, those events, the draft's refused
 * entries its card draws, and its derived fields.
 */
type Seen = Readonly<{
  scene: Scene<L>;
  model: L;
  view: RenderView<L>;
  item: LItem;
  drawn: LItem;
  pending: readonly Queued<L>[];
  refused: readonly Refused<L>[];
  derived: Readonly<Record<string, boolean>>;
}>;

/** What the drawing of `item` knows, from the scene. */
const seenOf = (item: LItem, scene: Scene<L>): Seen => ({
  scene,
  model: scene.view.model,
  view: scene.view,
  item,
  drawn: scene.drawn.get(item.id) ?? item,
  pending: scene.pending.get(item.id) ?? [],
  refused: scene.refused.get(item.id) ?? [],
  derived: scene.derived.get(item.id) ?? {},
});

/** The outcome an event closes an item with: its outcome argument's, given in `args`, or its fixed close's. */
const outcomeOf = (model: L, verb: string, args: Readonly<Record<string, Json>>): string | undefined => {
  const rule = model.events[verb];
  const arg = rule === undefined ? undefined : closingArg(rule);
  const outcome = arg === undefined ? (rule === undefined ? undefined : effectValues(rule, "close")[0]) : args[arg];

  return typeof outcome === "string" ? outcome : undefined;
};

/** The item as the event `verb` with `args` would leave it, for the invariants: moved into its rule's state, and each field its rule sets from `args` set. */
const leftBy = (model: L, item: LItem, verb: string, args: Readonly<Record<string, Json>>): LItem => {
  const rule = model.events[verb];

  return {
    ...item,
    ...(rule?.to === undefined ? {} : { state: rule.to }),
    ...Object.fromEntries(
      (rule === undefined ? [] : effectValues(rule, "set")).flatMap((name) => (Object.hasOwn(args, name) ? [[name, args[name]]] : [])),
    ),
  } as LItem;
};

/**
 * Whether the person may fire the event `verb` with `args` on the item, as
 * the fold's guards say: the verb fires from the item's state on its kind,
 * a role the person holds on it lets them, its conditions hold, and the
 * outcome it closes the item with is one the item's kind has; and, as the
 * fold's last check says, the item it leaves breaks none of the model's
 * invariants.
 */
const personMayFire = (seen: Seen, verb: string, args: Readonly<Record<string, Json>>): boolean => {
  const { model, item } = seen;
  const outcome = outcomeOf(model, verb, args);

  return (
    guardRefusal(model, verb, {
      state: item.state,
      kind: item.kind,
      roles: rolesOf(model, item, model.person),
      actor: model.person,
      args: Object.keys(args),
      hasDefault: item.response?.default !== undefined,
      ...(outcome === undefined ? {} : { outcome }),
    }) === undefined &&
    (outcome === undefined || (model.kinds[item.kind]?.outcomes ?? []).includes(outcome)) &&
    brokenBy(model, seen.view.board, leftBy(model, item, verb, args)) === undefined
  );
};

/** The person's event on the item, its arguments left out where it gives none. */
const personEvent = (model: L, item: LItem, verb: string, args: Readonly<Record<string, Json>>): PersonEvent => ({
  verb,
  item: item.id,
  by: model.person,
  ...(Object.keys(args).length === 0 ? {} : { args }),
});

/** A press that takes queued entries out of the draft: each entry as the draft's parse read it. */
const unqueued = (queued: readonly Queued<L>[]): Press => ({ unqueue: queued.map((each) => each.entry) });

/**
 * An ask's event with the person's words in its argument: as the words
 * themselves where it takes words, or as an answer's words, beside
 * whatever the answer already picks, where it takes a payload.
 */
export const askedWith = (ask: Ask, words: string): PersonEvent => {
  const given = ask.event.args?.[ask.arg];
  const value: Json =
    ask.takes === ARG_TYPE.payload
      ? { ...(typeof given === "object" && given !== null && !Array.isArray(given) ? given : {}), words }
      : words;

  return { ...ask.event, args: { ...ask.event.args, [ask.arg]: value } };
};

/** Whether an event is `verb` with every argument `args` gives. */
const gives = (event: LEvent, verb: string, args: Readonly<Record<string, Json>>): boolean =>
  event.verb === verb && Object.entries(args).every(([name, value]) => event.args?.[name] === value);

/**
 * A control and the emoji its row opens on, which may be empty; for a row
 * whose glyph turns while the draft picks it, an option's, the mark it
 * turns to, `chosenMark`. A row with none keeps its emoji, picked or not.
 */
type Marked = Readonly<{ control: Control; emoji: string; chosenMark?: string }>;

/**
 * What a card's rows are, each opening its rows' part of a key: a
 * control's, by its name; an option's, by its letter; and the answer in
 * words', alone. A key's role is one word with no `.`, so no two rows of
 * a card share a key, whatever the model names its controls.
 */
const ROW = { control: "control", option: "option", words: "words" } as const;

/** A row's key: the site's, the item's, then the row's role and its name among those rows, where it's a row of the card's; the item's alone for its head. */
const keyOf = (seen: Seen, ...part: readonly string[]): string =>
  [seen.view.site, `item-${seen.item.id}`, ...part].join(".");

/** The control a setting draws, its label and emoji; a control with none is drawn by its name, opening on blanks as wide as the card's marks. */
const labelOf = (settings: RenderSettings, name: string): ControlLabel =>
  own(settings.controls, name) ?? { emoji: "", label: name };

/**
 * A press on a control's row: while the draft queues its event, every
 * entry that queues it, to take out, each note of the note's row among
 * them; else, for a control the person types as words, its event asking
 * for them; else its event.
 */
const controlPress = (seen: Seen, form: string | undefined, event: PersonEvent, queued: readonly Queued<L>[]): Press => {
  const rule = seen.model.events[event.verb];
  const arg = form === undefined || rule === undefined ? undefined : argOfType(rule, ARG_TYPE.words);

  return queued.length > 0
    ? unqueued(queued)
    : arg === undefined
      ? { event }
      : { ask: { event, arg, takes: ARG_TYPE.words } };
};

/** A row for each of the model's controls drawn on the item's kind whose event the person may fire on the item, in the model's order. */
const controlsOf = (seen: Seen): readonly Marked[] =>
  Object.entries(seen.model.controls).flatMap(([name, control]) => {
    const args = control.args ?? {};
    const label = labelOf(seen.view.settings, name);
    const queued = seen.pending.filter(({ event }) => gives(event, control.event, args));

    return drawnOn(control, seen.item.kind) && personMayFire(seen, control.event, args)
      ? [
          {
            control: {
              key: keyOf(seen, ROW.control, name),
              label: spansOf(label.label),
              under: [],
              press: controlPress(seen, control.form, personEvent(seen.model, seen.item, control.event, args), queued),
              chosen: queued.length > 0,
            },
            emoji: label.emoji,
          },
        ]
      : [];
  });

/** The answer a pending event gives, where it's the model's answer. */
const answerIn = (rule: AnswerRule, event: LEvent): Answer | undefined => {
  const payload = event.args?.[rule.payloadArg];

  return gives(event, rule.verb, { [rule.outcomeArg]: rule.outcome }) && typeof payload === "object" && payload !== null
    ? (payload as Answer)
    : undefined;
};

/** The glyph an option of a response that picks `picks` is drawn with: its option kind's, from the spec. */
const optionGlyph = (picks: string): string =>
  Object.values(SPEC.options.kinds).find((kind) => kind.picks === picks)?.glyph ?? "";

/** An option's label: its name, then its consequence after the label separator where it has one. */
const optionLabel = (seen: Seen, option: ResponseOption): readonly Span[] =>
  spansOf(
    option.consequence === undefined || option.consequence === ""
      ? option.name
      : `${option.name}${seen.view.settings.labels.separators.label}${option.consequence}`,
  );

/** The lines under an option: its pros, then its cons, each opening on the spec's mark. */
const optionUnder = (option: ResponseOption): readonly Under[] => [
  ...(option.pros ?? []).map((text) => ({ lead: SPEC.options.pro, text: spansOf(text) })),
  ...(option.cons ?? []).map((text) => ({ lead: SPEC.options.con, text: spansOf(text) })),
];

/** The model's answer, where the person may fire it on the item. */
const answerFor = (seen: Seen): AnswerRule | undefined => {
  const rule = answerRuleOf(seen.model);

  return rule !== undefined && personMayFire(seen, rule.verb, { [rule.outcomeArg]: rule.outcome })
    ? rule
    : undefined;
};

/** The answer's event, with the payload where one is given. */
const answerEvent = (seen: Seen, rule: AnswerRule, payload: Payload | undefined): PersonEvent =>
  personEvent(seen.model, seen.item, rule.verb, {
    [rule.outcomeArg]: rule.outcome,
    ...(payload === undefined ? {} : { [rule.payloadArg]: payload as Json }),
  });

/** The answer the draft queues for the item, and the entry it is; none where it queues none. */
type QueuedAnswer = Readonly<{ queued: Queued<L>; answer: Answer }>;

/**
 * The draft's answer on the item the card reads: the first of the answers
 * the fold accepts on it, as the draft's entries step onto the board, so
 * with `1.A`, `1 reopen` and `1.B`, which the fold accepts both answers
 * of, it reads `1.A`.
 */
const queuedAnswer = (seen: Seen, rule: AnswerRule): QueuedAnswer | undefined =>
  seen.pending.flatMap((queued) => {
    const answer = answerIn(rule, queued.event);

    return answer === undefined ? [] : [{ queued, answer }];
  })[0];

/** An answer of the letters `letters`, in the options' order, with the queued answer's words kept. */
const lettersAnswer = (seen: Seen, rule: AnswerRule, queued: QueuedAnswer | undefined, letters: readonly string[]): Press => {
  const words = queued?.answer.words;
  const order = (seen.item.response?.options ?? []).map((option) => option.letter);

  return {
    event: answerEvent(seen, rule, {
      letters: order.filter((letter) => letters.includes(letter)),
      ...(words === undefined || words === "" ? {} : { words }),
    }),
  };
};

/**
 * A press on an option's row, which changes the draft's pick or takes it
 * back with one press: an option it doesn't pick picks it, beside the
 * letters already picked where the response picks any; one it picks takes
 * its letter back off every answer of the item, each answer's other
 * letters and words kept, and an answer left with no letter taken out.
 */
const optionPress = (seen: Seen, rule: AnswerRule, queued: QueuedAnswer | undefined, letter: string): Press => {
  const picked = queued?.answer.letters ?? [];
  const isMany = seen.item.response?.picks === PICKS.any;

  return picked.includes(letter)
    ? { unpick: { item: seen.item.id, letter } }
    : lettersAnswer(seen, rule, queued, isMany ? [...picked, letter] : [letter]);
};

/**
 * A row for each of a question's options, in place of one for its answer,
 * each opening on its option kind's glyph, turned to the chosen mark while
 * the draft picks it; then the row for an answer in words.
 */
const optionRows = (seen: Seen): readonly Marked[] => {
  const rule = answerFor(seen);
  const response = seen.item.response;
  const queued = rule === undefined ? undefined : queuedAnswer(seen, rule);

  return rule === undefined || response === undefined
    ? []
    : [
        ...response.options.map((option) => ({
          control: {
            key: keyOf(seen, ROW.option, option.letter),
            label: optionLabel(seen, option),
            letter: option.letter,
            under: optionUnder(option),
            press: optionPress(seen, rule, queued, option.letter),
            chosen: (queued?.answer.letters ?? []).includes(option.letter),
          },
          emoji: optionGlyph(response.picks),
          chosenMark: seen.view.settings.marks.chosen,
        })),
        wordsRow(seen, rule, queued),
      ];
};

/**
 * The row for an answer in words: while the draft's answer has words, a
 * press takes the words back off every answer of the item, each answer's
 * letters kept and one in words alone taken out; else it asks for the
 * words, the answer's letters kept beside them.
 */
const wordsRow = (seen: Seen, rule: AnswerRule, queued: QueuedAnswer | undefined): Marked => {
  const { answer } = seen.view.settings;
  const words = queued?.answer.words ?? "";
  const letters = queued?.answer.letters ?? [];

  return {
    control: {
      key: keyOf(seen, ROW.words),
      label: spansOf(answer.label),
      under: [],
      press:
        words !== ""
          ? { unsay: { item: seen.item.id } }
          : {
              ask: {
                event: answerEvent(seen, rule, letters.length === 0 ? undefined : { letters }),
                arg: rule.payloadArg,
                takes: ARG_TYPE.payload,
              },
            },
      chosen: words !== "",
    },
    emoji: answer.emoji,
  };
};

/**
 * What a special case does to an item's drawing: the rows it draws in place
 * of a transition's; the clause it adds to the status clause; and whether
 * it holds the item to a line, dim, with no control.
 */
type SpecialRule = Readonly<{
  rows: (seen: Seen) => readonly Marked[];
  clause: (seen: Seen, name: string) => readonly string[];
  holds: boolean;
}>;

/** The special case's clause, by its name's label. */
const namedClause = (seen: Seen, name: string): readonly string[] => [own(seen.view.settings.labels.special, name) ?? name];

/**
 * What each special case does, by the spec's `special` names: a question's
 * options draw a row each in place of its answer's, then a row for an
 * answer in words; an item that blocks the agent says so; an item being
 * reassessed says so, dim at line density, with no control.
 */
export const SPECIAL: Readonly<Record<keyof Spec["item"]["special"], SpecialRule>> = {
  options: { rows: optionRows, clause: () => [], holds: false },
  "blocks-agent": { rows: () => [], clause: namedClause, holds: false },
  reassessing: { rows: () => [], clause: namedClause, holds: true },
};

/** The special cases that hold of the item, by the model's `special` names that the table has: each reads the item field it names, or the derived field of its name. */
const specialsOf = (seen: Seen): readonly Readonly<{ name: string; rule: SpecialRule }>[] =>
  Object.entries(seen.model.special).flatMap(([name, special]) => {
    const rule = own<SpecialRule>(SPECIAL, name);
    const holds =
      special.field === undefined
        ? seen.derived[name] === true
        : (seen.item as Readonly<Record<string, unknown>>)[special.field] !== undefined;

    return rule === undefined || !holds ? [] : [{ name, rule }];
  });

/** Whether a special case that holds of the item holds it to a line, dim, with no control. */
const isHeld = (seen: Seen): boolean => specialsOf(seen).some(({ rule }) => rule.holds);

/** An actor as its class's label, or, for a class with none, its own name, the id after its class where it has one. */
const actorText = (settings: RenderSettings, actor: string): string => {
  const id = actor.slice(classOf(actor).length + 1);

  return own(settings.labels.actors, classOf(actor)) ?? (id === "" ? actor : id);
};

/** An item's id as a row draws it, after the model's id mark: `#12`. */
const idText = (seen: Seen, id: number): string => `${seen.model["id-mark"]}${id}`;

/** Whether the item `id`, as the board has it, is closed. */
const isClosed = (seen: Seen, id: number): boolean => {
  const item = seen.scene.items.get(id);

  return item !== undefined && categoryOf(seen.model, item.state) === CLOSED;
};

/**
 * Whether a link of the relation `rel` still holds by the item `to` at
 * one end of it, its target's or its linker's: a closed one doesn't, a
 * closed blocker blocking nothing and a closed waiter freed by nothing,
 * but for a relation whose link closes its target itself.
 */
const isLive = (seen: Seen, rel: string, to: number): boolean =>
  seen.model.relations[rel]?.closes !== undefined || !isClosed(seen, to);

/** A target's latest status, the board's joined by those the view knows from elsewhere, as the predicates read it. */
const targetStatus = (seen: Seen, to: string): string | undefined =>
  statusOf(seen.model, boardStatuses(seen.view.board), to, seen.view.statuses);

/**
 * How a link stands: `holds`, drawn by its relation's label; `released`,
 * its target's status having unblocked the item with a warning, drawn by
 * the relation's released label; or `gone`, not drawn.
 */
type Standing = "holds" | "released" | "gone";

/**
 * How a link of the relation `rel` to `to` stands: to an item, holding
 * where `isLive` says, else gone; to anything else, holding but where its
 * relation is one an unblocking status acts through, as
 * `unblockedThrough` names them, and its latest status unblocks the item,
 * then released where that status warns and gone where it doesn't: a
 * running shell behind `blocked-by` holds, a failed one is released, a
 * completed one is gone, and an `about` link, which nothing unblocks,
 * holds whatever its target's status.
 */
const standingOf = (seen: Seen, rel: string, to: string): Standing => {
  const id = itemOfTarget(to);
  const status = id === undefined ? targetStatus(seen, to) : undefined;
  const rule = status === undefined ? undefined : statusRule(seen.model, to, status);

  return id !== undefined
    ? isLive(seen, rel, id)
      ? "holds"
      : "gone"
    : !unblockedThrough(seen.model).includes(rel) || rule?.unblocks !== true
      ? "holds"
      : rule.warns === true
        ? "released"
        : "gone";
};

/**
 * A link's target as a row names it: an item by its id; anything else as
 * the link holds it, in its type's form, `shell:b1`, with its latest
 * status where it has one, and the warning mark after a status that
 * warns, whether or not it unblocks, `github:o/r#12 (closed) ❗`.
 */
const targetText = (seen: Seen, to: string): string => {
  const id = itemOfTarget(to);
  const status = id === undefined ? targetStatus(seen, to) : undefined;
  const warns = status !== undefined && statusRule(seen.model, to, status)?.warns === true;

  return id !== undefined
    ? idText(seen, id)
    : status === undefined
      ? to
      : `${to} (${status})${warns ? `${seen.view.settings.labels.separators.word}${seen.view.settings.marks.warns}` : ""}`;
};

/** A relation's label, by its name, its inverse's or its released name. */
const relationText = (seen: Seen, name: string): string => own(seen.view.settings.labels.relations, name) ?? name;

/** A clause naming `targets` by the relation `name`'s label: `blocked by #12, #13`; none for no target. */
const relationClause = (seen: Seen, name: string, targets: readonly string[]): readonly string[] => {
  const { word, list } = seen.view.settings.labels.separators;

  return targets.length === 0 ? [] : [`${relationText(seen, name)}${word}${targets.join(list)}`];
};

/** The targets of the item's links of the relation `rel` that stand as `standing`. */
const standingTargets = (seen: Seen, rel: string, standing: Standing): readonly string[] =>
  seen.item.links.filter((link) => link.rel === rel && standingOf(seen, rel, link.to) === standing).map((link) => link.to);

/**
 * What the item's links point at, in the model's order, two clauses per
 * relation: the links that hold, by the relation's label, `blocked by
 * #12`; then the released ones, by its released name's label, or by its
 * own where the model gives it no released name, `after shell:b1
 * (failed) ❗`.
 * Each target is drawn as `targetText` draws it, the warning mark after
 * a status that warns.
 */
const linkClauses = (seen: Seen): readonly string[] =>
  Object.entries(seen.model.relations).flatMap(([rel, relation]) => [
    ...relationClause(
      seen,
      rel,
      standingTargets(seen, rel, "holds").map((to) => targetText(seen, to)),
    ),
    ...relationClause(
      seen,
      relation.released ?? rel,
      standingTargets(seen, rel, "released").map((to) => targetText(seen, to)),
    ),
  ]);

/** What the items whose links to it still hold make the item, a clause per inverse, each linker still live: `frees #14`. */
const inverseClauses = (seen: Seen): readonly string[] =>
  Object.entries(seen.model.relations).flatMap(([rel, relation]) =>
    relation.inverse === undefined || !isLive(seen, rel, seen.item.id)
      ? []
      : relationClause(
          seen,
          relation.inverse,
          linkersOf(seen.view.board, itemTarget(seen.item.id), rel)
            .filter((linker) => isLive(seen, rel, linker))
            .map((linker) => idText(seen, linker)),
        ),
  );

/** A payload as a clause says it: an answer's letters and words, an item by its id, text as it is. */
const payloadText = (seen: Seen, payload: Payload | undefined): string =>
  payload === undefined
    ? ""
    : typeof payload === "number"
      ? idText(seen, payload)
      : typeof payload === "string"
        ? payload
        : [pickText(payload.letters ?? []), payload.words ?? ""]
            .filter((part) => part !== "")
            .join(seen.view.settings.labels.separators.label);

/**
 * What closed the item, as the draft's events leave it, the state its mark
 * shows: its outcome, then its payload; none where the draft queues an
 * event on it, which the queued clause names in its place.
 */
const resolutionClause = (seen: Seen): readonly string[] => {
  const resolution = seen.drawn.resolution;

  return resolution === undefined || seen.pending.length > 0
    ? []
    : [
        [resolution.outcome, payloadText(seen, resolution.payload)]
          .filter((part) => part !== "")
          .join(seen.view.settings.labels.separators.word),
      ];
};

/** A pending event as the queued clause names it: the word of the control it is, an answer's payload, or its verb. */
const pendingText = (seen: Seen, event: LEvent): string => {
  const control = Object.entries(seen.model.controls).find(([, each]) => gives(event, each.event, each.args ?? {}));
  const rule = answerRuleOf(seen.model);
  const answer = rule === undefined ? undefined : answerIn(rule, event);

  return answer !== undefined
    ? payloadText(seen, answer)
    : control !== undefined
      ? (control[1].word ?? control[0])
      : event.verb;
};

/** What the draft queues for the item: `queued: B`. */
const queuedClause = (seen: Seen): readonly string[] => {
  const { label, list } = seen.view.settings.labels.separators;

  return seen.pending.length === 0
    ? []
    : [`${seen.view.settings.labels.queued}${label}${seen.pending.map(({ event }) => pendingText(seen, event)).join(list)}`];
};

/**
 * A refused entry as the refused clause names it: what was typed, an event
 * as the queued clause names one, the words as they are where they decide
 * none, after the id of the item it names where that isn't the item drawn,
 * `#12 D` on a superseded question's head; then why, by the reason's label,
 * or the reason itself where the settings give it none, in brackets.
 */
const refusedText = (seen: Seen, { entry, refusal }: Refused<L>): string => {
  const typed = "verb" in refusal.event ? pendingText(seen, refusal.event) : refusal.event.words;
  const named =
    entry.item === undefined || entry.item === seen.item.id ? "" : `${idText(seen, entry.item)}${seen.view.settings.labels.separators.word}`;

  return `${named}${typed} (${own(seen.view.settings.labels.refusals, refusal.reason) ?? refusal.reason})`;
};

/** What the draft holds that the fold refused, drawn on the item: `refused: D (no such option)`. */
const refusedClause = (seen: Seen): readonly string[] => {
  const { label, list } = seen.view.settings.labels.separators;

  return seen.refused.length === 0
    ? []
    : [`${seen.view.settings.labels.refused}${label}${seen.refused.map((refused) => refusedText(seen, refused)).join(list)}`];
};

/**
 * The status clause's parts: what closed the item, what makes it special,
 * what its links point at, what links to it, what the draft queues, and
 * what the draft holds that the fold refused.
 */
const clauses = (seen: Seen): readonly string[] => [
  ...resolutionClause(seen),
  ...specialsOf(seen).flatMap(({ name, rule }) => rule.clause(seen, name)),
  ...linkClauses(seen),
  ...inverseClauses(seen),
  ...queuedClause(seen),
  ...refusedClause(seen),
];

/** The model's fields of the text type, in its order: the first is the item's summary, the rest its body. */
const textFields = (model: L, item: LItem): readonly string[] =>
  Object.entries(model.fields).flatMap(([name, type]) => {
    const value = (item as Readonly<Record<string, unknown>>)[name];

    return type === FIELD_TYPE.text && typeof value === "string" && value !== "" ? [value] : [];
  });

/** The glyph the item's kind is drawn with: its preset's, where it has one, else its kind's. */
const glyphOf = (model: L, item: LItem): string => {
  const field = fieldOfType(model, FIELD_TYPE.preset);
  const preset = field === undefined ? undefined : (item as Readonly<Record<string, unknown>>)[field];

  return (typeof preset === "string" ? model.presets[preset]?.glyph : undefined) ?? model.kinds[item.kind]?.glyph ?? "";
};

/** Whether the owner is drawn: not under a node that already groups by a facet of the field the owner's role reads. */
const showsOwner = (seen: Seen): boolean =>
  !(seen.view.grouped ?? []).some((facet) => seen.model.facets[facet]?.of === ROLE.owner);

/** The item's head: its mark, glyph and id, its summary, and, past a chip, its owner and status clause, each after the divider. */
const headOf = (seen: Seen, density: Density): Target => {
  const [summary = ""] = textFields(seen.model, seen.item);
  const fields =
    density === "chip"
      ? []
      : [...(showsOwner(seen) ? [actorText(seen.view.settings, seen.item.owner)] : []), ...clauses(seen)];

  return {
    key: keyOf(seen),
    press: { open: seen.item.id },
    mark: [seen.model.states[seen.drawn.state]?.mark ?? seen.drawn.state].filter((part) => part !== ""),
    tail: [glyphOf(seen.model, seen.item), idText(seen, seen.item.id)].filter((part) => part !== ""),
    pad: 0,
    text: [...spansOf(summary), ...fields.map((text) => ({ text: `${LAYOUT.divider}${text}`, isCode: false }))],
    under: [],
    chosen: false,
  };
};

/** Each control a card draws, and the mark it opens on: the special cases' rows, its options in place of its answer, then the model's controls; none for an item a special case holds. */
const markedOf = (seen: Seen): readonly Marked[] =>
  isHeld(seen) ? [] : [...specialsOf(seen).flatMap(({ rule }) => rule.rows(seen)), ...controlsOf(seen)];

/**
 * The controls a card draws, each with the mark its row opens on: the
 * mark it turns to while the draft picks it, where it has one, an
 * option's chosen mark, else its own emoji, picked or not, which may be
 * empty; and the blank cells after it, `pad`, that bring it to the widest
 * of the card's emojis and the marks its rows turn to, so a pick moves no
 * text, and a control with no emoji's label lines up with the others'. A
 * mark that is only white space counts as none, as `shownMark` draws it. A
 * card none of whose rows has an emoji has a width of none, and no pad.
 */
export const cardControls = <M extends ItemShape = SpecItem>(
  item: ItemOf<M>,
  scene: Scene<M>,
): readonly Readonly<{ control: Control; mark: string; pad: number }>[] => {
  const seen = seenOf(item as unknown as LItem, scene as unknown as Scene<L>);
  const marked = markedOf(seen);
  const width = widestCells(marked.flatMap((each) => [each.emoji, each.chosenMark ?? ""]).map(shownMark));

  return marked
    .map((each) => ({
      control: each.control,
      mark: shownMark(each.control.chosen && each.chosenMark !== undefined ? each.chosenMark : each.emoji),
    }))
    .map((each) => ({ ...each, pad: width - cellWidth(each.mark) }));
};

/**
 * An item drawn at a density, as a neutral layout: a chip, its mark, glyph
 * and id and its summary; a line, the row grammar; a card, the line, its
 * other text fields, and its controls, each `controlRow`'s. An item a
 * special case holds is drawn at line density, whatever density is asked,
 * dim, with no control. Dim while the item, as the draft's events leave
 * it, is closed, or a special case holds it.
 */
export const render = <M extends ItemShape = SpecItem>(item: ItemOf<M>, density: Density, scene: Scene<M>): Layout => {
  const seen = seenOf(item as unknown as LItem, scene as unknown as Scene<L>);
  const held = isHeld(seen);
  const drawnAt = held ? "line" : density;
  const isCard = drawnAt === "card";

  return {
    item: item.id,
    density: drawnAt,
    dim: categoryOf(seen.model, seen.drawn.state) === CLOSED || held,
    head: headOf(seen, drawnAt),
    lines: isCard ? textFields(seen.model, seen.item).slice(1).map(spansOf) : [],
    controls: isCard ? cardControls(item, scene).map(({ control, mark, pad }) => controlRow(control, mark, pad)) : [],
  };
};
