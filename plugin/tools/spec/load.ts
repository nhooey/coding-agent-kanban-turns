// The build step that compiles the protocol's spec, spec/kanban.yaml, into
// the module the core reads, src/protocol/spec.ts, and a JSON copy,
// spec/kanban.json; and its prose fragments, spec/fragments/*.md, into
// src/protocol/fragments.ts, once each placeholder in them has a value in
// the spec. Pure: tools/spec/compile.ts reads the files, hands their text
// here, and writes or checks what comes back.
//
// The spec and its schema are read as strictly as a settings file, by
// tools/spec/strict.ts: YAML 1.2's core schema, so `no`, `Y` and `N`
// are strings, and a key written twice refuses the file. The spec is then
// checked against the schema, which types every value, so a plain scalar
// the core schema reads as a number or a boolean where a string belongs is
// refused; then for the consistency no schema can state.

import { messageOf, repeated, strictlyRead } from "./strict.ts";
import type { Problem } from "./strict.ts";
import {
  OWN_PLACEHOLDERS,
  fragmentProblems,
  placeholderValues,
} from "../../src/protocol/prose.ts";
import type { OwnValues, ProseSpec } from "../../src/protocol/prose.ts";
import { isObject } from "../../src/json/fields.ts";
import { inWords } from "../../src/text/words.ts";
import { letterRangeInWords, strayLetterIn } from "../../src/protocol/kinds.ts";
import type { Letters } from "../../src/protocol/kinds.ts";
import {
  ANSWER_IN_WORDS,
  ANSWER_PAYLOAD,
  ANSWER_WORDS,
  CLOSED,
  CONDITION_TESTS,
  EVIDENCE_ARG,
  ITEM_TARGET,
  OPTIONS,
  appliesTo,
  classOf,
  closesItem,
  closingArg,
  creates,
  drawnOn,
  effectObjects,
  effectValues,
  eventOfWords,
  hasEffect,
  isResponse,
  isSession,
  mayHold,
  mustChange,
  personMay,
  ROLE,
  roleOf,
  setFields,
  verbsFor,
  whenOf,
} from "../../src/protocol/item-model.ts";
import { CODED_TOOLS } from "../../src/protocol/tool-names.ts";
import {
  PARTS,
  formParts,
  formTokens,
  isReport,
  resolveRuleOf,
  typesOf,
  unblockedThrough,
  watchRuleOf,
} from "../../src/protocol/targets.ts";
import type {
  EventRule,
  ItemKind,
  ItemShape,
  Json,
  LinkedFrom,
  Predicate,
  RoleEntry,
  TargetStatus,
  TargetType,
} from "../../types/index.d.ts";

/** The payload an outcome carries when it carries none, which a report can close an item with. */
const NO_PAYLOAD = "none";

/** The spec, its schema, the prose fragments and what they compile to, from the plugin's folder. */
export const SPEC_FILE = "spec/kanban.yaml";
export const SCHEMA_FILE = "spec/kanban.schema.yaml";
export const MODULE_FILE = "src/protocol/spec.ts";
export const JSON_FILE = "spec/kanban.json";
export const FRAGMENTS_DIR = "spec/fragments";
export const FRAGMENTS_MODULE_FILE = "src/protocol/fragments.ts";

/** How many lists the protocol has. */
const LIST_COUNT = 9;

/** The parts of the spec its consistency rests on, as its schema shapes them. */
export type SpecShape = Readonly<{
  lists: Readonly<
    Record<
      string,
      Readonly<{
        header: string;
        glyph: string;
        "rolls-up": boolean;
        "settled-by": string;
        "settling-words": Readonly<Record<string, string>>;
        feedback: string;
      }>
    >
  >;
  item: ItemShape;
  "item-tool": Readonly<{ name: string; actor: string }>;
  options: Readonly<{
    kinds: Readonly<Record<string, Readonly<{ glyph: string }>>>;
  }>;
  commands: Readonly<{
    names: Readonly<Record<string, Readonly<{ synonyms: readonly string[] }>>>;
  }>;
  reference: Readonly<{
    "turn-id": Readonly<{ length: number; shortest: number }>;
    ordinal: Readonly<{ digits: string }>;
    letters: Readonly<{
      first: string;
      last: string;
      after: string;
      braces: Readonly<{ open: string; close: string }>;
      separator: string;
    }>;
    note: string;
    context: Readonly<{ open: string; close: string }>;
    question: string;
    separators: readonly string[];
    fences: Readonly<{ opens: readonly string[]; "inline-code": string }>;
  }>;
  subject: Readonly<{
    alphabet: string;
    "stop-words": readonly string[];
    entry: Readonly<{
      label: string;
      digits: Readonly<{ fewest: number; most: number }>;
    }>;
    branch: Readonly<{ label: string }>;
  }>;
}>;

/** The way that settles nothing, the one way a list that doesn't roll up is settled by. */
const SETTLED_BY_NOTHING = "none";

/** The way an answer settles, and the one list whose items the core reads answers to: Decide's. */
const SETTLED_BY_ANSWER = "answer";
const ANSWERED_LIST = "decide";

/** The way a settling word settles, and the one list whose items the core reads settling words to: Todo's. */
const SETTLED_BY_WORD = "settling-word";
const WORDED_LIST = "todo";

/**
 * Each list settled by a way it can't be: one that doesn't roll up, so none
 * of its items stays open to settle, by a way that settles something; a
 * list other than Decide by an answer; and a list other than Todo, or one
 * with no settling words, by a settling word.
 */
const settledByProblems = (spec: SpecShape): readonly string[] =>
  Object.entries(spec.lists).flatMap(([key, list]) => [
    ...(!list["rolls-up"] && list["settled-by"] !== SETTLED_BY_NOTHING
      ? [
          `${key} doesn't roll up, so none of its items stays open to settle, yet it's settled by ${list["settled-by"]}`,
        ]
      : []),
    ...(key !== ANSWERED_LIST && list["settled-by"] === SETTLED_BY_ANSWER
      ? [
          `${key} is settled by ${SETTLED_BY_ANSWER}, which reads only the ${ANSWERED_LIST} list's items`,
        ]
      : []),
    ...(key !== WORDED_LIST && list["settled-by"] === SETTLED_BY_WORD
      ? [
          `${key} is settled by ${SETTLED_BY_WORD}, which reads only the ${WORDED_LIST} list's items`,
        ]
      : []),
    ...(list["settled-by"] === SETTLED_BY_WORD &&
    Object.keys(list["settling-words"]).length === 0
      ? [`${key} is settled by ${SETTLED_BY_WORD}, yet it has no settling-words`]
      : []),
  ]);

/** The feedback of a list whose items an option answers: the one a list settled by an answer takes. */
const FEEDBACK_OPTIONS = "options";

/** The feedback of a list whose items a settling word answers: the one a list with settling words takes. */
const FEEDBACK_WORDS = "settling-words";

/**
 * Each list whose feedback its other keys belie: `options` on a list not
 * settled by an answer, or another feedback on one that is; and
 * `settling-words` on a list with none, or another feedback on one with
 * some.
 */
const feedbackProblems = (spec: SpecShape): readonly string[] =>
  Object.entries(spec.lists).flatMap(([key, list]) => [
    ...((list.feedback === FEEDBACK_OPTIONS) !== (list["settled-by"] === SETTLED_BY_ANSWER)
      ? [
          `${key}'s feedback is ${list.feedback} and it's settled by ${list["settled-by"]}: a list is answered by ${FEEDBACK_OPTIONS} exactly when it's settled by ${SETTLED_BY_ANSWER}`,
        ]
      : []),
    ...((list.feedback === FEEDBACK_WORDS) !== Object.keys(list["settling-words"]).length > 0
      ? [
          `${key}'s feedback is ${list.feedback} and it has ${Object.keys(list["settling-words"]).length} settling-words: a list is answered by ${FEEDBACK_WORDS} exactly when it has some`,
        ]
      : []),
  ]);

/** Each settling word two lists give different effects, with the lists, by name. */
const clashingWords = (spec: SpecShape): readonly string[] => {
  const uses = Object.entries(spec.lists).flatMap(([key, list]) =>
    Object.entries(list["settling-words"]).map(([word, effect]) => ({
      key,
      word,
      effect,
    })),
  );

  return [...new Set(uses.map((use) => use.word))].flatMap((word) => {
    const of = uses.filter((use) => use.word === word);

    return new Set(of.map((use) => use.effect)).size > 1
      ? [
          `the word ${JSON.stringify(word)} settles ${of
            .map((use) => use.key)
            .toSorted()
            .join(" and ")} differently`,
        ]
      : [];
  });
};

/**
 * Each name of one command that starts a name of another, so a word that
 * is that name, or a prefix of it, names both and runs neither.
 */
const clashingCommands = (spec: SpecShape): readonly string[] => {
  const commands = Object.entries(spec.commands.names).map(
    ([command, { synonyms }]) => ({ command, names: [command, ...synonyms] }),
  );

  return commands.flatMap(({ command, names }) =>
    commands
      .filter((other) => other.command !== command)
      .flatMap((other) =>
        names.flatMap((name) => {
          const longer = other.names.find((each) => each.startsWith(name));

          return longer === undefined
            ? []
            : [
                `the name ${JSON.stringify(name)} of ${command} starts the name ${JSON.stringify(longer)} of ${other.command}, so it doesn't name ${command} alone`,
              ];
        }),
      ),
  );
};

/** A turn id's shortest prefix longer than the id, so no prefix names a turn. */
const turnIdProblems = (spec: SpecShape): readonly string[] => {
  const { length, shortest } = spec.reference["turn-id"];

  return shortest <= length
    ? []
    : [
        `the turn id's shortest prefix, ${shortest}, is longer than the turn id, ${length}`,
      ];
};

/** A letter range that runs backwards. */
const letterProblems = (spec: SpecShape): readonly string[] => {
  const { first, last } = spec.reference.letters;

  return first <= last ? [] : [`the letters run backwards, ${first} to ${last}`];
};

/**
 * What's inconsistent in the spec's subject: a backlog entry's digit count
 * that runs backwards; one label for an entry's key and a branch's, so an
 * entry's digits and a branch name alike could match; and each stop word
 * with a character outside the subject's alphabet, which no word read from
 * a summary holds, so it stops nothing.
 */
export const subjectProblems = (spec: SpecShape): readonly string[] => {
  const { alphabet, entry, branch } = spec.subject;
  const { fewest, most } = entry.digits;

  return [
    ...(fewest <= most
      ? []
      : [`a backlog entry's digits run backwards, ${fewest} to ${most}`]),
    ...(entry.label !== branch.label
      ? []
      : [
          `a backlog entry's key and a branch's both open with ${JSON.stringify(entry.label)}, so the kinds of key aren't kept apart`,
        ]),
    ...spec.subject["stop-words"]
      .filter((word) => [...word].some((char) => !alphabet.includes(char)))
      .map(
        (word) =>
          `the stop word ${JSON.stringify(word)} holds a character outside the subject's alphabet, so it stops nothing`,
      ),
  ];
};

/**
 * What's inconsistent in the spec's lists: a count of lists other than 9;
 * a glyph or a name two lists share; a list that doesn't roll up yet is
 * settled by a way other than `none`, or one other than Decide settled by
 * `answer`; a list answered by `options` that isn't settled by `answer`, or
 * the other way round, and one answered by `settling-words` that has none,
 * or the other way round; and a word that settles two lists differently.
 */
export const listsProblems = (spec: SpecShape): readonly string[] => {
  const lists = Object.values(spec.lists);

  return [
    ...(lists.length === LIST_COUNT
      ? []
      : [`holds ${lists.length} lists, not ${LIST_COUNT}`]),
    ...repeated(lists.map((list) => list.glyph)).map(
      (glyph) => `the glyph ${glyph} heads more than one list`,
    ),
    ...repeated(lists.map((list) => list.header)).map(
      (name) => `the name ${JSON.stringify(name)} names more than one list`,
    ),
    ...settledByProblems(spec),
    ...feedbackProblems(spec),
    ...clashingWords(spec),
  ];
};

/** What's inconsistent in the spec's option kinds: a glyph two of them share. */
export const optionsProblems = (spec: SpecShape): readonly string[] =>
  repeated(Object.values(spec.options.kinds).map((kind) => kind.glyph)).map(
    (glyph) => `the glyph ${glyph} marks more than one option kind`,
  );

/** What's inconsistent in the spec's commands: a command name that starts another's. */
export const commandsProblems = (spec: SpecShape): readonly string[] =>
  clashingCommands(spec);

/** An ordinal's digits given more than once, or opening on no zero. */
const ordinalProblems = (spec: SpecShape): readonly string[] => {
  const { digits } = spec.reference.ordinal;

  return [
    ...repeated([...digits]).map((digit) => `the ordinal's digit ${digit} is given more than once`),
    ...(digits.startsWith("0") ? [] : [`the ordinal's digits open on ${digits[0] ?? "nothing"}, not 0`]),
  ];
};

/**
 * The reference grammar's marks, by what each is, but the separators: what
 * parts letters from the ordinal, the braces, what parts letters in them,
 * what parts words from a reference, the context's marks and a question's.
 */
const marksOf = (spec: SpecShape): readonly Readonly<{ what: string; mark: string }>[] => {
  const { letters, note, context, question } = spec.reference;

  return [
    { what: "the letters' after", mark: letters.after },
    { what: "the letters' opening brace", mark: letters.braces.open },
    { what: "the letters' closing brace", mark: letters.braces.close },
    { what: "the letters' separator", mark: letters.separator },
    { what: "the note", mark: note },
    { what: "the context's opening", mark: context.open },
    { what: "the context's closing", mark: context.close },
    { what: "the question", mark: question },
  ];
};

/**
 * Each mark of the reference grammar that two of its pieces share, so one
 * can't be read apart from the other, and each separator that is one of
 * them, but the letters' separator, which letters listed outside braces
 * share with the separators and are prose for.
 */
const markProblems = (spec: SpecShape): readonly string[] => {
  const marks = marksOf(spec);

  return [
    ...repeated(marks.map((each) => each.mark)).map(
      (mark) =>
        `the mark ${JSON.stringify(mark)} is ${marks
          .filter((each) => each.mark === mark)
          .map((each) => each.what)
          .join(" and ")}`,
    ),
    ...spec.reference.separators.flatMap((separator) =>
      marks
        .filter((each) => each.mark === separator && each.mark !== spec.reference.letters.separator)
        .map((each) => `the separator ${JSON.stringify(separator)} is ${each.what} too`),
    ),
  ];
};

/**
 * The fences' inline-code character where no fence opens on it: a line of
 * inline code is told from a fence of that character alone, so a character
 * no fence is made of would never be told.
 */
const fenceProblems = (spec: SpecShape): readonly string[] => {
  const { opens } = spec.reference.fences;
  const code = spec.reference.fences["inline-code"];

  return opens.some((fence) => fence.startsWith(code))
    ? []
    : [`the fences' inline code, ${JSON.stringify(code)}, is the character of no fence they open on, ${opens.map((fence) => JSON.stringify(fence)).join(", ")}`];
};

/**
 * The item's id mark where the reference grammar uses it too, as one of
 * its marks or a separator, so a drawn id, `#12`, would read as part of a
 * reference.
 */
const idMarkProblems = (spec: SpecShape): readonly string[] => {
  const mark = spec.item["id-mark"];
  const shown = JSON.stringify(mark);

  return [
    ...marksOf(spec)
      .filter((each) => each.mark === mark)
      .map((each) => `the item's id mark ${shown} is ${each.what} too`),
    ...spec.reference.separators
      .filter((separator) => separator === mark)
      .map(() => `the item's id mark ${shown} is a separator too`),
  ];
};

/**
 * What's inconsistent in the spec's reference: a turn id's shortest prefix
 * longer than the id, a letter range that runs backwards, an ordinal's
 * digits repeated or opening on no zero, a mark two pieces share, an
 * inline-code character no fence is made of, and an item's id mark the
 * grammar uses.
 */
export const referenceProblems = (spec: SpecShape): readonly string[] => [
  ...turnIdProblems(spec),
  ...letterProblems(spec),
  ...ordinalProblems(spec),
  ...markProblems(spec),
  ...fenceProblems(spec),
  ...idMarkProblems(spec),
];

// The item section's primitives, beyond those src/protocol/item-model.ts
// shares with the fold: all the code knows of what the section names. Each
// name the section gives is compared only with another the section gives,
// never with one written here.

/** The argument types a control on a question's answer gives the answer itself by, fixed. */
const ANSWER_ARGS = ["payload", "words"] as const;

/** The argument type a `close-with` closes with, the one a `link-to` or a `link-from` links each of, and the ones the `options` effect gives the options and the default of. */
const OUTCOME_ARG = "outcome";
const ITEMS_ARG = "items";
const OPTIONS_ARG = "options";
const LETTER_ARG = "letter";

/**
 * The fields the primitives read by name, with the type each must have:
 * the item's kind and state, which the guards and the categories read; its
 * resolution and links, which the fold keeps; its owner and raiser, which
 * the roles read; when it was raised; its response, whose default
 * `has-default` reads and whose options `special.options` draws; and its
 * id, the ordinal the fold gives it. The fold reads a preset by its type.
 */
const PRIMITIVE_FIELDS: Readonly<Record<string, string>> = {
  id: "id",
  kind: "kind",
  state: "state",
  resolution: "resolution",
  links: "links",
  owner: "actor",
  "raised-by": "actor",
  "raised-in": "turn",
  response: "response",
};

/** The field type of an item's response. */
const RESPONSE_TYPE = "response";

/** The field type of an item's links. */
const LINKS_TYPE = "links";

/**
 * The fields the fold keeps itself, which an event's `set` or `unset` may
 * change only as the transition table needs: the owner, which an assign
 * sets, and the resolution, which a reopen unsets.
 */
const SETTABLE: readonly string[] = ["owner"];
const UNSETTABLE: readonly string[] = ["resolution"];

/** Whether a field is one the fold keeps itself: one its primitives read by name, or the preset, by its type. */
const foldKeeps = (item: ItemShape, field: string): boolean =>
  Object.hasOwn(PRIMITIVE_FIELDS, field) || item.fields[field] === PRESET_TYPE;

/** The field type that holds text, whose default is any string. */
const TEXT_TYPE = "text";

/** Why a name is a problem when the item section doesn't give it. */
const UNDEFINED = "which the item section doesn't define";

/** The argument types whose values the section names, with what a value is and the names. */
const ARG_VALUES: Readonly<
  Record<string, Readonly<{ label: string; names: (item: ItemShape) => readonly string[] }>>
> = {
  outcome: { label: "an outcome", names: (item) => Object.keys(item.outcomes) },
  actor: { label: "an actor", names: (item) => item.actors },
};

/** The field types whose values the section names, which a facet's values are among. */
const FIELD_VALUES: Readonly<Record<string, (item: ItemShape) => readonly string[]>> = {
  actor: (item) => item.actors,
  state: (item) => Object.keys(item.states),
  kind: (item) => Object.keys(item.kinds),
  preset: (item) => Object.keys(item.presets),
};

/** The predicate tests whose values the section names, with what a value is and the names. */
const PREDICATE_NAMES: Readonly<
  Record<string, Readonly<{ what: string; names: (item: ItemShape) => readonly string[] }>>
> = {
  state: { what: "state", names: (item) => Object.keys(item.states) },
  "raised-by": { what: "actor", names: (item) => item.actors },
  owner: { what: "actor", names: (item) => item.actors },
  "any-link": { what: "relation", names: (item) => Object.keys(item.relations) },
  "covered-by": { what: "event", names: (item) => Object.keys(item.events) },
};

/** The kinds, by name, an event may fire on an item of. */
const kindsOf = (item: ItemShape, event: EventRule): readonly (readonly [string, ItemKind])[] =>
  Object.entries(item.kinds).filter(([name, kind]) => appliesTo(event, name, kind));

/** A transition: an event, with the outcome it closes the item with where it closes with an argument's. */
type Transition = Readonly<{ event: string; outcome: string | undefined }>;

/** A transition as a problem names it: `resolve as done`, or `start`. */
const transitionText = (transition: Transition): string =>
  transition.outcome === undefined
    ? transition.event
    : `${transition.event} as ${transition.outcome}`;

/** The outcomes an event closing with an argument's may close an item of a kind with; for any other event, one transition, with none. */
const outcomesFor = (event: EventRule, kind: ItemKind): readonly (string | undefined)[] =>
  closingArg(event) === undefined
    ? [undefined]
    : kind.outcomes.filter((outcome) => mayHold(event.when, { outcome }));

/**
 * Every transition the person may fire on some item, once: each event
 * about the session the person may fire, and each event on an item, but
 * one that creates it, by each outcome it may close the item with, on any
 * kind.
 */
const personTransitions = (item: ItemShape): readonly Transition[] => {
  const all = Object.entries(item.events).flatMap(([name, event]): readonly Transition[] =>
    isSession(event)
      ? personMay(item, event, {})
        ? [{ event: name, outcome: undefined }]
        : []
      : creates(event)
        ? []
        : kindsOf(item, event).flatMap(([kind, shape]) =>
            outcomesFor(event, shape)
              .filter((outcome) => personMay(item, event, { kind, outcome }))
              .map((outcome) => ({ event: name, outcome })),
          ),
  );
  const texts = all.map(transitionText);

  return all.filter((transition, n) => texts.indexOf(transitionText(transition)) === n);
};

/** The transition a control fires: its event, with the outcome its arguments give the argument the event closes with. */
const controlTransition = (
  item: ItemShape,
  control: ItemShape["controls"][string],
): Transition => {
  const event = item.events[control.event];
  const arg = event === undefined ? undefined : closingArg(event);

  return { event: control.event, outcome: arg === undefined ? undefined : control.args?.[arg] };
};

/** Whether a transition answers a question, whose options `special.options` draws. */
const answers = (item: ItemShape, transition: Transition): boolean =>
  transition.outcome !== undefined &&
  item.outcomes[transition.outcome]?.payload === ANSWER_PAYLOAD;

/** Each state or outcome a kind names that the section doesn't define, and each outcome no kind holds. */
const kindProblems = (item: ItemShape): readonly string[] => [
  ...Object.entries(item.kinds).flatMap(([name, kind]) => [
    ...kind.states
      .filter((state) => item.states[state] === undefined)
      .map((state) => `the kind ${name} names the state ${state}, ${UNDEFINED}`),
    ...kind.outcomes
      .filter((outcome) => item.outcomes[outcome] === undefined)
      .map((outcome) => `the kind ${name} names the outcome ${outcome}, ${UNDEFINED}`),
  ]),
  ...Object.keys(item.outcomes)
    .filter((outcome) => !Object.values(item.kinds).some((kind) => kind.outcomes.includes(outcome)))
    .map((outcome) => `the outcome ${outcome} belongs to no kind`),
];

/** What a preset requires an item to carry, every one of a list or any one of an `any-of`. */
const requiredNames = (
  requires: ItemShape["presets"][string]["requires"],
): readonly string[] =>
  requires === undefined ? [] : "any-of" in requires ? requires["any-of"] : requires;

/** Each preset that names no kind, sets a field the item doesn't have, or requires what's no relation, no relation's inverse and no field. */
const presetProblems = (item: ItemShape): readonly string[] => {
  const carried = [
    ...Object.keys(item.relations),
    ...Object.values(item.relations).flatMap((relation) =>
      relation.inverse === undefined ? [] : [relation.inverse],
    ),
    ...Object.keys(item.fields),
  ];

  return Object.entries(item.presets).flatMap(([name, preset]) => [
    ...(item.kinds[preset.kind] === undefined
      ? [`the preset ${name} names the kind ${preset.kind}, ${UNDEFINED}`]
      : []),
    ...Object.keys(preset.defaults ?? {})
      .filter((field) => item.fields[field] === undefined)
      .map((field) => `the preset ${name} sets ${field}, which isn't an item field`),
    ...requiredNames(preset.requires)
      .filter((required) => !carried.includes(required))
      .map(
        (required) =>
          `the preset ${name} requires ${required}, which names no relation, no relation's inverse and no item field`,
      ),
  ]);
};

/** A person or an observer who isn't one of the actors, and an observer of the person's class, whose reports would be the person's. */
const actorProblems = (item: ItemShape): readonly string[] => [
  ...(item.actors.includes(item.person) ? [] : [`the person, ${item.person}, isn't one of the actors`]),
  ...(item.actors.includes(item.observer) ? [] : [`the observer, ${item.observer}, isn't one of the actors`]),
  ...(item.observer === item.person ? [`the observer, ${item.observer}, is the person's class`] : []),
];

/**
 * What's wrong with a target type's form: one that doesn't open with the
 * type's name and a colon, which a target's type is read by; parts other
 * than those its source fills, or one named twice; or two parts with
 * nothing between them, which no target parts.
 */
const formProblems = (name: string, type: TargetType): readonly string[] => {
  const tokens = formTokens(type.form);
  const head = tokens[0];
  const parts = formParts(type.form);
  const fills = PARTS[type.source] ?? [];
  const twice = [...new Set(parts.filter((part, n) => parts.indexOf(part) !== n))];

  return [
    ...(head !== undefined && "literal" in head && head.literal.startsWith(`${name}:`)
      ? []
      : [`the target type ${name}'s form, ${type.form}, doesn't open with its name and a colon`]),
    ...twice.map((part) => `the target type ${name}'s form names the part ${part} more than once`),
    ...(twice.length > 0 || (parts.length === fills.length && parts.every((part) => fills.includes(part)))
      ? []
      : [`the target type ${name}'s form names the parts ${inWords(parts)}, where its source, ${type.source}, fills ${inWords(fills)}`]),
    ...(tokens.some((token, n) => "part" in token && tokens[n + 1] !== undefined && "part" in (tokens[n + 1] ?? {}))
      ? [`the target type ${name}'s form, ${type.form}, holds two parts with nothing between them, which no target parts`]
      : []),
  ];
};

/**
 * What's wrong with a watch rule's `resolves`: a relation that takes no
 * target of the type's class; a preset the model doesn't name; an outcome
 * that carries a payload, which no report gives; or one no event lets the
 * observer close an item of the preset with.
 */
const resolvesProblems = (item: ItemShape, name: string, type: TargetType, status: string, rule: TargetStatus): readonly string[] => {
  const resolves = rule.resolves;
  const relation = resolves === undefined ? undefined : item.relations[resolves.rel];
  const payload = resolves === undefined ? undefined : item.outcomes[resolves.outcome]?.payload;

  return resolves === undefined
    ? []
    : [
        ...((relation?.to as readonly string[] | undefined)?.includes(type.of) === true
          ? []
          : [`the target type ${name}'s status ${status} resolves by ${resolves.rel}, which names no relation whose targets include an ${type.of}`]),
        ...(Object.hasOwn(item.presets, resolves.preset)
          ? []
          : [`the target type ${name}'s status ${status} resolves the preset ${resolves.preset}, which the model doesn't name`]),
        ...(payload === undefined || payload === NO_PAYLOAD
          ? []
          : [`the target type ${name}'s status ${status} resolves as ${resolves.outcome}, which carries a payload, ${payload}, no report gives`]),
        ...(!Object.hasOwn(item.presets, resolves.preset) || resolveRuleOf(item, resolves.outcome, resolves.preset) !== undefined
          ? []
          : [`the target type ${name}'s status ${status} resolves as ${resolves.outcome}, which no event lets the observer close an item of the preset ${resolves.preset} with`]),
      ];
};

/**
 * What's wrong with a status's `undone-by`: the status open, which any
 * status reported after it replaces already; or a status it names that is
 * itself or one its type doesn't hold.
 */
const undoneByProblems = (name: string, type: TargetType, status: string, rule: TargetStatus): readonly string[] => {
  const undoers = rule["undone-by"] ?? [];

  return [
    ...(undoers.length > 0 && rule.category !== CLOSED
      ? [`the target type ${name}'s status ${status} names the statuses that undo it, yet is open, which any status reported after it replaces`]
      : []),
    ...undoers
      .filter((undoer) => undoer === status || !Object.hasOwn(type.statuses ?? {}, undoer))
      .map((undoer) => `the target type ${name}'s status ${status} is undone by ${undoer}, which is no other status of its type`),
  ];
};

/**
 * What's wrong with a target type's statuses: a watch rule on an open
 * status, which may yet change; a word two statuses read, which would read
 * as either; and what's wrong with each `resolves` and `undone-by`.
 */
const targetStatusProblems = (item: ItemShape, name: string, type: TargetType): readonly string[] => {
  const statuses = Object.entries(type.statuses ?? {});
  const words = statuses.flatMap(([status, rule]) => rule.reads ?? [status]);

  return [
    ...statuses
      .filter(([, rule]) => rule.category !== CLOSED && (rule.unblocks === true || rule.warns === true || rule.resolves !== undefined))
      .map(([status]) => `the target type ${name}'s status ${status} has a watch rule, yet is open: only a closed status, which stays until a status that undoes it comes, has one`),
    ...[...new Set(words.filter((word, n) => words.indexOf(word) !== n))].map(
      (word) => `the target type ${name} reads ${word} as more than one status`,
    ),
    ...statuses.flatMap(([status, rule]) => resolvesProblems(item, name, type, status, rule)),
    ...statuses.flatMap(([status, rule]) => undoneByProblems(name, type, status, rule)),
  ];
};

/** The kinds an event may fire on, by its condition, and by an entry's where given. */
const kindsFiredOn = (item: ItemShape, event: EventRule, entry: RoleEntry): readonly string[] =>
  Object.keys(item.kinds).filter((kind) => mayHold(event.when, { kind }) && mayHold(whenOf(entry), { kind }));

/**
 * What's wrong with the observer's events: an event the fold reads as a
 * report on a target, every one, not only the watch rule's, that a role
 * other than the observer may fire, so another class's report would set a
 * target's status; an event on an item the observer may fire to close a
 * kind whose words are an answer, which only the person's text gives; and
 * an event that raises such a kind already closed, which only the
 * harness's record of a question it asked and had answered may, that
 * another actor may fire.
 */
const observerProblems = (item: ItemShape): readonly string[] => {
  return [
    ...Object.entries(item.events)
      .filter(([, rule]) => isReport(rule) && !rule.by.every((entry) => roleOf(entry) === ROLE.observer))
      .map(([verb]) => `the event ${verb} watches a target, yet a role other than the observer may fire it`),
    ...Object.entries(item.events).flatMap(([verb, event]) =>
      creates(event) || isSession(event) || !closesItem(event)
        ? []
        : [
            ...new Set(
              event.by
                .filter((entry) => roleOf(entry) === ROLE.observer)
                .flatMap((entry) => kindsFiredOn(item, event, entry))
                .filter((kind) => item.kinds[kind]?.words === ANSWER_WORDS),
            ),
          ].map((kind) => `the observer may close a ${kind} by ${verb}, whose answer is the person's alone`),
    ),
    ...Object.entries(item.events).flatMap(([verb, event]) =>
      !creates(event) || event.to === undefined || item.states[event.to]?.category !== CLOSED
        ? []
        : [
            ...new Set(
              event.by
                .filter((entry) => (whenOf(entry)?.actor ?? []).some((actor) => actor !== item.observer) || whenOf(entry)?.actor === undefined)
                .flatMap((entry) => kindsFiredOn(item, event, entry))
                .filter((kind) => item.kinds[kind]?.words === ANSWER_WORDS),
            ),
          ].map((kind) => `the event ${verb} raises a ${kind} already answered, yet an actor other than the observer may fire it`),
    ),
  ];
};

/**
 * What's wrong with the link targets: each type's form and statuses; two
 * types one source reports, which its reports couldn't tell apart; and
 * statuses with no event to report them, which the watch effect and an
 * argument of the target type make one.
 */
const targetProblems = (item: ItemShape): readonly string[] => [
  ...Object.entries(item.targets).flatMap(([name, type]) => [
    ...formProblems(name, type),
    ...targetStatusProblems(item, name, type),
  ]),
  ...[...new Set(Object.values(item.targets).map((type) => type.source))].flatMap((source) => {
    const types = typesOf(item, source);

    return types.length > 1 ? [`the target types ${inWords(types)} are all reported by the source ${source}, which reports one type`] : [];
  }),
  ...(Object.values(item.targets).some((type) => type.statuses !== undefined) && watchRuleOf(item) === undefined
    ? [
        "the target types have statuses, yet no event watches a target: none has the watch effect and takes an argument of the type target",
      ]
    : []),
  ...observerProblems(item),
];

/** Whether an event may move an item of a kind into a state, or a relation closes an item into it. */
const reaches = (item: ItemShape, state: string, name: string, kind: ItemKind): boolean =>
  Object.values(item.events).some((event) => event.to === state && appliesTo(event, name, kind)) ||
  Object.values(item.relations).some((relation) => relation.closes?.state === state);

/** Each state of a kind no event moves an item of it into, and each closed state no event or relation closes an item into. */
const stateProblems = (item: ItemShape): readonly string[] => [
  ...Object.entries(item.kinds).flatMap(([name, kind]) =>
    kind.states
      .filter((state) => item.states[state] !== undefined && !reaches(item, state, name, kind))
      .map((state) => `the state ${state} of the kind ${name} is reachable by no event`),
  ),
  ...Object.entries(item.states)
    .filter(([, state]) => state.category === CLOSED)
    .map(([name]) => name)
    .filter(
      (state) =>
        !Object.values(item.events).some((event) => event.to === state && !isSession(event)) &&
        !Object.values(item.relations).some((relation) => relation.closes?.state === state),
    )
    .map((state) => `the closed state ${state} has no event into it`),
];

/** Each name a predicate's test gives that the section doesn't define, `where` naming the predicate. */
const predicateProblems = (
  item: ItemShape,
  where: string,
  predicate: Predicate,
): readonly string[] =>
  Object.entries(predicate).flatMap(([test, value]) => {
    const named = PREDICATE_NAMES[test];

    return typeof value === "boolean"
      ? item.derived[test] === undefined
        ? [`${where} names the derived field ${test}, ${UNDEFINED}`]
        : []
      : typeof value === "object"
        ? linkedFromProblems(item, where, value)
        : named === undefined || named.names(item).includes(value)
          ? []
          : [`${where} names the ${named.what} ${value}, ${UNDEFINED}`];
  });

/** Each relation or actor a `linked-from` test names that the section doesn't define. */
const linkedFromProblems = (item: ItemShape, where: string, test: LinkedFrom): readonly string[] => [
  ...(item.relations[test.rel] === undefined
    ? [`${where} names the relation ${test.rel}, ${UNDEFINED}`]
    : []),
  ...(test.owner === undefined || item.actors.includes(test.owner)
    ? []
    : [`${where} names the actor ${test.owner}, ${UNDEFINED}`]),
];

/** The derived fields a derived field's predicate reads by name. */
const derivedReads = (item: ItemShape, name: string): readonly string[] =>
  Object.entries(item.derived[name] ?? {})
    .filter(([test, value]) => typeof value === "boolean" && item.derived[test] !== undefined)
    .map(([test]) => test);

/** Every derived field the fields in `from` read, through each other, beyond those in `seen`. */
const readThrough = (
  item: ItemShape,
  from: readonly string[],
  seen: readonly string[],
): readonly string[] => {
  const next = [...new Set(from.flatMap((name) => derivedReads(item, name)))].filter(
    (name) => !seen.includes(name),
  );

  return next.length === 0 ? seen : readThrough(item, next, [...seen, ...next]);
};

/** Each derived field that reads itself, through the derived fields it reads. */
const derivedCycleProblems = (item: ItemShape): readonly string[] =>
  Object.keys(item.derived)
    .filter((name) => readThrough(item, [name], []).includes(name))
    .map((name) => `the derived field ${name} reads itself, through the derived fields it reads`);

/** Each state an event fires from or moves to that the section doesn't define. */
const eventStateProblems = (item: ItemShape, name: string, event: EventRule): readonly string[] =>
  [...new Set([...(event.from ?? []), ...(event.to === undefined ? [] : [event.to])])]
    .filter((state) => item.states[state] === undefined)
    .map((state) => `the event ${name} names the state ${state}, ${UNDEFINED}`);

/**
 * Each kind, outcome or actor an event's conditions name that the section
 * doesn't define, once, and an `evidence` test on an event that takes no
 * argument of evidence, which the test asks to be given.
 */
const conditionProblems = (item: ItemShape, name: string, event: EventRule): readonly string[] => {
  const named = {
    kind: Object.keys(item.kinds),
    outcome: Object.keys(item.outcomes),
    actor: item.actors,
  };
  const conditions = [event.when, ...event.by.map(whenOf)].flatMap((condition) =>
    condition === undefined ? [] : [condition],
  );

  return [
    ...new Set(
      conditions.flatMap((condition) =>
        CONDITION_TESTS.flatMap((test) =>
          (condition[test] ?? [])
            .filter((value) => !named[test].includes(value))
            .map((value) => `the event ${name}'s condition names the ${test} ${value}, ${UNDEFINED}`),
        ),
      ),
    ),
    ...(conditions.some((condition) => condition.evidence === true) &&
    !Object.values(event.args ?? {}).includes(EVIDENCE_ARG)
      ? [`the event ${name}'s condition asks for evidence, yet it takes no argument of evidence`]
      : []),
  ];
};

/** The effect that gives other items a link to the event's own, past the checks the event's own links get. */
const LINK_FROM = "link-from";

/**
 * What's wrong with a `link-to` or `link-from`: an argument of items the
 * event doesn't take, or a relation with no item among its targets; and,
 * for a `link-from`, whose links the fold gives other items unchecked, a
 * relation that closes its target or says who may link by it.
 */
const linkProblems = (
  item: ItemShape,
  name: string,
  key: string,
  arg: string,
  rel: string | undefined,
  args: Readonly<Record<string, string>>,
): readonly string[] => {
  const relation = rel === undefined ? undefined : item.relations[rel];

  return [
    ...(args[arg] === ITEMS_ARG
      ? []
      : [`the event ${name}'s ${key} names ${arg}, which isn't an argument of items it takes`]),
    ...(relation?.to.includes(ITEM_TARGET) ?? false
      ? []
      : [`the event ${name}'s ${key} links by ${String(rel)}, which names no relation whose targets include an item`]),
    ...(key !== LINK_FROM || (relation?.closes === undefined && relation?.by === undefined)
      ? []
      : [
          `the event ${name}'s ${key} links by ${String(rel)}, which closes its target or says who may link by it: only an event's own links are checked for those`,
        ]),
  ];
};

/**
 * What's wrong with an event's effects: a field it sets or unsets that the
 * item doesn't have, or sets from an argument it doesn't take, or of
 * another type than the field's, where the field's type is one, so that
 * a field of the type `kind` or `preset`, which no argument type gives,
 * is set by no event after the raise, as a kind's states and a preset's
 * defaults hold for the item's whole life; or the
 * response or the links, which no `set` edits; an optional `set` on an
 * event that creates the item, whose arguments are its fields; a field the fold keeps
 * itself that it sets, but the owner, or unsets, but the resolution, since
 * the fold trusts each to hold what its own primitives gave it; an outcome
 * it closes with that the section doesn't define, or an argument it closes
 * with that isn't an outcome it takes; and each `link-to` and `link-from`'s
 * problems.
 */
const effectProblems = (item: ItemShape, name: string, event: EventRule): readonly string[] => {
  const args = event.args ?? {};

  return effectObjects(event).flatMap((effect) => [
    ...(effect.set === undefined
      ? []
      : [
          ...(item.fields[effect.set] === undefined
            ? [`the event ${name} sets ${effect.set}, which isn't an item field`]
            : []),
          ...(args[effect.set] === undefined
            ? [`the event ${name} sets ${effect.set} from an argument it doesn't take`]
            : []),
          ...(args[effect.set] === undefined ||
          typeof item.fields[effect.set] !== "string" ||
          item.fields[effect.set] === args[effect.set]
            ? []
            : [
                `the event ${name} sets ${effect.set} from an argument of the type ${args[effect.set] ?? ""}, not the field's, ${String(item.fields[effect.set])}`,
              ]),
          ...(effect.optional === true && creates(event)
            ? [
                `the event ${name} creates the item, yet sets ${effect.set} optionally: the fields of an item it creates are its arguments already`,
              ]
            : []),
          ...(item.fields[effect.set] === RESPONSE_TYPE
            ? [`the event ${name} sets ${effect.set}, a response, which only the options effect edits, so that no letter names two options`]
            : []),
          ...(item.fields[effect.set] === LINKS_TYPE
            ? [`the event ${name} sets ${effect.set}, the item's links, which only a link effect adds, so that each passes its checks`]
            : []),
          ...(foldKeeps(item, effect.set) &&
          !SETTABLE.includes(effect.set) &&
          item.fields[effect.set] !== RESPONSE_TYPE &&
          item.fields[effect.set] !== LINKS_TYPE
            ? [
                `the event ${name} sets ${effect.set}, a field the fold keeps itself: of those, an event sets only ${inWords(SETTABLE)}`,
              ]
            : []),
        ]),
    ...(effect.unset === undefined || item.fields[effect.unset] !== undefined
      ? []
      : [`the event ${name} unsets ${effect.unset}, which isn't an item field`]),
    ...(effect.unset === undefined || !foldKeeps(item, effect.unset) || UNSETTABLE.includes(effect.unset)
      ? []
      : [
          `the event ${name} unsets ${effect.unset}, a field the fold keeps itself: of those, an event unsets only ${inWords(UNSETTABLE)}`,
        ]),
    ...(effect.close === undefined || item.outcomes[effect.close] !== undefined
      ? []
      : [`the event ${name} closes with the outcome ${effect.close}, ${UNDEFINED}`]),
    ...(effect["close-with"] === undefined || args[effect["close-with"]] === OUTCOME_ARG
      ? []
      : [`the event ${name} closes with ${effect["close-with"]}, which isn't an outcome argument it takes`]),
    ...(["link-to", "link-from"] as const).flatMap((key) => {
      const arg = effect[key];

      return arg === undefined ? [] : linkProblems(item, name, key, arg, effect.rel, args);
    }),
  ]);
};

/** An event that closes the item into no closed state, or moves it into one without closing it. */
const closingProblems = (item: ItemShape, name: string, event: EventRule): readonly string[] => {
  const toClosed = event.to !== undefined && item.states[event.to]?.category === CLOSED;

  return closesItem(event) && !toClosed
    ? [`the event ${name} closes the item, yet moves it to no closed state`]
    : !closesItem(event) && toClosed
      ? [`the event ${name} moves the item to the closed state ${event.to ?? ""} without closing it`]
      : [];
};

/** The kinds an event's effects reach: those it may fire on, or, for one about the session, every kind, any of whose items it may cover. */
const reachedKinds = (item: ItemShape, event: EventRule): readonly (readonly [string, ItemKind])[] =>
  isSession(event) ? Object.entries(item.kinds) : kindsOf(item, event);

/**
 * Each kind an event reaches whose outcomes don't hold the outcome the
 * event closes it with, and, for an event about the session, whose states
 * don't hold the state it moves the items it covers to.
 */
const heldProblems = (item: ItemShape, name: string, event: EventRule): readonly string[] => [
  ...effectValues(event, "close")
    .filter((outcome) => item.outcomes[outcome] !== undefined)
    .flatMap((outcome) =>
      reachedKinds(item, event)
        .filter(([, kind]) => !kind.outcomes.includes(outcome))
        .map(([kind]) => `the event ${name} closes a ${kind} as ${outcome}, an outcome a ${kind} doesn't hold`),
    ),
  ...(isSession(event) && event.to !== undefined && item.states[event.to] !== undefined
    ? reachedKinds(item, event)
        .filter(([, kind]) => !kind.states.includes(event.to ?? ""))
        .map(([kind]) => `the event ${name} moves a ${kind} it covers to ${event.to ?? ""}, a state a ${kind} doesn't hold`)
    : []),
];

/** Each effect of an event about the session that the fold applies to none: it closes the items it covers, and does nothing else. */
const sessionEffectProblems = (name: string, event: EventRule): readonly string[] =>
  isSession(event)
    ? (event.effects ?? [])
        .filter((effect) => typeof effect === "string" || effect.close === undefined)
        .map(
          (effect) =>
            `the event ${name} is about the session, yet has the effect ${JSON.stringify(effect)}, which the fold applies to no session event`,
        )
    : [];

/**
 * What's wrong with an event's `options` effect: no argument of the type
 * `options` to give the options by, or an event that creates its item,
 * whose raise gives its response whole; and with an argument of the type
 * `letter`, which only the `options` effect reads, as the response's
 * default: one on an event without that effect, which nothing would read,
 * and more than one, of which the effect reads the first given.
 */
const optionsEffectProblems = (name: string, event: EventRule): readonly string[] => {
  const letters = Object.entries(event.args ?? {}).flatMap(([arg, type]) => (type === LETTER_ARG ? [arg] : []));

  return [
    ...(hasEffect(event, OPTIONS)
      ? [
          ...(Object.values(event.args ?? {}).includes(OPTIONS_ARG)
            ? []
            : [`the event ${name} has the options effect, yet takes no argument of the type options`]),
          ...(creates(event) ? [`the event ${name} creates the item, yet has the options effect: a raise gives its response whole`] : []),
        ]
      : letters.map((arg) => `the event ${name} takes ${arg}, a letter, yet has no options effect, which alone reads a letter, as the default`)),
    ...(letters.length > 1 ? [`the event ${name} takes more than one letter, ${inWords(letters)}, where the options effect reads one default`] : []),
  ];
};

/**
 * What's wrong with an event that must change its item, as `mustChange`
 * reads it: each argument it takes that none of the effects changing the
 * item where it's given reads, an optional `set` by the argument of its
 * field's name and `options` by its arguments of the types `options` and
 * `letter`. Given alone, such an argument would change nothing, though
 * the tool's schema, asking for one argument at least, would take it as
 * a change.
 */
const mustChangeProblems = (name: string, event: EventRule): readonly string[] => {
  const read = [
    ...setFields(event, true),
    ...(hasEffect(event, OPTIONS)
      ? Object.entries(event.args ?? {}).flatMap(([arg, type]) => (type === OPTIONS_ARG || type === LETTER_ARG ? [arg] : []))
      : []),
  ];

  return mustChange(event)
    ? Object.keys(event.args ?? {})
        .filter((arg) => !read.includes(arg))
        .map(
          (arg) =>
            `the event ${name} must change its item, yet takes ${arg}, which none of the effects changing it reads: given alone, it would change nothing`,
        )
    : [];
};

/** What's wrong with each event: its states, conditions, effects, closing, the outcomes its kinds hold, and what its `covers` names. */
const eventProblems = (item: ItemShape): readonly string[] =>
  Object.entries(item.events).flatMap(([name, event]) => [
    ...sessionEffectProblems(name, event),
    ...optionsEffectProblems(name, event),
    ...mustChangeProblems(name, event),
    ...eventStateProblems(item, name, event),
    ...conditionProblems(item, name, event),
    ...effectProblems(item, name, event),
    ...closingProblems(item, name, event),
    ...heldProblems(item, name, event),
    ...(event.covers === undefined
      ? []
      : predicateProblems(item, `the event ${name}'s covers`, event.covers)),
  ]);

/**
 * What's wrong with the relation `name`'s released label, where it names
 * one: no unblocking status acts through the relation; no target type it
 * takes has a status that unblocks with a warning, so no link of it is
 * ever released; or the label is a relation's own name or an inverse, a
 * label the clauses already read by.
 */
const releasedProblems = (item: ItemShape, name: string, released: string | undefined): readonly string[] => {
  const relation = item.relations[name];
  const takes = relation?.to ?? [];
  const names = Object.entries(item.relations).flatMap(([each, { inverse }]) => [each, ...(inverse === undefined ? [] : [inverse])]);

  return released === undefined
    ? []
    : [
        ...(unblockedThrough(item).includes(name)
          ? []
          : [
              `the relation ${name} names the released label ${released}, yet no derived field reads a target's category through it, so no status unblocks a link of it`,
            ]),
        ...(Object.values(item.targets).some(
          (type) =>
            takes.includes(type.of) &&
            Object.values(type.statuses ?? {}).some((status) => status.unblocks === true && status.warns === true),
        )
          ? []
          : [
              `the relation ${name} names the released label ${released}, yet no target type it takes has a status that unblocks with a warning, so no link of it is released`,
            ]),
        ...(names.includes(released)
          ? [`the relation ${name} names the released label ${released}, which is a relation's name or an inverse already`]
          : []),
      ];
};

/**
 * Each relation that closes its target into what's no closed state every
 * kind holds, or with an outcome a kind doesn't hold; each that says who
 * may link by it, by the roles an actor holds on the target item, yet
 * takes no item target; and each whose released label `releasedProblems`
 * refuses.
 */
const relationProblems = (item: ItemShape): readonly string[] =>
  Object.entries(item.relations).flatMap(([name, relation]) => {
    const closes = relation.closes;
    const roles =
      relation.by === undefined || relation.to.includes(ITEM_TARGET)
        ? []
        : [`the relation ${name} says who may link by it, yet takes no item, on which an actor holds a role`];
    const released = releasedProblems(item, name, relation.released);

    return closes === undefined
      ? [...roles, ...released]
      : [
          ...roles,
          ...released,
          ...(item.states[closes.state]?.category === CLOSED &&
          Object.values(item.kinds).every((kind) => kind.states.includes(closes.state))
            ? []
            : [`the relation ${name} closes its target into ${closes.state}, which isn't a closed state every kind holds`]),
          ...Object.entries(item.kinds)
            .filter(([, kind]) => !kind.outcomes.includes(closes.outcome))
            .map(([kind]) => `the relation ${name} closes a ${kind} as ${closes.outcome}, an outcome a ${kind} doesn't hold`),
        ];
  });

/**
 * Each kind whose `words` decide no one event the person's bare words
 * about its item could be: an answer with no one event and outcome that
 * answer it, or a note with no one control of words whose event fires on
 * it. The fold decides the person's words by the same function.
 */
const wordsProblems = (item: ItemShape): readonly string[] =>
  Object.entries(item.kinds)
    .filter(([kind]) => eventOfWords(item, kind, { item: 1, by: item.person, in: "", words: kind }, ANSWER_IN_WORDS) === undefined)
    .map(
      ([kind, shape]) =>
        `the kind ${kind}'s words, ${shape.words}, decide no one event that the person's words about a ${kind} could be`,
    );

/** Each name a derived field's predicate gives that the section doesn't define, and each derived field that reads itself. */
const derivedProblems = (item: ItemShape): readonly string[] => [
  ...Object.entries(item.derived).flatMap(([name, predicate]) =>
    predicateProblems(item, `the derived field ${name}`, predicate),
  ),
  ...derivedCycleProblems(item),
];

/**
 * The tests an invariant's predicates may make, each with the values it
 * may take where it's held to some: those that read the item and the log
 * alone, so the fold judges an event alike wherever it's folded, never the
 * time, a status, the draft or the turn.
 */
const INVARIANT_TESTS: Readonly<Record<string, readonly string[] | undefined>> = {
  state: undefined,
  category: undefined,
  "raised-by": undefined,
  owner: undefined,
  watch: ["any", "linked"],
};

/** Each name an invariant's predicates give that the section doesn't define, and each test one makes that reads more than the item and the log. */
export const invariantProblems = (item: ItemShape): readonly string[] =>
  Object.entries(item.invariants).flatMap(([name, invariant]) =>
    (["of", "needs"] as const).flatMap((part) => {
      const where = `the invariant ${name}'s ${part}`;
      const predicate = invariant[part];

      return [
        ...predicateProblems(item, where, predicate),
        ...Object.entries(predicate)
          .filter(([test, value]) => {
            const values = INVARIANT_TESTS[test];

            return (
              !Object.hasOwn(INVARIANT_TESTS, test) || (values !== undefined && !(typeof value === "string" && values.includes(value)))
            );
          })
          .map(([test, value]) => `${where} tests ${test}: ${JSON.stringify(value)}, which reads more than the item and the log`),
      ];
    }),
  );

/** Each field the primitives read by name that the item's fields lack, or give another type. */
const fieldProblems = (item: ItemShape): readonly string[] =>
  Object.entries(PRIMITIVE_FIELDS).flatMap(([field, type]) => {
    const given = item.fields[field];

    return given === undefined
      ? [`the fields lack ${field}, which the primitives read by name`]
      : given === type
        ? []
        : [`the field ${field} is of the type ${JSON.stringify(given)}, where the primitives read the type ${type}`];
  });

/** The field type a preset is given as, which the fold finds the preset field by. */
const PRESET_TYPE = "preset";

/** A preset field the presets need and the fields lack, or more than one, which the fold couldn't tell apart. */
const presetFieldProblems = (item: ItemShape): readonly string[] => {
  const named = Object.entries(item.fields).filter(([, type]) => type === PRESET_TYPE);

  return Object.keys(item.presets).length > 0 && named.length === 0
    ? [`the fields have none of the type ${PRESET_TYPE}, which a raise names its preset by`]
    : named.length > 1
      ? [`the fields ${named.map(([field]) => field).join(" and ")} are each of the type ${PRESET_TYPE}, where a raise names its preset by one`]
      : [];
};

/**
 * Whether a default is a value of its field's type: an actor, kind, state
 * or preset the section names, any text, a response, or one of a list's
 * values. A field of any other type, such as an id or a turn, no preset
 * sets.
 */
const isValueOf = (item: ItemShape, type: string | readonly string[], value: unknown): boolean =>
  typeof type !== "string"
    ? type.includes(value as string)
    : type === TEXT_TYPE
      ? typeof value === "string"
      : type === RESPONSE_TYPE
        ? isResponse(value)
        : (FIELD_VALUES[type]?.(item).includes(value as string) ?? false);

/**
 * Each preset default that isn't a value of its field's type, and each
 * response a preset gives whose option names a letter outside `letters`,
 * the reference grammar's, which every raise of the preset would then be
 * refused for; none for that where the letters run backwards, which
 * `letterProblems` names alone.
 */
const defaultProblems = (item: ItemShape, letters: Letters): readonly string[] =>
  Object.entries(item.presets).flatMap(([name, preset]) =>
    Object.entries(preset.defaults ?? {}).flatMap(([field, value]) => {
      const type = item.fields[field];
      const stray =
        type === RESPONSE_TYPE && isResponse(value) && letters.first <= letters.last
          ? strayLetterIn(
              letters,
              value.options.map((option) => option.letter),
            )
          : undefined;

      return type === undefined || (isValueOf(item, type, value) && stray === undefined)
        ? []
        : stray === undefined
          ? [`the preset ${name} sets ${field} to ${JSON.stringify(value)}, which isn't a value of its type`]
          : [`the preset ${name} sets ${field} to options with the letter ${stray}, which isn't one of ${letterRangeInWords(letters)}`];
    }),
  );

/** Each special case with no derived field of its name and no `field`, or whose `field` isn't an item field. */
const specialProblems = (item: ItemShape): readonly string[] =>
  Object.entries(item.special).flatMap(([name, special]) =>
    special.field === undefined
      ? item.derived[name] === undefined
        ? [`the special case ${name} reads no derived field of its name, and names no item field`]
        : []
      : item.fields[special.field] === undefined
        ? [`the special case ${name} reads ${special.field}, which isn't an item field`]
        : [],
  );

/** Each facet of what's no item field and no derived field, and each value it orders that its field doesn't hold. */
const facetProblems = (item: ItemShape): readonly string[] =>
  Object.entries(item.facets).flatMap(([name, facet]) => {
    const type = item.fields[facet.of];
    const values =
      type === undefined ? undefined : typeof type === "string" ? FIELD_VALUES[type]?.(item) : type;

    return [
      ...(type === undefined && item.derived[facet.of] === undefined
        ? [`the facet ${name} is of ${facet.of}, which names no item field and no derived field`]
        : []),
      ...(values === undefined
        ? []
        : (facet.values ?? [])
            .filter((value) => !values.includes(value))
            .map((value) => `the facet ${name} orders ${value}, which isn't a value of ${facet.of}`)),
    ];
  });

/** Each argument a control gives that its event doesn't take, or whose value isn't of the argument's type. */
const controlArgProblems = (
  item: ItemShape,
  name: string,
  control: ItemShape["controls"][string],
  event: EventRule,
): readonly string[] =>
  Object.entries(control.args ?? {}).flatMap(([arg, value]) => {
    const type = event.args?.[arg];
    const domain = type === undefined ? undefined : ARG_VALUES[type];

    return type === undefined
      ? [`the control ${name} gives ${arg}, an argument ${control.event} doesn't take`]
      : domain === undefined || domain.names(item).includes(value)
        ? []
        : [`the control ${name} gives ${arg} the value ${value}, which isn't ${domain.label}`];
  });

/**
 * What's wrong with each control: an event the section doesn't define, or
 * an argument its event doesn't take; a command the spec doesn't define;
 * a word a command's name is, or another control's; and a kind it's drawn
 * on that the section doesn't define.
 */
const controlProblems = (spec: SpecShape): readonly string[] => {
  const item = spec.item;
  const commands = Object.entries(spec.commands.names).flatMap(([name, command]) => [
    name,
    ...command.synonyms,
  ]);
  const typed = Object.entries(item.controls).flatMap(([name, control]) => [
    ...(control.word === undefined ? [] : [{ name, as: `the word ${JSON.stringify(control.word)}` }]),
    ...(control.form === undefined ? [] : [{ name, as: `the form ${control.form}` }]),
    ...(control.command === undefined ? [] : [{ name, as: `the command ${control.command}` }]),
  ]);

  return [
    ...Object.entries(item.controls).flatMap(([name, control]) => {
      const event = item.events[control.event];

      return [
        ...(event === undefined
          ? [`the control ${name} names the event ${control.event}, ${UNDEFINED}`]
          : controlArgProblems(item, name, control, event)),
        ...(control.command === undefined || commands.includes(control.command)
          ? []
          : [`the control ${name} is typed as the command ${control.command}, which the spec doesn't define`]),
        ...(control.word !== undefined && commands.includes(control.word)
          ? [`the word ${JSON.stringify(control.word)} of the control ${name} is a command's name`]
          : []),
        ...(control.when?.kind ?? [])
          .filter((kind) => item.kinds[kind] === undefined)
          .map((kind) => `the control ${name} is drawn on the kind ${kind}, ${UNDEFINED}`),
      ];
    }),
    ...repeated(typed.map(({ as }) => as)).map(
      (as) =>
        `${as} types more than one control: ${inWords(
          typed.filter((each) => each.as === as).map((each) => each.name),
        )}`,
    ),
    ...wordsFormProblems(item),
  ];
};

/**
 * Each control typed as words alone, drawn on a kind whose words are an
 * answer, whose event the person may fire there, where the same words
 * answer the item instead.
 */
const wordsFormProblems = (item: ItemShape): readonly string[] =>
  Object.entries(item.controls).flatMap(([name, control]) => {
    const event = item.events[control.event];
    const answered =
      control.form === undefined || event === undefined
        ? []
        : kindsOf(item, event)
            .filter(([kind, shape]) => shape.words === ANSWER_WORDS && drawnOn(control, kind) && personMay(item, event, { kind }))
            .map(([kind]) => kind);

    return answered.length === 0
      ? []
      : [`the control ${name} is typed as words alone, which answer a ${inWords(answered)} instead of firing ${control.event}`];
  });

/** Whether a control gives an answer of its own, fixed: an argument of a payload or of words. */
const givesAnswer = (item: ItemShape, control: ItemShape["controls"][string]): boolean =>
  Object.keys(control.args ?? {}).some((arg) =>
    (ANSWER_ARGS as readonly string[]).includes(item.events[control.event]?.args?.[arg] ?? ""),
  );

/**
 * Each transition the person may fire with no control, or with more than
 * one, a question's answer aside, which `special.options` draws one control
 * per option for; each control on a question's answer that gives no answer
 * of its own, beside the options; and each control on a transition the
 * person may not fire.
 */
const transitionProblems = (item: ItemShape): readonly string[] => {
  const fireable = personTransitions(item);
  const texts = fireable.map(transitionText);
  const controls = Object.entries(item.controls)
    .filter(([, control]) => item.events[control.event] !== undefined)
    .map(([name, control]) => ({
      name,
      transition: controlTransition(item, control),
      answer: givesAnswer(item, control),
    }));

  return [
    ...fireable
      .filter((transition) => !answers(item, transition))
      .flatMap((transition) => {
        const text = transitionText(transition);
        const of = controls
          .filter((control) => transitionText(control.transition) === text)
          .map((control) => control.name);

        return of.length === 1
          ? []
          : of.length === 0
            ? [`the person may fire ${text}, which has no control`]
            : [`the person may fire ${text}, which has ${of.length} controls, ${inWords(of)}`];
      }),
    ...controls.flatMap(({ name, transition, answer }) => {
      const text = transitionText(transition);

      return answers(item, transition) && !answer
        ? [`the control ${name} fires ${text} with no answer of its own, beside the options special.options draws`]
        : texts.includes(text)
          ? []
          : [`the control ${name} fires ${text}, which the person may not fire`];
    }),
  ];
};

/**
 * What's inconsistent in the spec's item section, which its schema can't
 * say: a kind naming a state or an outcome the section doesn't define, or
 * an outcome no kind holds; fields lacking one the primitives read by
 * name, or giving it another type, or with presets but no field of the
 * preset type, or two; a preset naming no kind, setting a
 * field the item doesn't have or to what isn't a value of its type, or
 * requiring what's no relation, no inverse and no field; a person who
 * isn't an actor; a state of a kind no event reaches, or a closed state no
 * event moves an item into; an event naming a state, a kind, an outcome,
 * an actor, a field or an argument it doesn't have, asking for evidence it
 * takes no argument of, setting a response or the links, which no `set`
 * edits, setting a field the fold keeps itself but the owner or unsetting
 * one but the resolution, having, as an event about the session, an
 * effect but a `close`,
 * which the fold applies to none, linking by a relation with no item
 * target, or giving other items links, unchecked, by a relation that
 * closes its target or says who may link by it, closing an item into no
 * closed state or moving it into one without closing it, or closing it
 * with an outcome its kind doesn't hold or, as an event about the
 * session, into a state its kind doesn't hold; a relation closing its
 * target into what a kind doesn't hold, or saying who may link by it
 * while it takes no item target; a kind whose words decide no one event
 * the person's words about its item could be; a derived
 * field or a `covers` naming what the section doesn't define, or a derived
 * field reading itself; a facet of no field and no derived field, or
 * ordering a value its field doesn't hold; a control naming no event, an
 * argument its event doesn't take or a command the spec doesn't define,
 * typed as another control or a command is, or as words alone where words
 * answer the item; a transition the person may fire with no control or
 * two, a control on a question's answer that gives none of its own, or a
 * control on a transition the person may not fire; and a special case that
 * reads no derived field and no item field.
 */
export const itemProblems = (spec: SpecShape): readonly string[] => [
  ...kindProblems(spec.item),
  ...fieldProblems(spec.item),
  ...presetFieldProblems(spec.item),
  ...presetProblems(spec.item),
  ...defaultProblems(spec.item, spec.reference.letters),
  ...actorProblems(spec.item),
  ...targetProblems(spec.item),
  ...stateProblems(spec.item),
  ...eventProblems(spec.item),
  ...relationProblems(spec.item),
  ...wordsProblems(spec.item),
  ...derivedProblems(spec.item),
  ...invariantProblems(spec.item),
  ...facetProblems(spec.item),
  ...controlProblems(spec),
  ...transitionProblems(spec.item),
  ...specialProblems(spec.item),
];

/**
 * What's wrong with the item tool: a name another of the plugin's tools
 * takes, which its registration would replace; an actor, which the
 * schema shapes as a class and an id, of a class that isn't one of the
 * item model's actors, or the person's or the observer's, whose roles
 * the agent's events never hold; or one that may fire no verb, whose
 * input schema would offer no event.
 */
export const itemToolProblems = (spec: SpecShape): readonly string[] => {
  const { name, actor } = spec["item-tool"];
  const actorClass = classOf(actor);

  return [
    ...(CODED_TOOLS.includes(name) ? [`the item tool's name, ${name}, is another of the plugin's tools'`] : []),
    ...(!spec.item.actors.includes(actorClass)
      ? [`the item tool's actor, ${actor}, is of no actor class the item model names`]
      : actorClass === spec.item.person || actorClass === spec.item.observer
        ? [`the item tool's actor, ${actor}, is of the person's or the observer's class`]
        : verbsFor(spec.item, actor).length === 0
          ? [`the item tool's actor, ${actor}, may fire no event of the item model's`]
          : []),
  ];
};

/** What's inconsistent in the spec, which its schema can't say: each section's problems, in the spec's order. */
export const specProblems = (spec: SpecShape): readonly string[] => [
  ...listsProblems(spec),
  ...itemProblems(spec),
  ...itemToolProblems(spec),
  ...optionsProblems(spec),
  ...commandsProblems(spec),
  ...referenceProblems(spec),
  ...subjectProblems(spec),
];

/**
 * specProblems's problems, each naming the spec, or, when a schema too loose
 * to shape the spec lets through a spec it can't read, why.
 */
const consistencyProblems = (spec: Json): readonly string[] => {
  try {
    return specProblems(spec as SpecShape).map(
      (problem) => `${SPEC_FILE}: ${problem}`,
    );
  } catch (error) {
    return [
      `${SCHEMA_FILE}: lets through a spec the build step can't read: ${messageOf(error)}`,
    ];
  }
};

/** A problem strict reading found, naming its file. */
const named = (problem: Problem): string =>
  `${problem.in === "schema" ? SCHEMA_FILE : SPEC_FILE}: ${problem.problem}`;

/** The header each generated file opens with, naming what it's generated from. */
const GENERATED = `Generated from plugin/${SPEC_FILE} by plugin/tools/spec/compile.ts: edit the spec and run spec-build, never this file.`;

/** The header the fragments' module opens with. */
const FRAGMENTS_GENERATED = `Generated from plugin/${FRAGMENTS_DIR}/ by plugin/tools/spec/compile.ts: edit the fragments and run spec-build, never this file.`;

/** The module the core reads: the spec as one deeply readonly value, and its type. */
export const moduleText = (value: Json): string =>
  [
    `// The kanban turn-response protocol's checkable rules. ${GENERATED}`,
    "",
    `export const SPEC = ${JSON.stringify(value, null, 2)} as const;`,
    "",
    "/** The spec's type: deeply readonly, each value its literal. */",
    "export type Spec = typeof SPEC;",
    "",
  ].join("\n");

/** The JSON copy, its header in `$comment`: first, and never the spec's own. */
export const jsonText = (value: Json): string => {
  const header = `The kanban turn-response protocol's checkable rules. ${GENERATED}`;
  const fields = isObject(value)
    ? Object.entries(value).filter(([key]) => key !== "$comment")
    : [];

  return `${JSON.stringify({ $comment: header, ...Object.fromEntries(fields) }, null, 2)}\n`;
};

/** The fragments' module: each fragment's text by its name, in the order given, without its trailing blank lines. */
export const fragmentsModuleText = (
  fragments: Readonly<Record<string, string>>,
): string =>
  [
    `// The kanban turn-response protocol's prose rules, a fragment per topic, their placeholders unfilled. ${FRAGMENTS_GENERATED}`,
    "",
    `export const FRAGMENTS = ${JSON.stringify(
      Object.fromEntries(
        Object.entries(fragments).map(([name, text]) => [name, text.trimEnd()]),
      ),
      null,
      2,
    )} as const;`,
    "",
    "/** A fragment's name: its file's, without `.md`. */",
    "export type FragmentName = keyof typeof FRAGMENTS;",
    "",
  ].join("\n");

/** A fragment's name, as a plan node's id is: lower-case words and dashes. */
const FRAGMENT_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** The values the plugin fills its own placeholders with, for the check alone. */
const OWN_FOR_CHECK = Object.fromEntries(
  OWN_PLACEHOLDERS.map((name) => [name, name]),
) as OwnValues;

/**
 * What's wrong with each fragment, naming its file: a name that isn't an
 * id, a fragment that doesn't read, or a placeholder the spec has no value
 * for. Or, when the prose can't be filled from the spec, why: a schema too
 * loose to shape the spec let through one the prose can't read, or two of
 * the spec's values name one placeholder.
 */
const fragmentFileProblems = (
  spec: Json,
  fragments: Readonly<Record<string, string>>,
): readonly string[] => {
  try {
    return [
      ...Object.keys(fragments)
        .filter((name) => !FRAGMENT_NAME.test(name))
        .map(
          (name) =>
            `${FRAGMENTS_DIR}/${name}.md: isn't named in lower-case words and dashes`,
        ),
      ...fragmentProblems(
        Object.fromEntries(
          Object.entries(fragments).map(([name, text]) => [
            `${FRAGMENTS_DIR}/${name}.md`,
            text,
          ]),
        ),
        placeholderValues(spec as unknown as ProseSpec, OWN_FOR_CHECK),
      ),
    ];
  } catch (error) {
    return [
      `${FRAGMENTS_DIR}/: can't be filled from ${SPEC_FILE}: ${messageOf(error)}`,
    ];
  }
};

/** The generated files' text, by path, or why the spec doesn't compile. */
export type Compiled = Readonly<
  | { files: Readonly<{ module: string; json: string; fragments: string }> }
  | { problems: readonly string[] }
>;

/**
 * The spec's text compiled against its schema's, with the prose
 * fragments' text by name: the spec's module, its JSON copy and the
 * fragments' module, or every problem with any, each naming its file. The
 * spec is checked for consistency only once its schema holds, and the
 * fragments against the spec only once it's consistent.
 */
export const compiled = (
  specText: string,
  schemaText: string,
  fragments: Readonly<Record<string, string>>,
): Compiled => {
  // The schema is read strictly, but for `required` naming keys of a map,
  // such as the lists the core reads by name, which strict mode wants
  // spelled out under `properties` too.
  const spec = strictlyRead(specText, schemaText, { strictRequired: false });
  const problems =
    "problems" in spec
      ? spec.problems.map(named)
      : consistencyProblems(spec.value);
  const all =
    problems.length === 0 && "value" in spec
      ? fragmentFileProblems(spec.value, fragments)
      : problems;

  return all.length > 0 || !("value" in spec)
    ? { problems: all }
    : {
        files: {
          module: moduleText(spec.value),
          json: jsonText(spec.value),
          fragments: fragmentsModuleText(fragments),
        },
      };
};

/** The paths whose `committed` text isn't what they compile to, in `compiled`'s order. */
export const staleOf = (
  compiledFiles: Readonly<Record<string, string>>,
  committed: Readonly<Record<string, string>>,
): readonly string[] =>
  Object.entries(compiledFiles)
    .filter(([path, text]) => committed[path] !== text)
    .map(([path]) => path);
