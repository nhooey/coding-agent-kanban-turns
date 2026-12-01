// The link targets that are no item, by the types the item model gives
// them: a target's type and parts, read by its type's form; a target built
// from the parts its source fills; the status a source's word reads as;
// each status's watch rule, and the relations the rules act through; the
// observation an adapter or a reader writes, the model's event that
// watches a target; and the event that records a question the harness
// asked and the user answered, born closed. All the code knows of what the
// model names: the sources, each a primitive an adapter or a reader knows,
// and the parts each fills.

import type { EventOf, ItemShape, Json, TargetStatus, TargetType } from "../../types/index.d.ts";
import {
  ANSWER_PAYLOAD,
  ANSWER_WORDS,
  CLOSED,
  EVIDENCE_ARG,
  ROLE,
  WATCH,
  closesItem,
  closingArg,
  creates,
  effectObjects,
  effectValues,
  hasEffect,
  isSession,
  mayHold,
  roleOf,
  whenOf,
} from "./item-model.ts";
import { firstLetters } from "./kinds.ts";

/** The argument type an event closes an item with an outcome by, and the one it gives an answer's payload by. */
const OUTCOME_ARG = "outcome";
const PAYLOAD_ARG = "payload";

/** The field types a recorded question's summary and response are of, and the fields the primitives read by name. */
const TEXT_FIELD = "text";
const RESPONSE_FIELD = "response";
const KIND_FIELD = "kind";
const OWNER_FIELD = "owner";

/** What parts a target's type from its parts. */
const SEPARATOR = ":";

/** What opens and closes a part of a form, `<id>`. */
const PART_OPEN = "<";
const PART_CLOSE = ">";

/** The argument types an observation names its target and its status by. */
export const TARGET_ARG = "target";
export const STATUS_ARG = "status";

/**
 * What reports a target's status, as an adapter or a reader knows it: the
 * harness's entities, read from its records or asked of the engine, and a
 * tracker's artefacts, asked of `gh`.
 */
export const SOURCE = {
  shell: "shell",
  workflow: "workflow",
  agent: "agent",
  monitor: "monitor",
  wakeup: "wakeup",
  session: "session",
  branch: "branch",
  task: "task",
  pullRequest: "pull-request",
  ciRun: "ci-run",
} as const;

/** The part a source that names one thing by its id fills. */
export const ID_PART = "id";

/** The parts each source fills: an id, or a repository's owner and name and a number. */
export const PARTS: Readonly<Record<string, readonly string[]>> = {
  [SOURCE.shell]: [ID_PART],
  [SOURCE.workflow]: [ID_PART],
  [SOURCE.agent]: [ID_PART],
  [SOURCE.monitor]: [ID_PART],
  [SOURCE.wakeup]: [ID_PART],
  [SOURCE.session]: [ID_PART],
  [SOURCE.branch]: [ID_PART],
  [SOURCE.task]: [ID_PART],
  [SOURCE.pullRequest]: ["owner", "repo", "number"],
  [SOURCE.ciRun]: ["owner", "repo", "run"],
};

/** The class of a target type no relation names: a record of the harness's, which no item links to. */
export const RECORD = "record";

/** One piece of a form: a run of literal characters, or a part by name. */
export type Token = Readonly<{ literal: string } | { part: string }>;

/**
 * A form's pieces in order, `github:<owner>/<repo>#<n>` as `github:`, the
 * part `owner`, `/`, the part `repo`, `#` and the part `n`, an empty
 * literal left out. Each `<` opens a part its next `>` closes.
 */
export const formTokens = (form: string): readonly Token[] => {
  const [head = "", ...rest] = form.split(PART_OPEN);

  return [
    { literal: head },
    ...rest.flatMap((piece): readonly Token[] => {
      const close = piece.indexOf(PART_CLOSE);

      return close < 0
        ? [{ literal: `${PART_OPEN}${piece}` }]
        : [{ part: piece.slice(0, close) }, { literal: piece.slice(close + PART_CLOSE.length) }];
    }),
  ].filter((token) => !("literal" in token) || token.literal !== "");
};

/** The parts a form names, in order. */
export const formParts = (form: string): readonly string[] =>
  formTokens(form).flatMap((token) => ("part" in token ? [token.part] : []));

/** A read of a target by its form so far: where it stands, and the parts read, or none where it can't be read. */
type Reading = Readonly<{ at: number; parts: Readonly<Record<string, string>> }> | undefined;

/**
 * The parts a target holds by a form, each a nonempty run up to the
 * literal after it, or to the target's end for the last; none where the
 * target isn't of the form: a literal missing, a part empty, or two parts
 * with no literal between them, which no reading parts.
 */
export const partsOf = (form: string, target: string): Readonly<Record<string, string>> | undefined => {
  const tokens = formTokens(form);
  const read = tokens.reduce<Reading>((sofar, token, n) => {
    const next = tokens[n + 1];
    const end =
      sofar === undefined || "literal" in token
        ? -1
        : next === undefined
          ? target.length
          : "literal" in next
            ? target.indexOf(next.literal, sofar.at)
            : -1;

    return sofar === undefined
      ? undefined
      : "literal" in token
        ? target.startsWith(token.literal, sofar.at)
          ? { at: sofar.at + token.literal.length, parts: sofar.parts }
          : undefined
        : end <= sofar.at
          ? undefined
          : { at: end, parts: { ...sofar.parts, [token.part]: target.slice(sofar.at, end) } };
  }, { at: 0, parts: {} });

  return read === undefined || read.at !== target.length ? undefined : read.parts;
};

/** The target a form names with `parts`, each part's value in its place. */
export const targetOf = (form: string, parts: Readonly<Record<string, string>>): string =>
  formTokens(form)
    .map((token) => ("literal" in token ? token.literal : (parts[token.part] ?? "")))
    .join("");

/** The type a target is of, by the name before its colon, where it fits that type's form; none for an item's or any other. */
export const typeOf = (model: ItemShape, target: string): string | undefined => {
  const at = target.indexOf(SEPARATOR);
  const name = at < 0 ? "" : target.slice(0, at);
  const type = Object.hasOwn(model.targets, name) ? model.targets[name] : undefined;

  return type === undefined || partsOf(type.form, target) === undefined ? undefined : name;
};

/** A target's type, as the model shapes it; none for a target of no type. */
export const targetType = (model: ItemShape, target: string): TargetType | undefined => {
  const name = typeOf(model, target);

  return name === undefined ? undefined : model.targets[name];
};

/** The names of the types a source reports, in the model's order: one, as the build step holds a model to, or none. */
export const typesOf = (model: ItemShape, source: string): readonly string[] =>
  Object.entries(model.targets)
    .filter(([, type]) => type.source === source)
    .map(([name]) => name);

/** The target the type a source reports names with `parts`; none where no type is reported by it. */
export const sourceTarget = (
  model: ItemShape,
  source: string,
  parts: Readonly<Record<string, string>>,
): string | undefined => {
  const [name] = typesOf(model, source);
  const type = name === undefined ? undefined : model.targets[name];

  return type === undefined ? undefined : targetOf(type.form, parts);
};

/** The targets among `targets` of a type a source reports, each once, sorted. */
export const sourcedBy = (model: ItemShape, source: string, targets: readonly string[]): readonly string[] =>
  [...new Set(targets)].filter((target) => targetType(model, target)?.source === source).toSorted();

/** The status a source's word reads as, for a target's type: the status that reads it, by its `reads` or its own name. */
export const statusOfWord = (type: TargetType, word: string): string | undefined =>
  Object.entries(type.statuses ?? {}).find(([name, status]) => (status.reads ?? [name]).includes(word))?.[0];

/** A status of a target's type, with its watch rule; none for a target of no type or a status its type doesn't hold. */
export const statusRule = (model: ItemShape, target: string, status: string): TargetStatus | undefined => {
  const statuses = targetType(model, target)?.statuses ?? {};

  return Object.hasOwn(statuses, status) ? statuses[status] : undefined;
};

/** Whether a status of a target's type is final: closed, so it stays once given but for a status that undoes it. */
export const isFinal = (model: ItemShape, target: string, status: string): boolean =>
  statusRule(model, target, status)?.category === CLOSED;

/** Whether `status`, reported after `undone`, undoes it, by `undone`'s `undone-by`: another status of the target's type that it names. */
export const undoes = (model: ItemShape, target: string, status: string, undone: string): boolean =>
  status !== undone &&
  statusRule(model, target, status) !== undefined &&
  (statusRule(model, target, undone)?.["undone-by"] ?? []).includes(status);

/** Whether a target that holds `now` keeps it once `status` is reported: `now` is final and `status` doesn't undo it. */
export const keeps = (model: ItemShape, target: string, now: string, status: string): boolean =>
  isFinal(model, target, now) && !undoes(model, target, status, now);

/** Where a status stands among its type's statuses, in the model's order; past them all for one its type doesn't hold. */
export const statusRank = (model: ItemShape, target: string, status: string): number => {
  const names = Object.keys(targetType(model, target)?.statuses ?? {});
  const at = names.indexOf(status);

  return at < 0 ? names.length : at;
};

/** The relations the derived fields read a link target's category through, `any-link`, which an unblocking status acts on. */
export const unblockedThrough = (model: ItemShape): readonly string[] =>
  Object.values(model.derived).flatMap((predicate) => {
    const rel = predicate["any-link"];

    return typeof rel === "string" ? [rel] : [];
  });

/**
 * Whether a target's type has a watch rule that acts on an item linking to
 * it by `rel`, of the preset `preset`: a status that resolves items of
 * that preset by `rel`, or one that unblocks, where the derived fields read
 * a target's category through `rel`.
 */
export const actsThrough = (model: ItemShape, target: string, rel: string, preset: string | undefined): boolean =>
  Object.values(targetType(model, target)?.statuses ?? {}).some(
    (status) =>
      (status.resolves?.rel === rel && status.resolves.preset === preset) ||
      (status.unblocks === true && unblockedThrough(model).includes(rel)),
  );

/**
 * The event that watches a target, by its verb and the names of its
 * arguments of the target and the status: the first that has the `watch`
 * effect and takes a target, on an item, never closing it itself.
 */
export type WatchRule = Readonly<{ verb: string; target: string; status?: string }>;

/** The model's watch rule; none where no event watches a target. */
export const watchRuleOf = (model: ItemShape): WatchRule | undefined =>
  Object.entries(model.events)
    .flatMap(([verb, rule]): readonly WatchRule[] => {
      const args = Object.entries(rule.args ?? {});
      const target = args.find(([, type]) => type === TARGET_ARG)?.[0];
      const status = args.find(([, type]) => type === STATUS_ARG)?.[0];

      return !hasEffect(rule, WATCH) || target === undefined || closesItem(rule) || effectObjects(rule).length > 0
        ? []
        : [{ verb, target, ...(status === undefined ? {} : { status }) }];
    })
    .at(0);

/**
 * Whether an event is a report on a link target, as the fold reads one:
 * on an item, creating none, with the `watch` effect and an argument of
 * the target type. Every such event is one, not only the watch rule's.
 */
export const isReport = (rule: ItemShape["events"][string]): boolean =>
  hasEffect(rule, WATCH) && Object.values(rule.args ?? {}).includes(TARGET_ARG) && !isSession(rule) && !creates(rule);

/** The event an observer resolves an item with, by its verb and the name of its argument of the outcome. */
export type ResolveRule = Readonly<{ verb: string; outcome: string }>;

/**
 * The event a watch rule resolves an item of the preset `preset` with
 * `outcome` by: the first on an item, creating none, that closes it with
 * an outcome argument and that the observer may fire with that outcome on
 * the preset's kind, which must hold it, by its condition and its role's;
 * none where no event lets the observer close an item so.
 */
export const resolveRuleOf = (model: ItemShape, outcome: string, preset: string): ResolveRule | undefined => {
  const kind = model.presets[preset]?.kind;
  const facts = { outcome, ...(kind === undefined ? {} : { kind }) };

  return kind === undefined || !(model.kinds[kind]?.outcomes ?? []).includes(outcome)
    ? undefined
    : Object.entries(model.events)
        .flatMap(([verb, rule]): readonly ResolveRule[] => {
          const arg = closingArg(rule);

          return arg === undefined ||
            isSession(rule) ||
            creates(rule) ||
            rule.args?.[arg] !== OUTCOME_ARG ||
            !mayHold(rule.when, facts) ||
            !rule.by.some((entry) => roleOf(entry) === ROLE.observer && mayHold(whenOf(entry), facts))
            ? []
            : [{ verb, outcome: arg }];
        })
        .at(0);
};

/** An observation as a source reports it: the target, the status where it gives one, the observer, the turn, when, and the record. */
export type Observed = Readonly<{
  target: string;
  status?: string;
  by: string;
  in: string;
  at?: string;
  evidence?: string;
}>;

/** The event an observation is, by the model's watch rule; none where the model has none. */
export const observation = (model: ItemShape, observed: Observed): EventOf | undefined => {
  const rule = watchRuleOf(model);

  return rule === undefined
    ? undefined
    : {
        verb: rule.verb,
        by: observed.by,
        in: observed.in,
        ...(observed.at === undefined ? {} : { at: observed.at }),
        args: {
          [rule.target]: observed.target,
          ...(observed.status === undefined || rule.status === undefined ? {} : { [rule.status]: observed.status }),
        },
        ...(observed.evidence === undefined ? {} : { evidence: observed.evidence }),
      };
};

/** The observer an observation's source is, `external:<source>`, in the model's observer class. */
export const observerOf = (model: ItemShape, source: string): string => `${model.observer}${SEPARATOR}${source}`;

/** The first field of a type, by the model's order. */
const fieldOf = (model: ItemShape, type: string): string | undefined =>
  Object.entries(model.fields).find(([, of]) => of === type)?.[0];

/** The first argument of a type an event takes, by name. */
const argOf = (args: Readonly<Record<string, string>> | undefined, type: string): string | undefined =>
  Object.entries(args ?? {}).find(([, of]) => of === type)?.[0];

/**
 * The event that records a question already answered, as the harness asks
 * one and the user answers it in its picker: by its verb, the kind it
 * raises, the names of its arguments of a payload and of evidence, and the
 * fields it fills. The first event that creates an item into a closed
 * state, closing it with an outcome whose payload is an answer, that only
 * an actor of the observer class may fire, on a kind whose words are an
 * answer; none where the model has none.
 */
export type RecordRule = Readonly<{
  verb: string;
  kind: string;
  payload: string;
  cites: string | undefined;
  summary: string;
  response: string;
}>;

/** The model's rule for a question already answered; none where it has none. */
export const recordRuleOf = (model: ItemShape): RecordRule | undefined => {
  const summary = fieldOf(model, TEXT_FIELD);
  const response = fieldOf(model, RESPONSE_FIELD);

  return Object.entries(model.events)
    .flatMap(([verb, rule]): readonly RecordRule[] => {
      const outcome = effectValues(rule, "close")[0];
      const payload = argOf(rule.args, PAYLOAD_ARG);
      const kind = Object.entries(model.kinds).find(
        ([name, shape]) =>
          shape.words === ANSWER_WORDS && outcome !== undefined && shape.outcomes.includes(outcome) && mayHold(rule.when, { kind: name }),
      )?.[0];
      const onlyObserved =
        rule.by.length > 0 &&
        rule.by.every((entry) => {
          const actors = whenOf(entry)?.actor ?? [];

          return actors.length > 0 && actors.every((actor) => actor === model.observer);
        });

      return !creates(rule) ||
        rule.to === undefined ||
        model.states[rule.to]?.category !== CLOSED ||
        outcome === undefined ||
        model.outcomes[outcome]?.payload !== ANSWER_PAYLOAD ||
        payload === undefined ||
        kind === undefined ||
        summary === undefined ||
        response === undefined ||
        !onlyObserved
        ? []
        : [{ verb, kind, payload, cites: argOf(rule.args, EVIDENCE_ARG), summary, response }];
    })
    .at(0);
};

/** A question the harness asked and the user answered, as an adapter reads it: what was asked, the options, the answer's words, and the record. */
export type Answered = Readonly<{
  question: string;
  options: readonly string[];
  picks: string;
  answer: string;
  by: string;
  in: string;
  at?: string;
  evidence?: string;
}>;

/** The range an option's letter is in, as the reference grammar's `letters` give it: its first and its last. */
export type Letters = Readonly<{ first: string; last: string }>;

/**
 * The event that records an answered question, by the model's rule: the
 * item of the rule's kind, owned by the user, its summary what was asked,
 * its options lettered in order from `letters`' first, and the answer as
 * words; none where the model has no such rule, or the question has more
 * options than `letters` holds.
 */
export const answeredQuestion = (model: ItemShape, answered: Answered, letters: Letters): EventOf | undefined => {
  const rule = recordRuleOf(model);
  const span = letters.last.charCodeAt(0) - letters.first.charCodeAt(0) + 1;
  const lettered = firstLetters(letters.first, Math.min(answered.options.length, Math.max(span, 0)));
  const options = answered.options.map((name, n): Json => ({ letter: lettered[n] ?? "", name }));

  return rule === undefined || answered.options.length > span
    ? undefined
    : {
        verb: rule.verb,
        by: answered.by,
        in: answered.in,
        ...(answered.at === undefined ? {} : { at: answered.at }),
        args: {
          [KIND_FIELD]: rule.kind,
          [OWNER_FIELD]: model.person,
          [rule.summary]: answered.question,
          ...(answered.options.length === 0 ? {} : { [rule.response]: { picks: answered.picks, options } }),
          [rule.payload]: { words: answered.answer },
        },
        ...(answered.evidence === undefined ? {} : { evidence: answered.evidence }),
      };
};
