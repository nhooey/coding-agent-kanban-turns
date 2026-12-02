// What the item tool answers a call with. The board it steps the call's
// events onto is the session's log folded, with the statuses read live,
// and the events of the running turn's calls it answered earlier whose
// results the transcript doesn't hold yet. The tool's calls are taken to
// run one at a time, which the engine's types imply without saying: a
// tool the plugin registers carries no `isConcurrencySafe`, which on a
// tool a `tool.list` hook adds says "a call may run beside other such
// calls". So a call answered before the previous call's result is written
// steps that call's events from what the tool kept of it. The tool keeps
// the running turn's calls alone, and steps none of them the turns hold a
// result for, an error's included, or whose events the log cites. A call
// is answered as a step of the calls kept, so calls answered at once, as
// a plugin's own calls may be, are stepped one onto another. The ids the
// tool gives agree with the log's where the results lie in the order the
// calls were answered and the read holds every entry of the running turn
// the log will: an entry it lacks, such as a question's answer the
// transcript doesn't hold yet, or one landing between a call's answer and
// its result, can give the log another id.
//
// The call is read as the adapter reads it from the transcript, by
// `declaredBy`, the envelope's keys passed over, so the tool's answer and
// the log's events agree for every input the hook is handed as the model
// sent it. Each event of a call is stepped in order, as `step` judges it,
// by the tool's actor in the running turn; a refused one changes nothing
// and the events around it stand. A subagent's call, and one while no
// turn runs, is denied, and declares nothing; an input of no call's shape
// is refused whole, in a result that is no error. The result is plain
// text: a line counting what the call did, then each item an accepted
// event acted on, at line density, as the call leaves it, then each
// refusal, the reader's and the fold's, with why, in the settings' words,
// and what was wrong where the spec says. A call with no events gives the
// board: how many items are open, then every item not closed, at line
// density, grouped by its owner's class. After a compaction, the first
// prompt submitted between turns that enters the conversation holds the
// same board in its context, after a line saying why. Pure.

import { AFTER_COMPACTION } from "../protocol/instructions.ts";
import { CLOSED, OPEN, argOfType, classOf, creates, isResponse, mustChange, roleOf, ruleOf, whenOf } from "../protocol/item-model.ts";
import { letterRangeInWords } from "../protocol/kinds.ts";
import { ARG, FIELD_TYPE, requiredArgs } from "../protocol/primitives.ts";
import { EVENTS, EVENT_KEYS, ITEM_ACTOR, declaredBy, steppedOf } from "../protocol/item-tool.ts";
import type { Declared, Stamp } from "../protocol/item-tool.ts";
import { field, isObject, parsedJson, sameJson } from "../json/fields.ts";
import { OPTION_LETTERS, editedResponse, isSameResponse, lettersOf, optionsFault, strayLetter } from "../items/shapes.ts";
import type { OptionsFault } from "../items/shapes.ts";
import { inWords } from "../text/words.ts";
import { acceptedCount, boardAccepted, boardItems, boardRefused, itemAt, refusedCount } from "../items/board.ts";
import type { Accepted, Board, Context, Entry, Refusal } from "../items/board.ts";
import { foldStatuses, logOf, step } from "../items/fold.ts";
import { categoryOf } from "../items/predicates.ts";
import { statusesOf } from "../items/statuses.ts";
import { itemText } from "./render-text.ts";
import { sceneOf } from "./render.ts";
import type { RenderSettings, Scene } from "./render.ts";
import type { Condition, DeclaredCall, EventOf, EventRule, ItemOf, ItemShape, Settings, StatusRead, StoredCall, Turn } from "../../types/index.d.ts";

/** The site an item tool's result draws items in. */
const SITE = "item-tool";

/** What the result says where no event of a call acted on an item and none was refused, and where the board holds no open item. */
export const NOTHING_CHANGED = "No event changed an item.";
export const NOTHING_OPEN = "No item is open.";

/** What a subagent's call of the tool is answered with: it declares nothing, since a subagent's report is an observation. */
export const SUBAGENT_TEXT =
  "The item tool declares items for the main conversation alone: a subagent's call declares nothing, and no item was raised or changed. Put what you found in your report instead.";

/** What a call is answered with when the tool fails before it answers, with why: nothing was declared. */
export const failedText = (why: string): string =>
  `The item tool failed before it answered (${why}), so nothing was declared; call it again.`;

/** No call declared, as the session starts. */
export const NO_CALLS: readonly StoredCall[] = [];

/** A call as the state keeps it: its events as JSON text. */
export const storedOf = (call: DeclaredCall): StoredCall => ({ ...call, events: JSON.stringify(call.events) });

/** Whether a value read back from a kept call's text is an event: an object whose verb, actor and turn are strings. */
const isKeptEvent = (value: unknown): value is EventOf =>
  isObject(value) && ["verb", "by", "in"].every((key) => typeof field(value, key) === "string");

/** A call as the state kept it, read back: the events its text holds, none where the text holds no list. */
export const keptOf = (stored: StoredCall): DeclaredCall => {
  const events = parsedJson(stored.events);

  return { ...stored, events: Array.isArray(events) ? events.filter(isKeptEvent) : [] };
};

/** What the tool reads besides the call: the model, the settings' words, the session's turns, the statuses read live and the calls it answered earlier. */
export type ItemToolView = Readonly<{
  model: ItemShape;
  settings: RenderSettings;
  texts: Settings["item-tool"];
  turns: readonly Turn[];
  statuses: readonly StatusRead[];
  calls: readonly DeclaredCall[];
  now?: number;
}>;

/** The loop a call runs in: a subagent's, by its id, or the main conversation's, with none. */
export type Loop = Readonly<{ agentId?: string }>;

/** A call as the tool answers it: its id, the time it's answered at, where known, and the loop it runs in. */
export type ItemCall = Loop & Readonly<{ id: string; at?: string }>;

/**
 * An event of a call, judged: the items it acted on, accepted; or why it
 * was refused, with the verb and item it named where it named them, what
 * was wrong where the spec says, and whether it's the call's input
 * refused whole.
 */
export type Verdict =
  | Readonly<{ accepted: readonly Accepted<ItemShape>[] }>
  | Readonly<{ refused: string; verb?: string; item?: number; detail?: string; whole?: true }>;

/** Whether a loop's calls may declare anything: the main conversation's, and no subagent's, whose report is an observation. */
export const mayDeclare = (loop: Loop): boolean => loop.agentId === undefined;

/** The running turn: the latest the transcript holds, which a tool is called in. */
const runningOf = (turns: readonly Turn[]): string | undefined => turns.at(-1)?.id;

/** The ids of the calls the log cites, which their events are read back from once their results are written. */
const citedIn = (log: readonly Entry<ItemShape>[]): ReadonlySet<string> =>
  new Set(log.flatMap((entry) => ("evidence" in entry && typeof entry.evidence === "string" ? [entry.evidence] : [])));

/**
 * The calls kept whose events the tool still steps: each of the running
 * turn's that the turns hold no result for, an error's included, and
 * none of whose events the log cites.
 */
export const unwrittenCalls = (calls: readonly DeclaredCall[], turns: readonly Turn[]): readonly DeclaredCall[] =>
  unwrittenIn(calls, turns, runningOf(turns));

/** The calls kept whose events are still stepped while `running` runs: none where no turn runs. */
const unwrittenIn = (
  calls: readonly DeclaredCall[],
  turns: readonly Turn[],
  running: string | undefined,
): readonly DeclaredCall[] => {
  const written = new Set([...citedIn(logOf(turns, running)), ...turns.flatMap((turn) => turn.answeredCalls ?? [])]);

  return running === undefined ? [] : calls.filter((call) => call.in === running && !written.has(call.evidence));
};

/**
 * The board with `running` the turn that runs, or none: the session's log,
 * that turn not ended, folded with the statuses read live as the pane
 * merges them, then the events of its calls kept whose results the
 * transcript doesn't hold yet, in the order they were answered.
 */
const boardWith = (view: ItemToolView, running: string | undefined, context: Context): Board<ItemShape> =>
  unwrittenIn(view.calls, view.turns, running)
    .flatMap((call) => call.events)
    .reduce(
      (board, event) => step(view.model, board, event, context),
      foldStatuses(
        view.model,
        logOf(view.turns, running),
        statusesOf(view.model, view.statuses, view.turns.map((turn) => turn.id)).known,
        context,
      ),
    );

/** The board a call is stepped onto: as `boardWith` folds it, the latest turn running, as it does while a tool is called. */
export const boardBefore = (view: ItemToolView, context: Context = {}): Board<ItemShape> =>
  boardWith(view, runningOf(view.turns), context);

/** A condition in words: each fact it tests, with the values it takes, or that it's given or not. */
const conditionWords = (when: Condition): string =>
  Object.entries(when)
    .map(([fact, value]: readonly [string, readonly string[] | boolean]) =>
      typeof value === "boolean" ? (value ? fact : `no ${fact}`) : `${fact} ${inWords(value, "or")}`,
    )
    .join(", ");

/** The conditions a rule fires on, in words: its own, then each role's that has one. */
const conditionsOf = (rule: EventRule): readonly string[] => [
  ...(rule.when === undefined ? [] : [conditionWords(rule.when)]),
  ...rule.by.flatMap((entry) => {
    const when = whenOf(entry);

    return when === undefined ? [] : [`${roleOf(entry)}: ${conditionWords(when)}`];
  }),
];

/** What's wrong with an event's arguments, as the spec says it: each it gives that its rule doesn't take, and each its rule needs that it doesn't give. */
const argumentFaults = (model: ItemShape, rule: EventRule, event: EventOf): readonly string[] => {
  const given = Object.keys(event.args ?? {});
  const taken = new Set([...Object.keys(rule.args ?? {}), ...(creates(rule) ? Object.keys(model.fields) : [])]);

  return [
    ...given.filter((name) => !taken.has(name)).map((name) => `\`${name}\` isn't an argument of ${event.verb}`),
    ...requiredArgs(rule)
      .filter((name) => !given.includes(name))
      .map((name) => `${event.verb} needs \`${name}\``),
  ];
};

/**
 * Why a letter can't be an option's, in words: it isn't one of the
 * reference grammar's, the letters an option takes, named by the spec's
 * range alone, whatever its letters' case.
 */
const strayWords = (letter: string): string =>
  `${letter} is no option's letter: an option takes one letter of ${letterRangeInWords(OPTION_LETTERS)}`;

/**
 * Why options and a default can't be an item's, in words, by the
 * arguments they're given in, `options` and `letter`, where the rule
 * takes them, on the item `on`.
 */
const optionsFaultWords = (fault: OptionsFault, names: Readonly<{ options: string; letter?: string }>, on: string): string =>
  fault.fault === "none"
    ? `${on} has no options`
    : fault.fault === "shape"
      ? `\`${names.options}\` must be options, one or more, each with a letter and a name, each letter once`
      : fault.fault === "undefaulted"
        ? `${on} was raised with no default, and \`${names.letter ?? ""}\` only moves a default the person was shown`
        : fault.fault === "stray"
          ? strayWords(fault.letter ?? "")
          : fault.fault === "retired"
            ? `${fault.letter ?? ""} is retired on ${on}, where it named another option`
            : fault.fault === "reworded"
              ? `${fault.letter ?? ""} names another option on ${on}, so other words take a letter ${on} never had`
              : fault.fault === "unoffered"
                ? `\`${names.letter ?? ""}\` must be the letter of one of the options ${on} holds after the edit${fault.letter === undefined ? "" : `, and ${fault.letter} is none of them`}`
                : names.letter === undefined
                  ? `${fault.letter ?? ""} is ${on}'s default, which its options keep`
                  : `${fault.letter ?? ""} is ${on}'s default, so options that leave it out give \`${names.letter}\` too, the letter of the default in its place`;

/**
 * What's wrong with the responses a creating event gives: each, of a
 * field of the type `response`, whose options are a response's but name
 * a letter that isn't one of the reference grammar's. None for any other
 * event.
 */
const responseFaults = (model: ItemShape, rule: EventRule, event: EventOf): readonly string[] =>
  creates(rule)
    ? Object.entries(event.args ?? {}).flatMap(([name, value]) => {
        const stray = model.fields[name] === FIELD_TYPE.response && isResponse(value) ? strayLetter(lettersOf(value)) : undefined;

        return stray === undefined ? [] : [strayWords(stray)];
      })
    : [];

/**
 * What's wrong with an event that must change its item, as `mustChange`
 * says: it gives none of the arguments that would; the options or the
 * default it gives can't be the item's, as `optionsFault` says; or each
 * argument it gives leaves the item as it was. None for any other event.
 */
const changeFaults = (model: ItemShape, rule: EventRule, event: EventOf, item: ItemOf<ItemShape> | undefined): readonly string[] => {
  const args = event.args ?? {};
  const changing = Object.keys(rule.args ?? {}).filter((name) => !requiredArgs(rule).includes(name));
  const given = changing.filter((name) => args[name] !== undefined);
  const options = argOfType(rule, ARG.options) ?? "";
  const letter = argOfType(rule, ARG.letter);
  const borne = [options, letter ?? ""].filter((name) => name !== "" && args[name] !== undefined);
  const fault = borne.length === 0 ? undefined : optionsFault(item?.response, args[options], args[letter ?? ""]);
  const on = `${model["id-mark"]}${item?.id ?? event.item ?? ""}`;
  const unchanged = given.every((name) =>
    borne.includes(name)
      ? isSameResponse(editedResponse(item?.response, args[options], args[letter ?? ""]), item?.response)
      : sameJson(args[name], field(item, name)),
  );

  return !mustChange(rule) || item === undefined
    ? []
    : given.length === 0
      ? [`${event.verb} needs one of ${inWords(changing.map((name) => `\`${name}\``), "or")}`]
      : fault !== undefined
        ? [optionsFaultWords(fault, { options, ...(letter === undefined ? {} : { letter }) }, on)]
        : unchanged
          ? [`it leaves ${on} as it was`]
          : [];
};

/**
 * What's wrong with an event's arguments: their names, as
 * `argumentFaults` says, or else a raise's responses, as `responseFaults`
 * says, and the change it must make, as `changeFaults` says.
 */
const payloadFaults = (model: ItemShape, rule: EventRule, event: EventOf, item: ItemOf<ItemShape> | undefined): readonly string[] =>
  ((named) => (named.length > 0 ? named : [...responseFaults(model, rule, event), ...changeFaults(model, rule, event, item)]))(
    argumentFaults(model, rule, event),
  );

/**
 * What was wrong with an event the fold refused, as the spec says it, on
 * the board before it: for `state`, the item's state and the states the
 * verb fires from; for `condition`, the conditions it fires on; for
 * `payload`, the arguments and the change an event must make; and the
 * items the refusal names, a superseded question's head or the item a
 * link may not be added to. None where there's nothing to say.
 */
const refusalDetail = (model: ItemShape, board: Board<ItemShape>, event: EventOf, refusal: Refusal<ItemShape>): string | undefined => {
  const rule = ruleOf(model, event.verb);
  const item = event.item === undefined ? undefined : itemAt(board, event.item);
  const mark = model["id-mark"];
  const named = [refusal.head, refusal.target].flatMap((id) => (id === undefined ? [] : [`${mark}${id}`]));
  const parts = [
    ...(rule === undefined
      ? []
      : refusal.reason === "state" && item !== undefined
        ? [`${mark}${item.id} is ${item.state}, and ${event.verb} fires from ${inWords(rule.from ?? [], "or")}`]
        : refusal.reason === "condition"
          ? conditionsOf(rule)
          : refusal.reason === "payload"
            ? payloadFaults(model, rule, event, item)
            : []),
    ...(named.length === 0 ? [] : [inWords(named)]),
  ];

  return parts.length === 0 ? undefined : parts.join("; ");
};

/** What was wrong with an entry the reader refused, by the key it's wrong at: the call's input's, or the entry's. */
const keyDetail = (key: string, whole: boolean): string =>
  whole
    ? key === EVENTS
      ? `\`${EVENTS}\` isn't a list`
      : `\`${key}\` isn't a key of the call's input, which gives its events in \`${EVENTS}\``
    : Object.hasOwn(EVENT_KEYS, key)
      ? `\`${key}\` must be ${EVENT_KEYS[key] ?? ""}`
      : `\`${key}\` isn't a key of an event, which gives ${inWords(Object.keys(EVENT_KEYS).map((each) => `\`${each}\``))}`;

/** An entry the reader refused, as a verdict, with what was wrong where it says. */
const readerVerdict = (entry: Extract<Declared, { refused: string }>): Verdict => ({
  refused: entry.refused,
  ...(entry.verb === undefined ? {} : { verb: entry.verb }),
  ...(entry.item === undefined ? {} : { item: entry.item }),
  ...(entry.key === undefined ? {} : { detail: keyDetail(entry.key, entry.whole === true) }),
  ...(entry.whole === true ? { whole: true } : {}),
});

/** Each entry of a call judged in order on the board, and the board it leaves: one the reader refused changes nothing, and every other is stepped as `step` judges it. */
export const judged = (
  model: ItemShape,
  board: Board<ItemShape>,
  entries: readonly Declared[],
  context: Context = {},
): Readonly<{ board: Board<ItemShape>; verdicts: readonly Verdict[] }> =>
  entries.reduce<Readonly<{ board: Board<ItemShape>; verdicts: readonly Verdict[] }>>(
    (sofar, entry) => {
      if ("refused" in entry) {
        return { board: sofar.board, verdicts: [...sofar.verdicts, readerVerdict(entry)] };
      }
      const after = step(model, sofar.board, entry.event, context);
      const refusal = boardRefused(after, refusedCount(sofar.board))[0];
      const detail = refusal === undefined ? undefined : refusalDetail(model, sofar.board, entry.event, refusal);

      return {
        board: after,
        verdicts: [
          ...sofar.verdicts,
          refusal === undefined
            ? { accepted: boardAccepted(after, acceptedCount(sofar.board)) }
            : {
                refused: refusal.reason,
                verb: entry.event.verb,
                ...(entry.event.item === undefined ? {} : { item: entry.event.item }),
                ...(detail === undefined ? {} : { detail }),
              },
        ],
      };
    },
    { board, verdicts: [] },
  );

/** The scene the result draws a board's items in: no draft, in the running turn. */
const sceneFor = (view: ItemToolView, board: Board<ItemShape>): Scene<ItemShape> => {
  const running = runningOf(view.turns);

  return sceneOf({
    site: SITE,
    model: view.model,
    board,
    draft: "",
    settings: view.settings,
    ...(running === undefined ? {} : { running, latest: running }),
    ...(view.now === undefined ? {} : { now: view.now }),
  });
};

/**
 * A refusal's line: the settings' opening, the event's place in the call,
 * its verb and the item it named, and why, with what was wrong where it
 * says; for the call's input refused whole, the opening and why alone.
 */
const refusalLine = (view: ItemToolView, n: number, verdict: Extract<Verdict, { refused: string }>): string => {
  const why = view.settings.labels.refusals[verdict.refused] ?? verdict.refused;
  const reason = verdict.detail === undefined ? why : `${why}: ${verdict.detail}`;
  const named = [verdict.verb ?? "", verdict.item === undefined ? "" : `${view.model["id-mark"]}${verdict.item}`]
    .filter((part) => part !== "")
    .join(" ");

  return verdict.whole === true
    ? `${view.settings.labels.refused}: ${reason}`
    : `${view.settings.labels.refused} ${n + 1}:${named === "" ? "" : ` ${named}`} (${reason})`;
};

/** How many of a thing, by its singular, in words: `1 item`, `2 items`. */
const counted = (count: number, singular: string): string => `${count} ${singular}${count === 1 ? "" : "s"}`;

/**
 * A call's result: a line counting the items its accepted events acted
 * on and the events it refused, then each item an accepted event acted
 * on, once, in the order the events first acted on it, at line density
 * as the call leaves it, then each refused event's line; or that nothing
 * changed.
 */
export const callText = (view: ItemToolView, board: Board<ItemShape>, verdicts: readonly Verdict[]): string => {
  const scene = sceneFor(view, board);
  const acted = [
    ...new Set(
      verdicts.flatMap((verdict) =>
        "accepted" in verdict ? verdict.accepted.flatMap((accepted) => (accepted.item === undefined ? [] : [accepted.item])) : [],
      ),
    ),
  ].flatMap((id) => {
    const item = itemAt(board, id);

    return item === undefined ? [] : [itemText(item, "line", scene)];
  });
  const refused = verdicts.flatMap((verdict, n) => ("refused" in verdict ? [refusalLine(view, n, verdict)] : []));
  const count = [
    ...(acted.length === 0 ? [] : [counted(acted.length, "item")]),
    ...(refused.length === 0 ? [] : [`${refused.length} ${view.settings.labels.refused}`]),
  ].join(", ");

  return count === "" ? NOTHING_CHANGED : [count, ...acted, ...refused].join("\n");
};

/** An owner's class as the board's groups name it: the settings' word for it, or the class. */
const classLabel = (view: ItemToolView, actorClass: string): string =>
  view.settings.labels.actors[actorClass] ?? actorClass;

/** What opens an item's line on the board, under its owner's class. */
const BOARD_INDENT = "  ";

/**
 * The board as a call with no events gives it: a line counting the items
 * not closed, then each at line density, under its owner's class, the
 * classes in the model's order, each item after its class's line,
 * indented; or that none is open.
 */
export const boardText = (view: ItemToolView, board: Board<ItemShape>): string => {
  const scene = sceneFor(view, board);
  const open = boardItems(board).filter((item) => categoryOf(view.model, item.state) !== CLOSED);
  const ownerOf = (item: ItemOf<ItemShape>): string => classOf(typeof item.owner === "string" ? item.owner : "");
  const groups = view.model.actors.flatMap((actorClass) => {
    const items = open.filter((item) => ownerOf(item) === actorClass);

    return items.length === 0
      ? []
      : [[classLabel(view, actorClass), ...items.map((item) => `${BOARD_INDENT}${itemText(item, "line", scene)}`)].join("\n")];
  });

  return groups.length === 0 ? NOTHING_OPEN : [`${open.length} ${OPEN}`, ...groups].join("\n");
};

/**
 * The board as a prompt's context holds it after a compaction: what a
 * call with no events gives, after the line saying why it's there; or
 * nothing, where no item is open. Where a turn runs, the latest turn
 * runs, as it does while a tool is called; between turns, where the
 * prompt it goes with is submitted, none runs, so every turn's end is in
 * the log and no call kept is stepped, as the next turn's first call
 * finds them.
 */
export const boardContext = (view: ItemToolView, isRunning: boolean, context: Context = {}): string => {
  const text = boardText(view, boardWith(view, isRunning ? runningOf(view.turns) : undefined, context));

  return text === NOTHING_OPEN ? "" : `${AFTER_COMPACTION}\n${text}`;
};

/** What a call answers: its result's text, and the call as the tool keeps it, where it stepped any event; or, denied, why. */
export type Answered = Readonly<{ text: string; call?: DeclaredCall; deny?: true }>;

/**
 * The item tool's answer to a call: denied, with why, for a subagent's,
 * or where no turn runs; else the call's input read into its
 * events, each by the tool's actor in the running turn, at the call's
 * time, citing its id; the board for a call with no events; and otherwise
 * each event judged on the board before the call, the result saying what
 * the call did, and the events it stepped kept as the call, for the next
 * call while the transcript doesn't hold this one's result.
 */
export const itemToolAnswer = (
  view: ItemToolView,
  input: unknown,
  call: ItemCall,
  actor: string = ITEM_ACTOR,
  context: Context = {},
): Answered => {
  const turn = runningOf(view.turns);

  if (!mayDeclare(call)) {
    return { text: SUBAGENT_TEXT, deny: true };
  }
  if (turn === undefined) {
    return { text: view.texts["no-turn"], deny: true };
  }
  const stamp: Stamp = { by: actor, in: turn, ...(call.at === undefined ? {} : { at: call.at }), evidence: call.id };
  const entries = declaredBy(input, stamp);
  const before = boardBefore(view, context);

  if (entries.length === 0) {
    return { text: boardText(view, before) };
  }
  const { board, verdicts } = judged(view.model, before, entries, context);
  const stepped = steppedOf(entries);

  return {
    text: callText(view, board, verdicts),
    ...(stepped.length === 0 ? {} : { call: { evidence: call.id, in: turn, events: stepped } }),
  };
};

/** A call answered on the calls kept before it, and the calls kept after it. */
export type Kept = Readonly<{ answer: Answered; calls: readonly DeclaredCall[] }>;

/**
 * The item tool's answer to a call as a step of the calls it keeps: the
 * running turn's calls kept, but one of this call's id, as a hook that
 * passes a call on twice would give; the call answered on them, so a call
 * answered while another is is stepped onto the other's events; and the
 * calls kept after it, those and this one, where it stepped any event.
 * A call of an ended turn is kept no more, so the calls kept are the
 * running turn's alone.
 */
export const answeredOn =
  (view: Omit<ItemToolView, "calls">, input: unknown, call: ItemCall) =>
  (calls: readonly DeclaredCall[]): Kept => {
    const running = runningOf(view.turns);
    const kept = calls.filter((each) => each.in === running && each.evidence !== call.id);
    const answer = itemToolAnswer({ ...view, calls: kept }, input, call);

    return { answer, calls: [...kept, ...(answer.call === undefined ? [] : [answer.call])] };
  };
