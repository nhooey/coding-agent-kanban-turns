// The item model's primitives, which every reader of the spec's `item`
// section shares: the roles, the conditions an event's guards test, and
// what its effects say. All the code knows of what the section names: each
// name the section gives is compared only with another the section gives,
// never with one written here. The build step checks the section with
// these, and the fold guards each event with them.

import type {
  Condition,
  Effect,
  EventOf,
  EventRule,
  ItemKind,
  ItemOf,
  ItemShape,
  ItemWords,
  Json,
  Response,
  RoleEntry,
} from "../../types/index.d.ts";
import { isObject } from "../json/fields.ts";
import type { Spec } from "./spec.ts";

/** The spec's own item model, whose names its items and events are typed by. */
export type SpecItem = Spec["item"];

/** An item of the spec's own model. */
export type Item = ItemOf<SpecItem>;

/** An event of the spec's own model. */
export type Event = EventOf<SpecItem>;

/**
 * The roles: `any` actor, the item's `owner` or `raiser`, the `user`, who
 * is the person, and an `observer`, an actor whose watch on a link target
 * reports.
 */
export const ROLE = {
  any: "any",
  owner: "owner",
  raiser: "raiser",
  user: "user",
  observer: "observer",
} as const;

/** What parts an actor's class from the id it names: `agent:main`. */
export const ACTOR_SEPARATOR = ":";

/** An actor's class: the part before its colon, or the whole of a bare class. */
export const classOf = (actor: string): string => actor.split(ACTOR_SEPARATOR)[0] ?? actor;

/** The fields the primitives read an item by name, as the build step holds every model to. */
export const FIELD = {
  kind: "kind",
  owner: "owner",
  links: "links",
} as const;

/** The categories a state is in: an open one carries no resolution, and a closed one does. */
export const OPEN = "open";
export const CLOSED = "closed";

/** The scope of an event about the session, rather than one item. */
const SESSION = "session";

/** The effects that create the item, keep it through a reassess, keep its words, watch a link target, link it, and give its response's options. */
export const CREATE = "create";
export const KEEP = "keep";
export const NOTE = "note";
export const WATCH = "watch";
export const LINK = "link";
export const OPTIONS = "options";

/** The argument type of what an event cites, apart from the record it's read from. */
export const EVIDENCE_ARG = "evidence";

/** The target type an item is, as a relation's `to` names it and an item's link target opens with. */
export const ITEM_TARGET = "item";

/** How many of a response's options an answer picks: one of them, or any number. */
export const PICKS = { one: "one", any: "any" } as const;

const isText = (value: unknown): value is string => typeof value === "string" && value !== "";

const isTexts = (value: unknown): value is readonly string[] =>
  Array.isArray(value) && value.every((each) => typeof each === "string");

/** Whether an object holds no key outside `keys`. */
const onlyKeys = (value: Readonly<Record<string, unknown>>, keys: readonly string[]): boolean =>
  Object.keys(value).every((key) => keys.includes(key));

/** The fields a response's option may give. */
const OPTION_KEYS = ["letter", "name", "consequence", "pros", "cons"] as const;

/** Whether a value is one option of a response: a letter and a name, and what the option says of itself. */
const isOption = (value: unknown): boolean =>
  isObject(value) &&
  onlyKeys(value, OPTION_KEYS) &&
  isText(value["letter"]) &&
  isText(value["name"]) &&
  (value["consequence"] === undefined || typeof value["consequence"] === "string") &&
  (value["pros"] === undefined || isTexts(value["pros"])) &&
  (value["cons"] === undefined || isTexts(value["cons"]));

/** Whether a value is a response's options: one or more, each an option, each letter once. */
export const isOptions = (value: unknown): value is Response["options"] =>
  Array.isArray(value) &&
  value.length > 0 &&
  value.every(isOption) &&
  new Set(value.map((option: Readonly<Record<string, unknown>>) => option["letter"])).size === value.length;

/**
 * Whether a value is a response, as a preset's default or a raise gives
 * one: how many options an answer picks, `one` or `any`; its options, each
 * letter once; and the default the raiser may assume, one of its letters,
 * where it gives one. It retires no letter, which only the fold does. The
 * build step and the fold both read it.
 */
export const isResponse = (value: unknown): value is Response =>
  isObject(value) &&
  onlyKeys(value, ["picks", "options", "default"]) &&
  (Object.values(PICKS) as readonly unknown[]).includes(value["picks"]) &&
  isOptions(value["options"]) &&
  (value["default"] === undefined || value["options"].some((option) => option.letter === value["default"]));

/** The tests a condition names a kind, an outcome or an actor by. */
export const CONDITION_TESTS = ["kind", "outcome", "actor"] as const;

/**
 * What a condition is tested against, each where known: the item's kind,
 * the event's outcome, the actor's class, whether the event gives its
 * argument of evidence, and whether the item's response has a default.
 */
export type Facts = Readonly<{
  kind?: string;
  outcome?: string;
  actor?: string;
  evidence?: boolean;
  hasDefault?: boolean;
}>;

/** A role entry's role. */
export const roleOf = (entry: RoleEntry): string => (typeof entry === "string" ? entry : entry.role);

/** A role entry's condition, if it has one. */
export const whenOf = (entry: RoleEntry): Condition | undefined =>
  typeof entry === "string" ? undefined : entry.when;

/**
 * Whether a condition may hold for the facts: each fact it tests is among
 * its values, and evidence or a default it asks for is given. A fact not
 * given may be there, so with every fact given it's whether it holds.
 */
export const mayHold = (condition: Condition | undefined, facts: Facts): boolean =>
  CONDITION_TESTS.every((test) => {
    const values = condition?.[test];
    const fact = facts[test];

    return values === undefined || fact === undefined || values.includes(fact);
  }) &&
  (condition?.evidence !== true || facts.evidence !== false) &&
  (condition?.["has-default"] !== true || facts.hasDefault !== false);

/** An event's effects that act on something, in order. */
export const effectObjects = (event: EventRule): readonly Exclude<Effect, string>[] =>
  (event.effects ?? []).flatMap((effect) => (typeof effect === "string" ? [] : [effect]));

/** What an event's effects give `key`, in order. */
export const effectValues = (event: EventRule, key: Exclude<keyof Exclude<Effect, string>, "optional">): readonly string[] =>
  effectObjects(event).flatMap((effect) => {
    const value = effect[key];

    return value === undefined ? [] : [value];
  });

/** The fields an event's `set`s set, in order: those it must give the argument of, or, with `optional`, those it may leave out. */
export const setFields = (event: EventRule, optional: boolean): readonly string[] =>
  effectObjects(event).flatMap((effect) =>
    effect.set === undefined || (effect.optional === true) !== optional ? [] : [effect.set],
  );

/** Whether an effect changes the item only where the event gives the argument it acts through: an optional `set`, or `options`. */
const changesWhereGiven = (effect: Effect): boolean =>
  effect === OPTIONS || (typeof effect !== "string" && effect.set !== undefined && effect.optional === true);

/**
 * Whether an event must change its item: it moves the item to no state,
 * and each of its effects changes the item only where its argument is
 * given, as `changesWhereGiven` says, or keeps it through a reassess, one
 * of them at least the first. Such an event that gives no argument, or
 * gives each the value its item holds, would change nothing, and is
 * refused. An effect that acts whatever is given, a note, a link or a
 * `set` the event must give, is a change of its own, so an event with
 * one is held to no such rule.
 */
export const mustChange = (event: EventRule): boolean => {
  const effects = event.effects ?? [];

  return (
    event.to === undefined &&
    effects.some(changesWhereGiven) &&
    effects.every((effect) => changesWhereGiven(effect) || effect === KEEP)
  );
};

/** Whether an event has the effect `primitive`, one that acts on nothing named. */
export const hasEffect = (event: EventRule, primitive: string): boolean =>
  (event.effects ?? []).includes(primitive);

/** Whether an event creates the item. */
export const creates = (event: EventRule): boolean => hasEffect(event, CREATE);

/** The argument whose outcome an event closes the item with, if it closes with one. */
export const closingArg = (event: EventRule): string | undefined => effectValues(event, "close-with")[0];

/** Whether an event closes the item, with an outcome or an argument's. */
export const closesItem = (event: EventRule): boolean =>
  effectValues(event, "close").length > 0 || closingArg(event) !== undefined;

/** Whether an event moves the item to a state, as its `to` says: an answer, a control's outcome, a hand-over; not a note. */
export const movesState = (event: EventRule): boolean => event.to !== undefined;

/** Whether an event is about the session, rather than one item. */
export const isSession = (event: EventRule): boolean => event.scope === SESSION;

/**
 * Whether an event may fire on an item of a kind: it's about one item; it
 * fires from a state the kind holds, or creates the item; the state it
 * moves to, if any, is the kind's; and its condition and some role's allow
 * the kind.
 */
export const appliesTo = (event: EventRule, name: string, kind: ItemKind): boolean => {
  const from = event.from ?? [];

  return (
    !isSession(event) &&
    (from.length === 0 || from.some((state) => kind.states.includes(state))) &&
    (event.to === undefined || kind.states.includes(event.to)) &&
    mayHold(event.when, { kind: name }) &&
    event.by.some((entry) => mayHold(whenOf(entry), { kind: name }))
  );
};

/** Whether an event's condition holds for the facts, and so does that of a role among `roles`. */
export const allowedBy = (event: EventRule, roles: readonly string[], facts: Facts): boolean =>
  mayHold(event.when, facts) &&
  event.by.some((entry) => roles.includes(roleOf(entry)) && mayHold(whenOf(entry), facts));

/**
 * The roles an actor of `actorClass` may hold where an event fires: on the
 * session, any actor's, and the user's where the class is the person's;
 * on an item, those, an owner's and a raiser's, and an observer's where
 * the class is the observer's.
 */
const rolesFor = (model: ItemShape, event: EventRule, actorClass: string): readonly string[] => [
  ROLE.any,
  ...(actorClass === model.person ? [ROLE.user] : []),
  ...(isSession(event) ? [] : [ROLE.owner, ROLE.raiser, ...(actorClass === model.observer ? [ROLE.observer] : [])]),
];

/** The verbs an actor may fire, in the model's order: each whose condition, and some role entry's, let a role it may hold fire it as its class. */
export const verbsFor = (model: ItemShape, actor: string): readonly string[] =>
  Object.entries(model.events)
    .filter(([, event]) => allowedBy(event, rolesFor(model, event, classOf(actor)), { actor: classOf(actor) }))
    .map(([verb]) => verb);

/** Whether some role among `roles` may fire the event, whatever its condition. */
export const someRole = (event: EventRule, roles: readonly string[]): boolean =>
  event.by.some((entry) => roles.includes(roleOf(entry)));

/** Whether an actor holding `roles` on a link's target item may add a link of the relation `rel`: any actor where the relation names no roles. */
export const mayLink = (model: ItemShape, rel: string, roles: readonly string[]): boolean => {
  const by = model.relations[rel]?.by;

  return by === undefined || by.some((role) => roles.includes(role));
};

/** Whether the card draws a control on an item of a kind: every kind, or those its `when` names. */
export const drawnOn = (control: ItemShape["controls"][string], kind: string): boolean =>
  control.when === undefined || control.when.kind.includes(kind);

/** What a kind's `words` say the person's bare words about its item are: an answer to it, or a note on it. */
const WORDS = { answer: "answer", note: "note" } as const;

/** What a kind's bare words are when they answer its items, rather than note on them. */
export const ANSWER_WORDS = WORDS.answer;

/** The payload of an outcome that answers a question with letters, words or both. */
export const ANSWER_PAYLOAD = "answer";

/** The form of a control the person fires by their bare words after an item's id. */
export const WORDS_FORM = "words";

/** The argument types the person's words go into: an answer's payload, or words. */
const PAYLOAD_ARG = "payload";
const WORDS_ARG = "words";

/** An event rule's argument of a type, by its name. */
export const argOfType = (rule: EventRule, type: string): string | undefined =>
  Object.entries(rule.args ?? {}).find(([, each]) => each === type)?.[0];

/** An event the person's words are, by its verb and its arguments. */
type Decided = Readonly<{ verb: string; args: Readonly<Record<string, Json>> }>;

/** Whether an event's condition, and some role entry's, allow the person to fire it with the facts, whatever role the person holds. */
const forPerson = (model: ItemShape, rule: EventRule, facts: Facts): boolean => {
  const theirs = { ...facts, actor: model.person };

  return mayHold(rule.when, theirs) && rule.by.some((entry) => mayHold(whenOf(entry), theirs));
};

/** How an answer's payload reads the person's words: which letters they pick, or the words themselves. */
export type AnswerReading = (words: string) => Readonly<{ letters: readonly string[] } | { words: string }>;

/** The reading that leaves the person's words as words: the one the model alone gives, knowing no letters. */
export const ANSWER_IN_WORDS: AnswerReading = (words) => ({ words });

/**
 * Each event that answers an item of a kind with the person's words, with
 * its arguments: one on the item that closes it with an outcome argument
 * and takes a payload, by each of the kind's outcomes whose payload is an
 * answer that the event's condition and some role's allow the person; its
 * payload the words as `reading` reads them.
 */
const answersWith = (model: ItemShape, kind: string, shape: ItemKind, words: string, reading: AnswerReading): readonly Decided[] => {
  const outcomes = shape.outcomes.filter((outcome) => model.outcomes[outcome]?.payload === ANSWER_PAYLOAD);

  return Object.entries(model.events).flatMap(([verb, rule]) => {
    const closing = closingArg(rule);
    const payload = argOfType(rule, PAYLOAD_ARG);

    return closing === undefined || payload === undefined || creates(rule) || !appliesTo(rule, kind, shape)
      ? []
      : outcomes
          .filter((outcome) => forPerson(model, rule, { kind, outcome }))
          .map((outcome) => ({ verb, args: { [closing]: outcome, [payload]: reading(words) } }));
  });
};

/**
 * Each event a control of words fires on an item of a kind that the
 * person may fire, with its arguments: the control's own, and the words in
 * its event's argument of words.
 */
const notesWith = (model: ItemShape, kind: string, shape: ItemKind, words: string): readonly Decided[] =>
  Object.values(model.controls).flatMap((control) => {
    const rule = control.form === WORDS_FORM ? model.events[control.event] : undefined;
    const arg = rule === undefined ? undefined : argOfType(rule, WORDS_ARG);

    return rule === undefined || arg === undefined || !appliesTo(rule, kind, shape) || !forPerson(model, rule, { kind })
      ? []
      : [{ verb: control.event, args: { ...control.args, [arg]: words } }];
  });

/**
 * The event the person's words about an item of a kind are, as the
 * kind's `words` say, each judged for the person, whatever the entry's
 * actor: where they're an answer, the one event and outcome that answer
 * the kind, its payload the words as `reading` reads them: the fold's
 * reads the letters of words that are exactly a pick, in either case, on
 * an item with options, and the build step's, ANSWER_IN_WORDS, leaves
 * them words; where they're a note, the one event a control of the form
 * `words` fires on the kind, the words in its argument of words as they
 * are, a bare letter too. Which event is decided by the model and the
 * kind alone, whatever the reading. Undefined for a kind the model
 * doesn't hold, or one whose words decide no one event, which the build
 * step refuses.
 */
export const eventOfWords = (model: ItemShape, kind: string, entry: ItemWords, reading: AnswerReading): EventOf | undefined => {
  const shape = model.kinds[kind];
  const decided =
    shape === undefined
      ? []
      : shape.words === WORDS.answer
        ? answersWith(model, kind, shape, entry.words, reading)
        : shape.words === WORDS.note
          ? notesWith(model, kind, shape, entry.words)
          : [];
  const [only] = decided;

  return decided.length !== 1 || only === undefined
    ? undefined
    : {
        verb: only.verb,
        item: entry.item,
        by: entry.by,
        in: entry.in,
        ...(entry.at === undefined ? {} : { at: entry.at }),
        args: only.args,
        ...(entry.evidence === undefined ? {} : { evidence: entry.evidence }),
      };
};

/**
 * One firing of an event, as its guards test it: the item's state and
 * kind, the roles the actor holds on it, the actor's class, the outcome it
 * closes the item with where it closes with an argument's, the names of
 * the arguments it gives, and, where known, whether the item's response
 * has a default.
 */
export type Firing = Readonly<{
  state: string;
  kind: string;
  roles: readonly string[];
  actor: string;
  outcome?: string;
  args: readonly string[];
  hasDefault?: boolean;
}>;

/** Whether a firing gives the event's argument of evidence. */
export const givesEvidence = (event: EventRule, args: readonly string[]): boolean =>
  args.some((arg) => event.args?.[arg] === EVIDENCE_ARG);

/** The facts a firing gives its event's conditions. */
const factsOf = (event: EventRule, firing: Firing): Facts => ({
  kind: firing.kind,
  outcome: firing.outcome,
  actor: firing.actor,
  evidence: givesEvidence(event, firing.args),
  hasDefault: firing.hasDefault,
});

/**
 * The model's rule for a verb, by its own keys alone: none for a name the
 * model doesn't give, such as `constructor`, which an object's prototype
 * holds and an event's input may name.
 */
export const ruleOf = (item: ItemShape, verb: string): EventRule | undefined =>
  Object.hasOwn(item.events, verb) ? item.events[verb] : undefined;

/**
 * Whether an event's guards let a firing through: the event fires from
 * the item's state on its kind, and its condition, and that of a role the
 * actor holds, hold, `evidence` holding where the firing gives the
 * event's argument of evidence.
 */
export const mayFire = (item: ItemShape, verb: string, firing: Firing): boolean => {
  const event = ruleOf(item, verb);
  const kind = item.kinds[firing.kind];

  return (
    event !== undefined &&
    kind !== undefined &&
    appliesTo(event, firing.kind, kind) &&
    (event.from ?? []).includes(firing.state) &&
    allowedBy(event, firing.roles, factsOf(event, firing))
  );
};

/** The argument types an event takes its outcome, an answer's payload and the person's words by. */
export const ARG_TYPE = { outcome: "outcome", payload: PAYLOAD_ARG, words: WORDS_ARG } as const;

/** Whether the person may raise an item: an event that creates one lets the `user` or `any` role fire it as the person. */
const personRaises = (item: ItemShape): boolean =>
  Object.values(item.events).some(
    (event) =>
      creates(event) &&
      event.by.some(
        (entry) =>
          (roleOf(entry) === ROLE.user || roleOf(entry) === ROLE.any) &&
          mayHold(whenOf(entry), { actor: item.person }),
      ),
  );

/**
 * The roles the person may hold: always the user, any actor and an item's
 * owner; its raiser where the person may raise an item; and never an
 * observer, whose watch only the harness, a poll or a peer reports through.
 */
export const personRoles = (item: ItemShape): readonly string[] => [
  ROLE.user,
  ROLE.any,
  ROLE.owner,
  ...(personRaises(item) ? [ROLE.raiser] : []),
];

/** Whether the person may fire an event on the facts: its condition allows the person, and a role the person holds allows it too. */
export const personMay = (item: ItemShape, event: EventRule, facts: Facts): boolean =>
  allowedBy(event, personRoles(item), { ...facts, actor: item.person });

/**
 * The person's answer to a question: the event about one item that closes
 * it with its outcome argument's outcome, and the outcome of an answer's
 * payload the person may close it with, with the arguments it takes the
 * outcome and the answer by; undefined where the model has none.
 */
export type AnswerRule = Readonly<{ verb: string; outcome: string; outcomeArg: string; payloadArg: string }>;

/** The model's answer rule, the first event and outcome that make one. */
export const answerRuleOf = (item: ItemShape): AnswerRule | undefined =>
  Object.entries(item.events)
    .flatMap(([verb, event]): readonly AnswerRule[] => {
      const outcomeArg = closingArg(event);
      const payloadArg = argOfType(event, ARG_TYPE.payload);

      return isSession(event) || creates(event) || outcomeArg === undefined || payloadArg === undefined
        ? []
        : Object.entries(item.outcomes)
            .filter(([outcome, { payload }]) => payload === ANSWER_PAYLOAD && personMay(item, event, { outcome }))
            .map(([outcome]) => ({ verb, outcome, outcomeArg, payloadArg }));
    })
    .at(0);

/**
 * Why an event's guards refuse a firing, none where they let it through:
 * `state`, it doesn't fire from the item's state, or moves it to a state
 * its kind doesn't hold; `role`, the actor holds no role it lets fire it;
 * `condition`, its condition, or that of each role the actor holds, fails.
 */
export const guardRefusal = (
  item: ItemShape,
  verb: string,
  firing: Firing,
): "state" | "role" | "condition" | undefined => {
  const event = ruleOf(item, verb);
  const kind = item.kinds[firing.kind];

  return event === undefined ||
    kind === undefined ||
    !(event.from ?? []).includes(firing.state) ||
    (event.to !== undefined && !kind.states.includes(event.to))
    ? "state"
    : !someRole(event, firing.roles)
      ? "role"
      : !mayFire(item, verb, firing)
        ? "condition"
        : undefined;
};
