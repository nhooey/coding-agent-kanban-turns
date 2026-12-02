// Logs for the fold's tests: random entries over any item model, by the
// names the model gives, for the property tests; and a few builders for the
// unit tests' events in the spec's own names.

import fc from "fast-check";

import type { Entry } from "../../src/items/board.ts";
import { FIELD_TYPE, fieldOfType } from "../../src/protocol/primitives.ts";
import type { Event } from "../../src/protocol/item-model.ts";
import { RECORD, actsThrough, formParts, targetOf } from "../../src/protocol/targets.ts";
import type { EventOf, ItemShape, ItemWords, Json } from "../../types/index.d.ts";

/** The turns a random log's events are in, in log order. */
export const TURNS = ["a0000001", "a0000002", "a0000003", "a0000004"] as const;

/**
 * The ids a random event names: mostly the first few items, so an event
 * often names its own item or one that names it back, and a cycle is
 * tried; now and then a few past any log's items, so some name none.
 */
const IDS = fc.oneof({ weight: 4, arbitrary: fc.integer({ min: 1, max: 4 }) }, { weight: 1, arbitrary: fc.integer({ min: 5, max: 9 }) });

/** The value a sample target gives each part of its form: a number's a digit, any other a letter. */
const SAMPLE_PARTS: Readonly<Record<string, string>> = { owner: "o", repo: "r", number: "1", run: "1", id: "x" };

/** One target of each type the model gives, its parts filled in, those no relation names among them where `records` says so. */
export const sampleTargets = (model: ItemShape, records = false): readonly string[] =>
  Object.values(model.targets)
    .filter((type) => records || type.of !== RECORD)
    .map((type) => targetOf(type.form, Object.fromEntries(formParts(type.form).map((part) => [part, SAMPLE_PARTS[part] ?? "x"]))));

/** Every status the model's target types hold, once. */
const statusesOf = (model: ItemShape): readonly string[] => [
  ...new Set(Object.values(model.targets).flatMap((type) => Object.keys(type.statuses ?? {}))),
];

/** A link of any relation the model holds, to an item or to a target that's no item. */
const linkArb = (model: ItemShape): fc.Arbitrary<Json> =>
  fc.record({
    rel: fc.constantFrom(...Object.keys(model.relations)),
    to: fc.oneof(
      IDS.map((id) => `item:${id}`),
      fc.constantFrom(...sampleTargets(model)),
    ),
  });

/** A link to an entity, of a relation that takes one: what a preset that requires it is given. */
const entityLinkArb = (model: ItemShape): fc.Arbitrary<Json> =>
  fc.record({
    rel: fc.constantFrom(
      ...Object.entries(model.relations)
        .filter(([, relation]) => (relation.to as readonly string[]).includes("entity"))
        .map(([rel]) => rel),
    ),
    to: fc.constantFrom(...sampleTargets(model)),
  });

/** The links a watch rule acts through for an item of no preset, as an item owned outside the session needs: each relation and sample target of the model's. */
export const watchedLinksOf = (model: ItemShape): readonly Json[] =>
  sampleTargets(model).flatMap((to) =>
    Object.keys(model.relations)
      .filter((rel) => actsThrough(model, to, rel, undefined))
      .map((rel): Json => ({ rel, to })),
  );

/** The actors of a model: the person, and two of each other class, by id. */
export const actorsOf = (model: ItemShape): readonly string[] =>
  model.actors.flatMap((name) =>
    name === model.person ? [name] : [`${name}:main`, `${name}:other`],
  );

/** Whether an event rule creates its item. */
const createsItem = (model: ItemShape, verb: string): boolean =>
  (model.events[verb]?.effects ?? []).includes("create");

/** The options a random raise's response gives, A and B, and those it doesn't, C to E, each by the words a raise or an edit gives it. */
const OPTIONS: readonly Json[] = [
  { letter: "A", name: "First" },
  { letter: "B", name: "Second" },
  { letter: "C", name: "Third" },
  { letter: "D", name: "Fourth" },
  { letter: "E", name: "Fifth" },
];

/** An option under any of A to E, with any of their names and, now and then, a consequence, pros or cons, empty or not. */
const anyOptionArb: fc.Arbitrary<Json> = fc.record(
  {
    letter: fc.constantFrom("A", "B", "C", "D", "E"),
    name: fc.constantFrom("First", "Second", "Third"),
    consequence: fc.constantFrom("", "it lasts"),
    pros: fc.constantFrom([], ["fast"]),
    cons: fc.constantFrom([], ["costly"]),
  },
  { requiredKeys: ["letter", "name"] },
);

/**
 * Options an edit gives: mostly some of A to E with the words a raise
 * gives them, in any order, so an edit keeps, adds, drops and reorders
 * them; now and then up to four of any letter and words, so it rewords
 * one, by its name, consequence, pros or cons, gives one only what's
 * drawn of none, gives a letter twice or gives none.
 */
export const optionsArb: fc.Arbitrary<Json> = fc.oneof(
  { weight: 3, arbitrary: fc.shuffledSubarray([...OPTIONS], { minLength: 1 }) },
  { weight: 1, arbitrary: fc.array(anyOptionArb, { maxLength: 4 }) },
);

/** The default an edit gives: a letter of the options a raise or an edit gives, or one none of them has, F. */
export const letterArb: fc.Arbitrary<Json> = fc.constantFrom("A", "B", "C", "D", "E", "F");

/** A value of an argument of `type`, as an event gives it. */
const argOf = (model: ItemShape, type: string): fc.Arbitrary<Json> =>
  type === "outcome"
    ? fc.constantFrom(...Object.keys(model.outcomes))
    : type === "payload"
      ? fc.oneof(
          fc.constant<Json>({ letters: ["A"] }),
          fc.constant<Json>({ words: "as I said" }),
          fc.constant<Json>("broke on CI"),
          IDS,
        )
      : type === "actor"
        ? fc.constantFrom(...actorsOf(model), ...model.actors)
        : type === "items"
          ? fc.array(IDS, { maxLength: 2 })
          : type === "link"
            ? linkArb(model)
            : type === "words"
              ? fc.constant("a word on it")
              : type === "text"
                ? fc.constantFrom("A thing to settle", "A thing to settle, reworded")
                : type === "options"
                  ? optionsArb
                  : type === "letter"
                    ? letterArb
                    : type === "target"
                      ? fc.constantFrom(...sampleTargets(model, true))
                      : type === "status"
                        ? fc.constantFrom(...statusesOf(model), "unheard-of")
                        : fc.constant("record-1");

/** A response with two options, that picks one or any of them, with or without a default. */
const responseArb: fc.Arbitrary<Json> = fc.record(
  {
    picks: fc.constantFrom("one", "any"),
    options: fc.constant([
      { letter: "A", name: "First" },
      { letter: "B", name: "Second" },
    ]),
    default: fc.constant("A"),
  },
  { requiredKeys: ["picks", "options"] },
);

/**
 * The fields a creating event may give: mostly a kind or a preset and an
 * owner, as a raise needs, a preset's with a link to an entity most times,
 * as a preset that requires one takes; and now and then any of them, so
 * some raises lack one. A kind's raise owned outside the session with no
 * links, as the first of them gives, takes the model's first watched link,
 * as the model's invariant needs, with no draw of its own, so a seeded
 * sample stays as it was. The preset and links fields go by the names the
 * model gives their types.
 */
const fieldsArb = (model: ItemShape): fc.Arbitrary<Readonly<Record<string, Json>>> => {
  const presetField = fieldOfType(model, FIELD_TYPE.preset) ?? FIELD_TYPE.preset;
  const linksField = fieldOfType(model, FIELD_TYPE.links) ?? FIELD_TYPE.links;
  const owner = fc.constantFrom(...actorsOf(model));
  const kind = fc.constantFrom(...Object.keys(model.kinds));
  const preset = fc.constantFrom(...Object.keys(model.presets));
  const summary = fc.constant("A thing to settle");
  const links = fc.array(fc.oneof({ weight: 2, arbitrary: entityLinkArb(model) }, { weight: 1, arbitrary: linkArb(model) }), {
    minLength: 1,
    maxLength: 2,
  });
  const loose = fc.record(
    { kind, [presetField]: preset, owner, summary, response: responseArb, [linksField]: fc.array(linkArb(model), { maxLength: 2 }) },
    { requiredKeys: [] },
  );

  const watched = watchedLinksOf(model).slice(0, 1);

  return fc
    .oneof(
      {
        weight: 3,
        arbitrary: fc
          .record({ kind, owner, summary })
          .map((fields) => (fields.owner.split(":")[0] === model.observer ? { ...fields, [linksField]: watched } : fields)),
      },
      {
        weight: 3,
        arbitrary: fc.record(
          { [presetField]: preset, owner, summary, response: responseArb, [linksField]: links },
          { requiredKeys: [presetField, "owner", "summary"] },
        ),
      },
      { weight: 1, arbitrary: fc.record({ kind, owner, summary, [linksField]: fc.array(linkArb(model), { maxLength: 2 }) }) },
      { weight: 1, arbitrary: loose },
    )
    .map((fields) => fields as Readonly<Record<string, Json>>);
};

/** The arguments an event of `verb` may give, each sometimes. */
const argsArb = (model: ItemShape, verb: string): fc.Arbitrary<Readonly<Record<string, Json>>> => {
  const types = Object.entries(model.events[verb]?.args ?? {});
  const given = fc
    .record(Object.fromEntries(types.map(([name, type]) => [name, argOf(model, type)])), {
      requiredKeys: [],
    })
    .map((args) => args as Readonly<Record<string, Json>>);

  return createsItem(model, verb)
    ? fc.oneof(
        { weight: 3, arbitrary: fieldsArb(model) },
        {
          weight: 1,
          arbitrary: fc.tuple(given, fieldsArb(model)).map(([args, fields]) => ({ ...fields, ...args })),
        },
      )
    : given;
};

/** Who fires a random event: an actor by id most often, and now and then a bare class, which names no one actor. */
const byArb = (model: ItemShape): fc.Arbitrary<string> =>
  fc.oneof({ weight: 4, arbitrary: fc.constantFrom(...actorsOf(model)) }, { weight: 1, arbitrary: fc.constantFrom(...model.actors) });

/**
 * Random words about one of the first few items, undecided until the
 * fold: mostly the person's, and now and then another actor's, which the
 * fold refuses.
 */
export const wordsArb = (model: ItemShape): fc.Arbitrary<ItemWords> =>
  fc.record(
    {
      item: IDS,
      by: fc.oneof({ weight: 4, arbitrary: fc.constant(model.person) }, { weight: 1, arbitrary: byArb(model) }),
      in: fc.constantFrom(...TURNS),
      words: fc.constant("as I said"),
      evidence: fc.constant("prompt-1"),
    },
    { requiredKeys: ["item", "by", "in", "words"] },
  );

/**
 * A random event of the model: a creating one more often than any other
 * verb, and most often with its fields alone, since an argument that names
 * items names some no raise has taken yet.
 */
export const eventArb = (model: ItemShape): fc.Arbitrary<EventOf<ItemShape>> =>
  fc
    .constantFrom(
      ...Object.keys(model.events).flatMap((verb) =>
        createsItem(model, verb) ? [verb, verb, verb, verb] : [verb],
      ),
    )
    .chain((verb) =>
      fc.record(
        {
          verb: fc.constant(verb),
          item: fc.integer({ min: 1, max: 4 }),
          by: byArb(model),
          in: fc.constantFrom(...TURNS),
          args: argsArb(model, verb),
          evidence: fc.constant("call-1"),
        },
        { requiredKeys: ["verb", "by", "in", "args"] },
      ),
    );

/** The names an object's prototype holds, which input may name where the model names none. */
export const PROTOTYPE_NAMES = ["constructor", "__proto__", "toString", "hasOwnProperty", "valueOf"] as const;

/** A name: one of `names`, one the prototype holds, or any string. */
const nameArb = (names: readonly string[]): fc.Arbitrary<string> =>
  fc.oneof(
    { weight: 3, arbitrary: fc.constantFrom(...names) },
    { weight: 2, arbitrary: fc.constantFrom(...PROTOTYPE_NAMES) },
    { weight: 1, arbitrary: fc.string({ maxLength: 6 }) },
  );

/** An object of the entries given, each key its own property, `__proto__` too, as JSON.parse makes it. */
const ownObject = <V>(entries: readonly (readonly [string, V])[]): Readonly<Record<string, V>> => Object.fromEntries(entries);

/** A random value an argument or a field may hold, of any shape: JSON, a link of a relation the model names or not, or a list of them. */
const wildValueArb = (model: ItemShape): fc.Arbitrary<Json> => {
  const link = fc
    .tuple(
      nameArb(Object.keys(model.relations)),
      fc.oneof(fc.constantFrom("item:1", "item:2", "item:01", "shell:b1", "ci:o/r/7", "pr:o/r/1"), fc.string({ maxLength: 8 })),
      fc.option(fc.boolean(), { nil: undefined }),
    )
    .map(([rel, to, remove]): Json => ({ rel, to, ...(remove === undefined ? {} : { remove }) }));
  const named = fc.constantFrom(
    ...Object.keys(model.kinds),
    ...Object.keys(model.presets),
    ...Object.keys(model.outcomes),
    ...model.actors,
    `${model.observer}:ci`,
    AGENT,
  );

  return fc.oneof(fc.jsonValue({ maxDepth: 2 }) as fc.Arbitrary<Json>, link, fc.array(link, { maxLength: 3 }), named);
};

/**
 * A random event of any shape the fold may be handed, as the CLI's stdin or
 * the item tool's input gives it: a verb, arguments and fields the model
 * names or not, the prototype's names among them, of any value.
 */
export const wildEventArb = (model: ItemShape): fc.Arbitrary<EventOf<ItemShape>> => {
  const keys = [
    ...new Set([
      ...Object.values(model.events).flatMap((rule) => Object.keys(rule.args ?? {})),
      ...Object.keys(model.fields),
    ]),
  ];

  return fc
    .record(
      {
        verb: nameArb(Object.keys(model.events)),
        item: fc.integer({ min: 0, max: 4 }),
        by: fc.oneof(byArb(model), fc.string({ maxLength: 6 })),
        in: fc.constantFrom(...TURNS),
        args: fc.array(fc.tuple(nameArb(keys), wildValueArb(model)), { maxLength: 5 }).map(ownObject),
      },
      { requiredKeys: ["verb", "by", "in"] },
    )
    .map((event) => event as EventOf<ItemShape>);
};

/** A random pending entry: mostly an event, now and then words about an item. */
export const pendingArb = (model: ItemShape): fc.Arbitrary<EventOf<ItemShape> | ItemWords> =>
  fc.oneof({ weight: 4, arbitrary: eventArb(model) }, { weight: 1, arbitrary: wordsArb(model) });

/** A random entry: mostly events, now and then the person's words about an item, or a turn's end. */
export const entryArb = (model: ItemShape): fc.Arbitrary<Entry<ItemShape>> =>
  fc.oneof(
    { weight: 9, arbitrary: eventArb(model) },
    { weight: 1, arbitrary: wordsArb(model) },
    {
      weight: 1,
      arbitrary: fc.record({ ended: fc.constantFrom(...TURNS), answered: fc.boolean() }),
    },
  );

/** A random log of the model, long enough for events on the items it raises to land. */
export const logArb = (model: ItemShape): fc.Arbitrary<readonly Entry<ItemShape>[]> =>
  fc.array(entryArb(model), { maxLength: 40, size: "medium" });

// Builders for the unit tests, in the spec's own names.

/** The agent that raises most items in the unit tests. */
export const AGENT = "agent:main";

/** An event in the spec's names, in the turn `a0000001` unless `in` says otherwise. */
export const event = (
  verb: string,
  by: string,
  fields: Readonly<{
    item?: number;
    in?: string;
    at?: string;
    args?: Readonly<Record<string, Json>>;
    evidence?: string;
  }> = {},
): Event => ({ verb, by, in: TURNS[0], ...fields }) as Event;

/** The agent's task, owned by `owner`. */
export const task = (owner: string = AGENT, more: Readonly<Record<string, Json>> = {}): Event =>
  event("raise", AGENT, { args: { kind: "task", owner, summary: "Run the migration", ...more } });

/** The agent's decision for the person, with options A and B, and a default where `byDefault` says. */
export const decision = (
  more: Readonly<Record<string, Json>> = {},
  byDefault = false,
): Event =>
  event("raise", AGENT, {
    args: {
      preset: "decision",
      summary: "Which loader to keep",
      response: {
        picks: "one",
        options: [
          { letter: "A", name: "Keep the fast loader" },
          { letter: "B", name: "Keep the safe loader" },
        ],
        ...(byDefault ? { default: "A" } : {}),
      },
      ...more,
    },
  });
