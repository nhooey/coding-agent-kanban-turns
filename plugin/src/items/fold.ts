// The one transition function over a session's items, and the fold of the
// log with it. `step` judges one entry by the spec's transition table: it
// reads each guard, argument and effect from the item model it's given and
// interprets the primitives, comparing a name only with another name the
// model gives; an event the table refuses changes nothing and is listed
// with why; the person's words about an item are decided into the event
// the item's kind says they are, then judged alike; a report on a link
// target, an observation, is judged on each item that links to the target,
// and its status's watch rule, the spec's, may then resolve the item.
// `fold` steps the log from no items, `foldOnto` from a board already
// folded, `foldStatuses` steps the statuses read live onto one as
// observations, and `project` steps the pending events onto one, so a
// queued answer and a sent one are judged alike.

import {
  CLOSED,
  FIELD,
  KEEP,
  LINK,
  OPEN,
  OPTIONS,
  WATCH,
  allowedBy,
  classOf,
  closingArg,
  creates,
  effectValues,
  eventOfWords,
  givesEvidence,
  guardRefusal,
  hasEffect,
  isSession,
  mayLink,
  mustChange,
  ruleOf,
  someRole,
} from "../protocol/item-model.ts";
import type { SpecItem } from "../protocol/item-model.ts";
import { actsThrough, isReport, observation, resolveRuleOf, statusRule, targetType } from "../protocol/targets.ts";
import type {
  Effect,
  EventOf,
  EventRule,
  ItemOf,
  ItemShape,
  ItemWords,
  Json,
  Link,
  Payload,
  Predicate,
  Resolution,
  Response,
  StatusRead,
  TargetStatus,
  Turn,
} from "../../types/index.d.ts";
import { rolesOf, sessionRolesOf } from "./actors.ts";
import {
  acceptedCount,
  boardAccepted,
  boardItems,
  emptyBoard,
  hasActed,
  hasLinkers,
  isTurnEnd,
  isWords,
  itemAt,
  itemCount,
  itemlessIn,
  linkersOf,
  watchClosedOf,
  withAccepted,
  withActed,
  withItem,
  withRefused,
  withWatchClosed,
  withoutActed,
} from "./board.ts";
import type { Board, Context, Entry, Reason, StatusIndex, TurnEnd } from "./board.ts";
import { sameJson } from "../json/fields.ts";
import { closesCycle, closingRelations, headOf, itemOfTarget, itemTarget } from "./links.ts";
import type { Added } from "./links.ts";
import { brokenBy, categoryOf, holds, touchedSince } from "./predicates.ts";
import { knownIn, statusIn, undoneIn, withReport } from "./statuses.ts";
import { ARG, ARG_BORNE, FIELD_TYPE, FOLD_SET, PAYLOAD, RAISED, fieldOfType, presetOf } from "../protocol/primitives.ts";
import {
  answerFault,
  answerReadingOf,
  editedResponse,
  isArg,
  isFieldValue,
  isPayload,
  isSameOptions,
  isSameResponse,
  namedIds,
} from "./shapes.ts";
import type { LinkArg } from "./shapes.ts";

// The fold works on any model, by the shape alone; the exported functions
// type what it gives by the model they're handed, whose names are the only
// ones it writes.
type L = ItemShape;
type LItem = ItemOf<L>;
type LEvent = EventOf<L>;
type LBoard = Board<L>;

/** An item while an event changes it: any state, and a resolution or none, until `settled` holds it to its category. */
type Draft = Readonly<{
  id: number;
  kind: string;
  "raised-by": string;
  "raised-in": string;
  owner: string;
  response?: Response;
  links: readonly Link<L>[];
  state: string;
  resolution?: Resolution<L>;
}>;

/** Why an event is refused, with a superseded question's head, or the item a link may not be added to, where there's one. */
type Refused = Readonly<{ reason: Reason; head?: number; target?: number }>;

/** An event's judgement: the board with the items after it, with the one it created or acted on and every item it named or changed; or why it's refused. */
type Verdict = Readonly<{ board: LBoard; item?: number; names: readonly number[] }> | Refused;

/** Whether a judgement, or the board a step works on, is a refusal. */
const isRefused = (value: Verdict | LBoard): value is Refused => "reason" in value;

/** What an event's effects leave: the item it acts on, the board with the other items, the links it added to its item, and those it added to others. */
type Worked = Readonly<{ draft: Draft; board: LBoard; added: readonly Link<L>[]; others: readonly Added[] }>;

/** A refusal, with the head of a superseded question, or the item a link may not be added to, where there's one. */
const refusal = (reason: Reason, head?: number, target?: number): Refused => ({
  reason,
  ...(head === undefined ? {} : { head }),
  ...(target === undefined ? {} : { target }),
});

/** A draft as an item, held to its state's category: closed with a resolution, open without one; undefined where it's neither. */
const settled = (model: L, draft: Draft): LItem | undefined => {
  const { resolution, ...rest } = draft;

  return categoryOf(model, draft.state) === CLOSED
    ? resolution === undefined
      ? undefined
      : { ...rest, resolution }
    : resolution === undefined
      ? rest
      : undefined;
};

/** An event's arguments, none where it gives none. */
const argsOf = (event: LEvent): Readonly<Record<string, Json>> => event.args ?? {};

/** The first argument an event gives of `type`, by its rule's types. */
const argOfType = (rule: EventRule, event: LEvent, type: string): Json | undefined =>
  Object.entries(rule.args ?? {})
    .filter(([, of]) => of === type)
    .map(([name]) => argsOf(event)[name])
    .find((value) => value !== undefined);

/** Whether a rule takes an argument of `type`. */
const takes = (rule: EventRule, type: string): boolean => Object.values(rule.args ?? {}).includes(type);

/** The type of the argument a rule takes by `name`, by its own arguments alone; none for a name it doesn't take, `constructor` among them. */
const argType = (rule: EventRule, name: string): string | undefined =>
  rule.args !== undefined && Object.hasOwn(rule.args, name) ? rule.args[name] : undefined;

/**
 * Why an event's arguments are refused, none where they aren't: an
 * argument its rule doesn't take, unless `fields` names it; an outcome the
 * model doesn't name; an argument of another type out of its shape; an
 * item no raise has taken, by its id or a link's target; or none of the
 * arguments an event needs whose every effect acts through one, a `note`
 * with no words, a `link` with no link or `options` with neither options
 * nor a default's letter, which would change nothing.
 */
const argsRefusal = (
  model: L,
  rule: EventRule,
  event: LEvent,
  count: number,
  fields: readonly string[],
): Reason | undefined => {
  const given = Object.entries(argsOf(event)).map(([name, value]) => [name, value, argType(rule, name)] as const);
  const effects = rule.effects ?? [];
  const isIdle =
    effects.length > 0 &&
    effects.every((effect) => typeof effect === "string" && ARG_BORNE[effect] !== undefined) &&
    effects.every((effect) => (ARG_BORNE[effect as string] ?? []).every((type) => argOfType(rule, event, type) === undefined));

  return given.some(([name, , type]) => type === undefined && !fields.includes(name))
    ? "payload"
    : given.some(
          ([, value, type]) =>
            type === ARG.outcome && !(typeof value === "string" && Object.hasOwn(model.outcomes, value)),
        )
      ? "outcome"
      : given.some(([, value, type]) => type !== undefined && !isArg(model, type, value))
        ? "payload"
        : given.some(([, value, type]) => namedIds(type ?? "", value).some((id) => id > count))
          ? "item"
          : isIdle
            ? "payload"
            : undefined;
};

/** The ids an event's arguments name, through its rule's types. */
const argIds = (rule: EventRule, event: LEvent): readonly number[] =>
  Object.entries(argsOf(event)).flatMap(([name, value]) => namedIds(argType(rule, name) ?? "", value));

/** The ids of the items links name. */
const linkIds = (links: readonly Link<L>[]): readonly number[] =>
  links.flatMap((link) => {
    const id = itemOfTarget(link.to);

    return id === undefined ? [] : [id];
  });

/** The record a resolution cites: the event's argument of evidence, else the record the event is read from. */
const citedBy = (rule: EventRule, event: LEvent): string | undefined => {
  const cites = argOfType(rule, event, ARG.evidence);

  return typeof cites === "string" ? cites : event.evidence;
};

/** A resolution with `outcome` and `payload`, by the event's actor, in its turn, citing `cited`. */
const resolutionOf = (
  outcome: string,
  payload: Payload | undefined,
  event: LEvent,
  cited: string | undefined,
): Resolution<L> => ({
  outcome,
  ...(payload === undefined ? {} : { payload }),
  by: event.by,
  in: event.in,
  ...(cited === undefined ? {} : { evidence: cited }),
});

/**
 * The payload an event closes an item with as `outcome`, or why it can't:
 * its argument of the payload type, where it gives one and it fits the
 * outcome's payload; none, for an outcome whose payload is none; and, for
 * a rule that takes no payload argument, closing with a fixed outcome as
 * `assume` does, the response's default as its answer. Refused otherwise:
 * as `option` or `picks` where an answer gives letters the question can't
 * take, and as `payload` for any other, a rule that takes a payload and
 * gives none taking no default.
 */
const payloadFor = (
  model: L,
  rule: EventRule,
  event: LEvent,
  outcome: string,
  draft: Draft,
  count: number,
): Readonly<{ payload?: Payload }> | Reason => {
  const type = model.outcomes[outcome]?.payload ?? "";
  const given = argOfType(rule, event, ARG.payload);
  const byDefault = draft.response?.default;

  return given !== undefined
    ? isPayload(type, given, draft.response, count)
      ? { payload: given as Payload }
      : ((type === PAYLOAD.answer ? answerFault(given, draft.response) : undefined) ?? "payload")
    : isPayload(type, undefined, draft.response, count)
      ? {}
      : !takes(rule, ARG.payload) &&
          byDefault !== undefined &&
          isPayload(type, { letters: [byDefault] }, draft.response, count)
        ? { payload: { letters: [byDefault] } }
        : "payload";
};

/**
 * A link added to a draft, or, with `remove`, taken off it; refused as
 * `payload` where it would change nothing, adding a link the draft holds
 * or taking off one it doesn't, and where it takes off a link of a
 * relation that closes its target, which the removal can't open again, so
 * the target would stay closed with no link to stand for it.
 */
const linked = (
  model: L,
  draft: Draft,
  link: LinkArg,
): Readonly<{ draft: Draft; added: readonly Link<L>[] }> | Reason => {
  const has = draft.links.some((each) => each.rel === link.rel && each.to === link.to);
  const plain = { rel: link.rel, to: link.to };

  return has !== (link.remove === true) || (link.remove === true && model.relations[link.rel]?.closes !== undefined)
    ? "payload"
    : link.remove === true
      ? {
          draft: { ...draft, links: draft.links.filter((each) => !(each.rel === link.rel && each.to === link.to)) },
          added: [],
        }
      : { draft: { ...draft, links: [...draft.links, plain] }, added: [plain] };
};

/** The items an argument names, each on the board given a link of `rel` to the item `to`, once, and each link added. */
const linkedFrom = (worked: Worked, ids: readonly number[], rel: string, to: number): Worked =>
  [...new Set(ids)].reduce((sofar, id) => {
    const item = itemAt(sofar.board, id);
    const link = { rel, to: itemTarget(to) };

    return item === undefined || item.links.some((each) => each.rel === rel && each.to === link.to)
      ? sofar
      : {
          ...sofar,
          board: withItem(sofar.board, { ...item, links: [...item.links, link] }),
          others: [...sofar.others, { from: id, link }],
        };
  }, worked);

/**
 * The `options` effect applied: the response given the options the
 * event's argument of the type `options` holds, each letter they leave
 * out retired, and the default its argument of the type `letter` names,
 * each where it gives it; refused as `payload` where they can't be its
 * options and default, as `editedResponse` says, so no letter names two
 * options and the default is always one of them.
 */
const appliedOptions = (rule: EventRule, event: LEvent, worked: Worked): Worked | Reason => {
  const given = argOfType(rule, event, ARG.options);
  const chosen = argOfType(rule, event, ARG.letter);
  const response =
    given === undefined && chosen === undefined ? undefined : editedResponse(worked.draft.response, given, chosen);

  return given === undefined && chosen === undefined
    ? worked
    : response === undefined
      ? "payload"
      : { ...worked, draft: { ...worked.draft, response } };
};

/**
 * A primitive effect applied: `link` adds or takes off the link its
 * argument names, or is refused where that would change nothing or take
 * off a closing link; `options` gives the response options, as
 * `appliedOptions` says; `create` is the raise's own; and `note`, `keep`
 * and `watch` change no item, the accepted event itself being what an
 * item's notes, a reassess and a watch read.
 */
const appliedPrimitive = (model: L, rule: EventRule, event: LEvent, worked: Worked, effect: string): Worked | Reason => {
  const link = argOfType(rule, event, ARG.link);
  const next = effect === LINK && link !== undefined ? linked(model, worked.draft, link as LinkArg) : undefined;

  return effect === OPTIONS
    ? appliedOptions(rule, event, worked)
    : next === undefined
      ? worked
      : typeof next === "string"
        ? next
        : { ...worked, draft: next.draft, added: [...worked.added, ...next.added] };
};

/** A draft without one of its fields. */
const without = (draft: Draft, field: string): Draft =>
  Object.fromEntries(Object.entries(draft).filter(([name]) => name !== field)) as unknown as Draft;

/** A draft with the links of `rel` to each item `ids` names, once each, and the links it added. */
const linkedTo = (worked: Worked, ids: readonly number[], rel: string): Worked => {
  const links = ids
    .map((id) => ({ rel, to: itemTarget(id) }))
    .filter(
      (link, n, all) =>
        !worked.draft.links.some((each) => each.rel === rel && each.to === link.to) &&
        all.findIndex((each) => each.to === link.to) === n,
    );

  return {
    ...worked,
    draft: { ...worked.draft, links: [...worked.draft.links, ...links] },
    added: [...worked.added, ...links],
  };
};

/** A closing effect applied: the item closed with its outcome, fixed or an argument's, and its payload, or why it can't be. */
const appliedClose = (
  model: L,
  rule: EventRule,
  event: LEvent,
  count: number,
  worked: Worked,
  outcome: Json | undefined,
): Worked | Reason => {
  const payload = typeof outcome === "string" ? payloadFor(model, rule, event, outcome, worked.draft, count) : "payload";

  return typeof payload === "string"
    ? payload
    : typeof outcome !== "string"
      ? "payload"
      : {
          ...worked,
          draft: { ...worked.draft, resolution: resolutionOf(outcome, payload.payload, event, citedBy(rule, event)) },
        };
};

/**
 * An effect that acts on something named applied: `set` a field from the
 * argument of its name, or, `optional`, leave it as it is where the
 * argument isn't given, `unset` one, `link-to` the items an argument
 * names, `link-from` them, and `close` or `close-with` the item; or why it
 * can't be.
 */
const appliedNamed = (
  model: L,
  rule: EventRule,
  event: LEvent,
  count: number,
  worked: Worked,
  effect: Exclude<Effect, string>,
): Worked | Reason => {
  const args = argsOf(event);
  const set = effect.set;
  const value = set === undefined ? undefined : args[set];
  const ids = namedIds(ARG.items, args[effect["link-to"] ?? effect["link-from"] ?? ""]);

  return set !== undefined
    ? value === undefined && effect.optional === true
      ? worked
      : value === undefined || !isFieldValue(model, model.fields[set] ?? "", value)
        ? "payload"
        : { ...worked, draft: { ...worked.draft, [set]: value } }
    : effect.unset !== undefined
      ? { ...worked, draft: without(worked.draft, effect.unset) }
      : effect["link-to"] !== undefined && effect.rel !== undefined
        ? linkedTo(worked, ids, effect.rel)
        : effect["link-from"] !== undefined && effect.rel !== undefined
          ? linkedFrom(worked, ids, effect.rel, worked.draft.id)
          : appliedClose(model, rule, event, count, worked, effect.close ?? args[effect["close-with"] ?? ""]);
};

/** One effect applied to what an event has worked so far, or why it can't be. */
const applied = (
  model: L,
  rule: EventRule,
  event: LEvent,
  count: number,
  worked: Worked,
  effect: Effect,
): Worked | Reason =>
  typeof effect === "string"
    ? appliedPrimitive(model, rule, event, worked, effect)
    : appliedNamed(model, rule, event, count, worked, effect);

/** Every effect of an event but `create`, applied in order, or why one can't be. */
const worked = (model: L, rule: EventRule, event: LEvent, count: number, start: Worked): Worked | Reason =>
  (rule.effects ?? []).reduce<Worked | Reason>(
    (sofar, effect) => (typeof sofar === "string" ? sofar : applied(model, rule, event, count, sofar, effect)),
    start,
  );

/**
 * The items after the links a draft's event added: each item target an
 * item on the board, else refused as `item`; each item target one the
 * actor holds a role on that the link's relation lets add it, else `role`,
 * naming the target; and each target of a closing relation an earlier
 * item, else `item`, and an open one, else `state`, closed into the
 * relation's state with its outcome, the draft its payload. A raise's
 * links field and a link argument are judged alike. Only the draft's own
 * links are judged here: a link `link-from` gives another item isn't, and
 * a closing relation reached through it would go unchecked, which today's
 * spec can't produce, as no `link-from` effect names a relation that
 * closes its target.
 */
const closedBy = (
  model: L,
  board: LBoard,
  draft: Draft,
  added: readonly Link<L>[],
  event: LEvent,
): LBoard | Refused =>
  added.reduce<LBoard | Refused>((sofar, link) => {
    const closes = model.relations[link.rel]?.closes;
    const id = itemOfTarget(link.to);
    const target = isRefused(sofar) ? undefined : itemAt(sofar, id);
    const closed =
      target === undefined || closes === undefined
        ? undefined
        : settled(model, {
            ...target,
            state: closes.state,
            resolution: resolutionOf(closes.outcome, draft.id, event, event.evidence),
          });

    return isRefused(sofar)
      ? sofar
      : id !== undefined && target === undefined
        ? refusal("item")
        : target !== undefined && !mayLink(model, link.rel, rolesOf(model, target, event.by))
          ? refusal("role", undefined, target.id)
          : closes === undefined
            ? sofar
            : id === undefined || target === undefined || id >= draft.id
              ? refusal("item")
              : categoryOf(model, target.state) !== OPEN || closed === undefined
                ? refusal("state")
                : withItem(sofar, closed);
  }, board);

/** The draft moved by the rule: into its `to`, where it names one, else as it is. */
const moved = (rule: EventRule, draft: Draft): Draft => (rule.to === undefined ? draft : { ...draft, state: rule.to });

/** Whether an item carries what its preset requires of it: a link of a relation, an item linked to it by a relation of that inverse, or a field. */
const carries = (model: L, board: LBoard, item: LItem, name: string): boolean => {
  const inverse = Object.entries(model.relations).find(([, relation]) => relation.inverse === name)?.[0];

  return model.relations[name] !== undefined
    ? item.links.some((link) => link.rel === name)
    : inverse !== undefined
      ? hasLinkers(board, itemTarget(item.id), inverse)
      : (item as Readonly<Record<string, unknown>>)[name] !== undefined;
};

/** Whether an item carries what its preset requires, every one of a list or any one of an `any-of`. */
const meetsPreset = (model: L, board: LBoard, item: LItem): boolean => {
  const preset = presetOf(model, item);
  const requires = preset === undefined ? undefined : model.presets[preset]?.requires;

  return requires === undefined
    ? true
    : "any-of" in requires
      ? requires["any-of"].some((name) => carries(model, board, item, name))
      : requires.every((name) => carries(model, board, item, name));
};

/**
 * Whether the open items an event could leave without what their preset
 * requires still carry it: the item it acts on, whether it raises it,
 * opens it again or changes it, and, for each link the event took off it,
 * the item the link named. A closed item is never checked, but for one
 * the event creates closed, as a recorded question is, which the user's
 * reopen may open as it stands.
 */
const keepsPresets = (model: L, before: LBoard, after: LBoard, item: LItem): boolean => {
  const prior = itemAt(before, item.id);
  const removed = (prior?.links ?? []).filter(
    (link) => !item.links.some((each) => each.rel === link.rel && each.to === link.to),
  );
  const checked = [item.id, ...linkIds(removed)];

  return checked.every((id) => {
    const each = itemAt(after, id);

    return (
      each === undefined ||
      ((prior !== undefined || id !== item.id) && categoryOf(model, each.state) !== OPEN) ||
      meetsPreset(model, after, each)
    );
  });
};

/** The links, each relation and target once, a repeat read as the same link: the first of each, in order. */
const onceEach = (links: readonly Link<L>[]): readonly Link<L>[] =>
  links.filter((link, n) => links.findIndex((each) => each.rel === link.rel && each.to === link.to) === n);

/**
 * The item an event that creates one starts from, or why there's none: the
 * fields its arguments give by name, over its preset's defaults, the
 * preset's kind where it gives none, its next ordinal, its raiser and turn,
 * and no links but those it gives. Refused, `payload`, for a preset or
 * kind the model doesn't name, a kind other than its preset's, no owner, a
 * field out of its type's shape or one the fold sets itself.
 */
const raised = (model: L, rule: EventRule, event: LEvent, id: number): Draft | Reason => {
  const fieldArgs = Object.fromEntries(Object.entries(argsOf(event)).filter(([name]) => argType(rule, name) === undefined));
  const preset = presetOf(model, fieldArgs);
  const presetField = fieldOfType(model, FIELD_TYPE.preset);
  const shape = preset === undefined ? undefined : model.presets[preset];
  const merged: Readonly<Record<string, Json>> = {
    ...(shape?.defaults as Readonly<Record<string, Json>> | undefined),
    ...fieldArgs,
  };
  const kind = merged[FIELD.kind] ?? shape?.kind;
  const owner = merged[FIELD.owner];
  const fits = Object.entries(merged).every(([name, value]) => {
    const type = Object.hasOwn(model.fields, name) ? model.fields[name] : undefined;

    return (
      type !== undefined &&
      !(typeof type === "string" && FOLD_SET.includes(type)) &&
      !(RAISED as readonly string[]).includes(name) &&
      isFieldValue(model, type, value)
    );
  });

  return !fits ||
    (presetField !== undefined && fieldArgs[presetField] !== undefined && shape === undefined) ||
    typeof kind !== "string" ||
    !Object.hasOwn(model.kinds, kind) ||
    (shape !== undefined && kind !== shape.kind) ||
    typeof owner !== "string"
    ? "payload"
    : ({
        ...merged,
        id,
        kind,
        "raised-by": event.by,
        "raised-in": event.in,
        owner,
        state: rule.to ?? "",
        links: onceEach((merged[FIELD.links] as readonly Link<L>[] | undefined) ?? []),
      } as Draft);
};

/**
 * The person's event on an item with a response that a closing relation
 * superseded, which its verb can't fire from its state: applied to its
 * head where the head picks as it does and its options are its own,
 * letter for letter and word for word, else refused as `superseded` with
 * the head's id; and refused as `state`, with the head's id, where the
 * verb can't fire from the head's state either. Any other event applies
 * to the item it names.
 */
const redirected = (model: L, board: LBoard, rule: EventRule, event: LEvent, item: LItem): LItem | Refused => {
  const outcomes = closingRelations(model).flatMap((rel) => model.relations[rel]?.closes?.outcome ?? []);
  const head = headOf(model, board, item.id);
  const headItem = itemAt(board, head);

  return classOf(event.by) !== model.person ||
    item.response === undefined ||
    (rule.from ?? []).includes(item.state) ||
    !outcomes.includes(item.resolution?.outcome ?? "") ||
    headItem === undefined ||
    head === item.id
    ? item
    : headItem.response?.picks !== item.response.picks || !isSameOptions(headItem.response, item.response)
      ? refusal("superseded", head)
      : !(rule.from ?? []).includes(headItem.state)
        ? refusal("state", head)
        : headItem;
};

/** The sorted ids of every item among the lists, once. */
const idsOf = (...lists: readonly (readonly number[])[]): readonly number[] =>
  [...new Set(lists.flat())].toSorted((a, b) => a - b);

/**
 * Whether an event left its item as it was: each field the same, and its
 * response the same as `isSameResponse` reads it, so options that differ
 * only where nothing of them is drawn are no change, as they're no other
 * words for a letter.
 */
const unchanged = (item: LItem, before: Draft): boolean =>
  sameJson({ ...item, response: undefined }, { ...before, response: undefined }) &&
  isSameResponse(item.response, before.response);

/**
 * An event's effects worked on its draft, its state moved and held to its
 * category, the item it leaves changed, as `unchanged` reads it, where the
 * event must change it, as `mustChange` says, else refused as `payload`, the links it
 * added checked and the items they close closed,
 * the open items it could leave short of their preset's `requires` still
 * meeting it, no cycle through the links it added, to its item or to
 * others, and its item, as the event leaves it, breaking none of the
 * model's invariants, checked last, so every other refusal comes first:
 * the verdict, or why it's refused. A raise's own links field counts
 * among the links it adds. The items it names are every item it changed:
 * its own, those its arguments name and those its links target.
 */
const concluded = (
  model: L,
  board: LBoard,
  rule: EventRule,
  event: LEvent,
  draft: Draft,
  isNew: boolean,
): Verdict => {
  const count = itemCount(board);
  const done = worked(model, rule, event, count, { draft, board, added: isNew ? draft.links : [], others: [] });
  const item = typeof done === "string" ? undefined : settled(model, moved(rule, done.draft));
  const closed =
    typeof done === "string" || item === undefined
      ? undefined
      : closedBy(model, withItem(done.board, item), item, done.added, event);
  const added =
    typeof done === "string" || item === undefined
      ? []
      : [...done.added.map((link) => ({ from: item.id, link })), ...done.others.filter(({ from }) => from !== item.id)];
  const left = closed === undefined || isRefused(closed) || item === undefined ? undefined : itemAt(closed, item.id);
  const breaks =
    closed === undefined || isRefused(closed) || left === undefined
      ? undefined
      : (brokenBy(model, closed, left) as Reason | undefined);

  return typeof done === "string"
    ? refusal(done)
    : item === undefined || closed === undefined
      ? refusal("state")
      : !isNew && mustChange(rule) && unchanged(item, draft)
        ? refusal("payload")
        : isRefused(closed)
          ? closed
          : !keepsPresets(model, board, closed, item)
            ? refusal("payload")
            : closesCycle(model, closed, added)
              ? refusal("cycle")
              : breaks !== undefined
                ? refusal(breaks)
                : {
                    board: closed,
                    item: item.id,
                    names: idsOf([item.id], argIds(rule, event), linkIds(done.added)),
                  };
};

/**
 * The facts a firing gives its rule's conditions: the item's kind, the
 * actor's class, whether it cites evidence, whether the item's response has
 * a default, and the outcome it closes the item with, an argument's or a
 * fixed `close`'s.
 */
const factsOf = (rule: EventRule, event: LEvent, draft: Draft) => {
  const arg = closingArg(rule);
  const outcome = arg === undefined ? effectValues(rule, "close")[0] : argsOf(event)[arg];

  return {
    kind: draft.kind,
    actor: classOf(event.by),
    evidence: givesEvidence(rule, Object.keys(argsOf(event))),
    hasDefault: draft.response?.default !== undefined,
    ...(typeof outcome === "string" ? { outcome } : {}),
  };
};

/** A creating event's verdict: its item, if it can be raised, guarded by the roles its actor holds on it. */
const judgeRaise = (model: L, board: LBoard, rule: EventRule, event: LEvent): Verdict => {
  const draft = raised(model, rule, event, itemCount(board) + 1);
  const args = argsRefusal(model, rule, event, itemCount(board), Object.keys(model.fields));
  const roles = typeof draft === "string" ? [] : rolesOf(model, draft, event.by);

  return args !== undefined
    ? refusal(args)
    : typeof draft === "string"
      ? refusal(draft)
      : !(model.kinds[draft.kind]?.states ?? []).includes(draft.state)
        ? refusal("state")
        : !someRole(rule, roles)
          ? refusal("role")
          : !allowedBy(rule, roles, factsOf(rule, event, draft))
            ? refusal("condition")
            : concluded(model, board, rule, event, draft, true);
};

/**
 * Why an event on an item is refused, none where it isn't, in this order:
 * a state the verb doesn't fire from; its arguments; a closing outcome it
 * doesn't give; its roles and conditions, the observer's among them for
 * `target`, a report on what the item links to; then an outcome the
 * item's kind doesn't have.
 */
const itemRefusal = (
  model: L,
  board: LBoard,
  rule: EventRule,
  event: LEvent,
  item: LItem,
  target: string | undefined,
): Reason | undefined => {
  const facts = factsOf(rule, event, item);
  const guard = guardRefusal(model, event.verb, {
    state: item.state,
    kind: item.kind,
    roles: rolesOf(model, item, event.by, target),
    actor: facts.actor,
    args: Object.keys(argsOf(event)),
    hasDefault: facts.hasDefault,
    ...(facts.outcome === undefined ? {} : { outcome: facts.outcome }),
  });

  return guard === "state"
    ? guard
    : (argsRefusal(model, rule, event, itemCount(board), []) ??
        (closingArg(rule) !== undefined && facts.outcome === undefined
          ? "payload"
          : (guard ??
            (facts.outcome !== undefined && !(model.kinds[item.kind]?.outcomes ?? []).includes(facts.outcome)
              ? "outcome"
              : undefined))));
};

/**
 * An event on an item's verdict: its item found and, for the person's on a
 * superseded question, its head; then why it's refused, or its effects. A
 * refusal of an event redirected to the head names the head, whatever its
 * reason: the draft's writer reads it to take a reference back from the
 * head it was applied to, and a view may read it. `watched` is the link
 * target a report is on, whose observer may fire it.
 */
const judgeItem = (model: L, board: LBoard, rule: EventRule, event: LEvent, watched?: string): Verdict => {
  const found = itemAt(board, event.item);
  const target = found === undefined ? refusal("item") : redirected(model, board, rule, event, found);
  const reason = "reason" in target ? undefined : itemRefusal(model, board, rule, event, target, watched);
  const head = "reason" in target || target.id === event.item ? undefined : target.id;
  const verdict = "reason" in target ? target : reason === undefined ? concluded(model, board, rule, event, target, false) : refusal(reason);

  return "reason" in verdict && head !== undefined && verdict.head === undefined ? { ...verdict, head } : verdict;
};

/** A session event's verdict: the person's, by its roles and condition, naming the items its `covers` holds of as it lands. */
const judgeSession = (model: L, board: LBoard, rule: EventRule, event: LEvent, context: Context): Verdict => {
  const roles = sessionRolesOf(model, event.by);
  const args = argsRefusal(model, rule, event, itemCount(board), []);
  const covers = rule.covers;

  return args !== undefined
    ? refusal(args)
    : !someRole(rule, roles)
      ? refusal("role")
      : !allowedBy(rule, roles, { actor: classOf(event.by) })
        ? refusal("condition")
        : {
            board,
            names:
              covers === undefined
                ? []
                : coveredBy(model, board, covers, context),
          };
};

/** The items a session event's `covers` holds of: each item asked once, each test read from the board's indexes. */
const coveredBy = (model: L, board: LBoard, covers: Predicate, context: Context): readonly number[] =>
  boardItems(board)
    .filter((item) => holds(model, board, item, covers, context))
    .map((item) => item.id);

/** Whether a value names an actor of the model, as an event's `by` must. */
const isActorOf = (model: L, by: string): boolean => isArg(model, ARG.actor, by);

/** An event's verdict, by its rule: refused for a verb the table doesn't hold or an actor out of shape. */
const judged = (model: L, board: LBoard, event: LEvent, context: Context): Verdict => {
  const rule = ruleOf(model, event.verb);

  return rule === undefined
    ? refusal("verb")
    : !isActorOf(model, event.by)
      ? refusal("payload")
      : isSession(rule)
        ? judgeSession(model, board, rule, event, context)
        : creates(rule)
          ? judgeRaise(model, board, rule, event)
          : judgeItem(model, board, rule, event);
};

/**
 * A turn's end: with a final response, each item a session event of the
 * turn covers, still open, with no event since with the `keep` effect, is
 * moved into the event's `to` and closed with its outcome, the event's
 * actor and record its resolution's. With none, nothing changes. The
 * turn's session events are read from the board's index of the events on
 * no item, by turn, and only the items each names are looked at.
 */
const ended = (model: L, board: LBoard, end: TurnEnd): LBoard =>
  !end.answered
    ? board
    : itemlessIn(board, end.ended).reduce((sofar, { accepted, at }) => {
        const rule = model.events[accepted.event.verb];
        const outcome = rule === undefined ? undefined : effectValues(rule, "close")[0];
        const to = rule?.to;

        return rule === undefined || !isSession(rule) || outcome === undefined || to === undefined
          ? sofar
          : [...new Set(accepted.names)].reduce((items, id) => {
              const item = itemAt(items, id);
              const kind = item === undefined ? undefined : model.kinds[item.kind];
              const closed =
                item !== undefined &&
                categoryOf(model, item.state) === OPEN &&
                !touchedSince(model, board, item.id, at, KEEP) &&
                kind !== undefined &&
                kind.outcomes.includes(outcome) &&
                kind.states.includes(to)
                  ? settled(model, {
                      ...item,
                      state: to,
                      resolution: resolutionOf(outcome, undefined, accepted.event, accepted.event.evidence),
                    })
                  : undefined;

              return closed === undefined ? items : withItem(items, closed);
            }, sofar);
      }, board);

/** The board with an event's verdict: its items and the event accepted, or the event listed as refused with why. */
const recorded = (board: LBoard, event: LEvent, verdict: Verdict): LBoard =>
  isRefused(verdict)
    ? withRefused(board, { event, ...verdict })
    : withAccepted(verdict.board, {
        event,
        ...(verdict.item === undefined ? {} : { item: verdict.item }),
        names: verdict.names,
      });

/**
 * The person's words about an item stepped onto the board: decided by the
 * item's kind into the event they are, an answer's words read by
 * `answerReadingOf` the item's response, as letters where they're exactly
 * a pick and the item has options, and else as words, then judged as any
 * event is, a pick the item can't take refused as `option` or `picks`;
 * or refused as given, as `role` where their actor's class isn't the
 * person's, as `item` where the log hasn't raised the item, and as `verb`
 * where its kind's words decide no event.
 */
const said = (model: L, board: LBoard, words: ItemWords, context: Context): LBoard => {
  const person = classOf(words.by) === model.person;
  const item = itemAt(board, words.item);
  const event = !person || item === undefined ? undefined : eventOfWords(model, item.kind, words, answerReadingOf(item.response));
  const reason: Reason = !person ? "role" : item === undefined ? "item" : "verb";

  return event === undefined
    ? withRefused(board, { event: words, reason })
    : recorded(board, event, judged(model, board, event, context));
};

/**
 * The link target an event reports on: its argument of the target type,
 * where its rule is on an item, creates none and has the `watch` effect,
 * one that isn't text read as no target of any type, which its arguments'
 * check refuses; none for any other event.
 */
const watchedBy = (rule: EventRule | undefined, event: LEvent): string | undefined => {
  const target = rule === undefined ? undefined : argOfType(rule, event, ARG.target);

  return rule === undefined || !isReport(rule) || target === undefined
    ? undefined
    : typeof target === "string"
      ? target
      : "";
};

/** The status a report gives, by its argument of the status type; none where it gives none. */
const reportedStatus = (rule: EventRule, event: LEvent): string | undefined => {
  const status = argOfType(rule, event, ARG.status);

  return typeof status === "string" ? status : undefined;
};

/** What a report changes of the targets' statuses: the statuses once it's given, and whether its status is new to its target, so its watch rule acts. */
type Reported = Readonly<{ statuses: StatusIndex; isNew: boolean }>;

/** Whether an item links to `target` by a relation the target's watch rules act through, for the item's preset, so a report on the target watches it. */
const watches = (model: L, item: LItem, target: string): boolean =>
  item.links.some((link) => link.to === target && actsThrough(model, target, link.rel, presetOf(model, item)));

/** Whether a link target's type has a status that resolves items of the rule's preset through the rule's relation. */
const resolvesThrough = (model: L, target: string, resolves: Resolves): boolean =>
  Object.values(targetType(model, target)?.statuses ?? {}).some(
    (status) => status.resolves?.rel === resolves.rel && status.resolves.preset === resolves.preset,
  );

/**
 * Whether every link target an item links to by the watch rule's relation,
 * of a type with a status that resolves the item's preset through it, has
 * a status that resolves the item the same way, by the statuses as they
 * stand: the same relation, outcome and preset. A target of a type with
 * no such status, as a branch is to a review, is no part of it.
 */
const resolvesAll = (model: L, statuses: StatusIndex, item: LItem, resolves: Resolves): boolean =>
  item.links
    .filter((link) => link.rel === resolves.rel && itemOfTarget(link.to) === undefined && resolvesThrough(model, link.to, resolves))
    .every((link) => {
      const status = statusIn(statuses, link.to);
      const other = status === undefined ? undefined : statusRule(model, link.to, status)?.resolves;

      return other?.rel === resolves.rel && other.outcome === resolves.outcome && other.preset === resolves.preset;
    });

/** A watch rule's `resolves`, as the model writes it. */
type Resolves = NonNullable<TargetStatus["resolves"]>;

/**
 * The board after a report on `target` was accepted on the item `id`, and
 * its status's watch rule applied, once: where the status is new to the
 * target and resolves items of the item's preset that link to the target
 * by the rule's relation, as the item does, and every target it links to
 * by that relation has a status that resolves it the same way, the item is
 * resolved with the rule's outcome by the event the observer may close it
 * with, by the same actor, in the same turn, citing the same record, and
 * judged as any event is. A status acts on an item once for each target,
 * the item marked among the target's on the board's `acted` whether it
 * resolves the item or not: when it first reaches the target, or, known
 * already, when a link to the target by the rule's relation is added to
 * the item; given again, it resolves nothing, so an item the user opened
 * again stays open, until a status that undoes it comes, which takes the
 * target's marks off, so it acts again once reported again or once a link
 * is added. A resolve the table refuses, such as one on a question, which
 * only the person's text answers, is dropped, and the report stands
 * alone. A resolve accepted keeps, on the board, the state the item was in
 * and the resolution it gave, for a status that undoes this one.
 */
const resolvedBy = (
  model: L,
  board: LBoard,
  rule: EventRule,
  event: LEvent,
  id: number,
  target: string,
  report: Reported,
): LBoard => {
  const status = reportedStatus(rule, event);
  const resolves = status === undefined || !report.isNew ? undefined : statusRule(model, target, status)?.resolves;
  const item = itemAt(board, id);
  const resolver = resolves === undefined ? undefined : resolveRuleOf(model, resolves.outcome, resolves.preset);
  const resolverRule = resolver === undefined ? undefined : model.events[resolver.verb];
  const resolve: LEvent | undefined =
    resolves === undefined || resolver === undefined
      ? undefined
      : {
          verb: resolver.verb,
          by: event.by,
          in: event.in,
          ...(event.at === undefined ? {} : { at: event.at }),
          item: id,
          args: { [resolver.outcome]: resolves.outcome },
          ...(event.evidence === undefined ? {} : { evidence: event.evidence }),
        };
  const acts =
    resolves !== undefined &&
    item !== undefined &&
    presetOf(model, item) === resolves.preset &&
    item.links.some((link) => link.rel === resolves.rel && link.to === target);
  const marked = acts ? withActed(board, id, target) : board;
  const verdict =
    resolve === undefined ||
    resolves === undefined ||
    resolverRule === undefined ||
    item === undefined ||
    !acts ||
    !resolvesAll(model, report.statuses, item, resolves)
      ? undefined
      : judgeItem(model, marked, resolverRule, resolve, target);

  return resolve === undefined || verdict === undefined || item === undefined || isRefused(verdict)
    ? marked
    : watchClosedFrom(recorded(marked, resolve, verdict), item);
};

/** The board with how a watch rule closed `before`: the state it was in, and the resolution the board's item now holds; as it was where that holds none. */
const watchClosedFrom = (board: LBoard, before: LItem): LBoard => {
  const resolution = itemAt(board, before.id)?.resolution;

  return resolution === undefined ? board : withWatchClosed(board, before.id, { from: before.state, resolution });
};

/**
 * The board once the status `undone` of `target` is undone: each item of
 * its watch rule's preset that links to the target by the rule's relation,
 * whose resolution is still the one a watch rule gave it, with the rule's
 * outcome, opened again in the state the watch rule closed it from, with
 * no resolution. An item opened or closed again since, as by the person's
 * reopen or resolve, holds another resolution or none, and is left as it
 * is; an undone status with no watch rule opens nothing.
 */
const reopenedBy = (model: L, board: LBoard, target: string, undone: string): LBoard => {
  const resolves = statusRule(model, target, undone)?.resolves;

  return resolves === undefined
    ? board
    : linkersOf(board, target, resolves.rel).reduce((sofar, id) => {
        const item = itemAt(sofar, id);
        const closed = watchClosedOf(sofar, id);
        const opened =
          item?.resolution === undefined ||
          closed === undefined ||
          presetOf(model, item) !== resolves.preset ||
          item.resolution.outcome !== resolves.outcome ||
          !sameJson(item.resolution, closed.resolution)
            ? undefined
            : settled(model, { ...without(item, "resolution"), state: closed.from });

        return opened === undefined ? sofar : withItem(sofar, opened);
      }, board);
};

/** A report on `target` judged on the item `id`, recorded as given, and its watch rule applied where it's accepted. */
const reportedOn = (
  model: L,
  board: LBoard,
  rule: EventRule,
  event: LEvent,
  id: number,
  target: string,
  report: Reported,
): LBoard => {
  const verdict = judgeItem(model, board, rule, { ...event, item: id }, target);
  const after = recorded(board, event, verdict);

  return isRefused(verdict) ? after : resolvedBy(model, after, rule, event, id, target, report);
};

/**
 * Why a report is refused before any item is looked at, none where it
 * isn't: an actor out of shape; its arguments, a target of no type among
 * them; or a status its target's type doesn't hold, a type with no
 * statuses holding none.
 */
const reportRefusal = (model: L, board: LBoard, rule: EventRule, event: LEvent, target: string): Reason | undefined => {
  const status = reportedStatus(rule, event);

  return !isActorOf(model, event.by)
    ? "payload"
    : (argsRefusal(model, rule, event, itemCount(board), []) ??
        (status !== undefined && statusRule(model, target, status) === undefined ? "payload" : undefined));
};

/**
 * A report on a link target that names no item stepped onto the board:
 * judged on each item it watches, one in a state its verb fires from that
 * links to the target by a relation the target's watch rules act through,
 * in order, each verdict recorded, the watch rule applied to each
 * accepted; with none, accepted naming no item, its record kept as
 * evidence, where its actor is of the observer class, and refused as
 * `role` where it isn't. The items it may watch are read from the board's
 * index of the items linking to the target.
 */
const reported = (model: L, board: LBoard, rule: EventRule, event: LEvent, target: string, report: Reported): LBoard => {
  const watched = [...new Set(Object.keys(model.relations).flatMap((rel) => linkersOf(board, target, rel)))]
    .toSorted((one, other) => one - other)
    .filter((id) => {
      const item = itemAt(board, id);

      return item !== undefined && (rule.from ?? []).includes(item.state) && watches(model, item, target);
    });

  return watched.length === 0
    ? recorded(board, event, classOf(event.by) === model.observer ? { board, names: [] } : refusal("role"))
    : watched.reduce((sofar, id) => reportedOn(model, sofar, rule, event, id, target, report), board);
};

/**
 * The links the board's latest accepted event gave the item it acted on,
 * by the board before it: each the item didn't hold then, by its relation
 * and target.
 */
const linksAdded = (before: LBoard, after: LBoard): readonly Readonly<{ id: number; link: Link }>[] => {
  const id = acceptedCount(after) > acceptedCount(before) ? after.accepted.last()?.item : undefined;
  const was = itemAt(before, id);
  const now = itemAt(after, id);

  return id === undefined || now === undefined
    ? []
    : now.links
        .filter((link) => !(was?.links ?? []).some((old) => old.rel === link.rel && old.to === link.to))
        .map((link) => ({ id, link }));
};

/**
 * The board once each link just added applied what its target's status,
 * known already, does to the item, once: the report that gave the status
 * judged again as the item's own, in the turn and at the time of the event
 * that added the link, so a review raised about a pull request known
 * merged resolves as one raised before the merge would. Only a link by the
 * relation the status's watch rule resolves through applies it; a link to
 * an item, to a target with no status known, by another relation, or to a
 * target whose status has acted on the item already, as by a link since
 * removed, with no status that undoes it come since, applies nothing.
 */
const knownApplied = (model: L, board: LBoard, event: LEvent, added: readonly Readonly<{ id: number; link: Link }>[]): LBoard =>
  added.reduce((sofar, { id, link }) => {
    const status =
      itemOfTarget(link.to) === undefined && !hasActed(sofar, id, link.to)
        ? knownIn(sofar.statuses, link.to)
        : undefined;
    const known = status !== undefined && statusRule(model, link.to, status.status)?.resolves?.rel === link.rel ? status : undefined;
    const rule = known === undefined ? undefined : model.events[known.report.verb];
    const { at: _at, ...cited } = known?.report ?? { verb: "", by: "", in: "" };
    const report: LEvent = { ...cited, in: event.in, ...(event.at === undefined ? {} : { at: event.at }) };

    return known === undefined || rule === undefined
      ? sofar
      : resolvedBy(model, sofar, rule, report, id, link.to, { statuses: sofar.statuses, isNew: true });
  }, board);

/** An event that reports on no link target stepped onto the board: judged as the table judges it, and each link it adds applying its target's known status. */
const linkedStep = (model: L, board: LBoard, event: LEvent, context: Context): LBoard => {
  const after = recorded(board, event, judged(model, board, event, context));

  return knownApplied(model, after, event, linksAdded(board, after));
};

/**
 * An event stepped onto the board: a report on a link target refused as
 * given for what's wrong with it before any item, as `reportRefusal`
 * says, else judged on the item it names, or on each it watches, and its
 * status, once accepted, the target's on the board; and any other event
 * as the table judges it, each link it adds applying its target's known
 * status. A report whose status undoes the target's is judged on the
 * board with the items the undone status closed opened again, as
 * `reopenedBy` gives, and no item marked as acted on by the target's
 * status, of every item, so a later status acts again on each, by a report
 * or by a link added later, where it's accepted there; refused there, it's
 * judged on the board as it was, and undoes nothing.
 */
const eventStepped = (model: L, board: LBoard, event: LEvent, context: Context): LBoard => {
  const rule = ruleOf(model, event.verb);
  const target = watchedBy(rule, event);
  const reason = rule === undefined || target === undefined ? undefined : reportRefusal(model, board, rule, event, target);
  const status = rule === undefined ? undefined : reportedStatus(rule, event);
  const statuses =
    target === undefined || status === undefined ? board.statuses : withReport(model, board.statuses, target, status, event);
  const report = { statuses, isNew: statuses !== board.statuses };
  const undone =
    target === undefined || status === undefined || reason !== undefined ? undefined : undoneIn(model, board.statuses, target, status);
  const judgedOn = (from: LBoard): LBoard =>
    rule === undefined || target === undefined
      ? linkedStep(model, from, event, context)
      : reason !== undefined
        ? recorded(from, event, refusal(reason))
        : event.item === undefined
          ? reported(model, from, rule, event, target, report)
          : reportedOn(model, from, rule, event, event.item, target, report);
  const opened = target === undefined || undone === undefined ? board : withoutActed(reopenedBy(model, board, target, undone), target);
  const tried = judgedOn(opened);
  const after = opened === board || acceptedCount(tried) > acceptedCount(board) ? tried : judgedOn(board);

  return target !== undefined && acceptedCount(after) > acceptedCount(board) ? { ...after, statuses } : after;
};

/** One entry stepped onto the board, on the loose shape. */
const stepped = (model: L, board: LBoard, entry: Entry<L>, context: Context): LBoard =>
  isTurnEnd(entry)
    ? ended(model, board, entry)
    : isWords(entry)
      ? said(model, board, entry, context)
      : eventStepped(model, board, entry, context);

/**
 * The board after one entry of the log: an event the table accepts, with
 * the item it acted on and what it named, or one it refuses, listed with
 * why and the items left as they were; or a turn's end.
 */
export const step = <M extends ItemShape = SpecItem>(
  model: M,
  board: Board<M>,
  entry: Entry<M>,
  context: Context = {},
): Board<M> => stepped(model, board as unknown as LBoard, entry as Entry<L>, context) as unknown as Board<M>;

/** The board after a log's entries stepped onto `board`, in order. */
export const foldOnto = <M extends ItemShape = SpecItem>(
  model: M,
  board: Board<M>,
  log: readonly Entry<M>[],
  context: Context = {},
): Board<M> => log.reduce((sofar, entry) => step(model, sofar, entry, context), board);

/** The board a log folds to, from no items. */
export const fold = <M extends ItemShape = SpecItem>(
  model: M,
  log: readonly Entry<M>[],
  context: Context = {},
): Board<M> => foldOnto(model, emptyBoard<M>(), log, context);

/** The turn a log's entry is of: an event's or words' `in`, a turn's end's `ended`. */
const turnOfEntry = <M extends ItemShape>(entry: Entry<M>): string => (isTurnEnd(entry) ? entry.ended : entry.in);

/**
 * Where in a log a read is stepped in: after the entry at the place given,
 * -1 before the first. A read stamped with where the log stood goes right
 * after the last of the entries its stamp's turn held then, so an entry
 * that came after the read, such as the user's reopen sent while it ran,
 * stays after it; and nowhere where the log doesn't hold that turn, as a
 * read kept from another conversation, after a clear or a resume, stamps
 * one of that conversation's turns. A read with no stamp goes after its
 * turn's last entry, or after the whole log where it has no turn or the
 * log doesn't hold it.
 */
const placeOf = (
  firstOf: ReadonlyMap<string, number>,
  lastOf: ReadonlyMap<string, number>,
  length: number,
  read: Extract<StatusRead, { status: string }>,
): number | undefined => {
  const first = read.stood === undefined ? undefined : firstOf.get(read.stood.in);
  const last = read.stood === undefined ? undefined : lastOf.get(read.stood.in);

  return read.stood !== undefined
    ? first === undefined || last === undefined
      ? undefined
      : Math.min(first + Math.max(read.stood.held, 0) - 1, last)
    : read.in === undefined
      ? length - 1
      : (lastOf.get(read.in) ?? length - 1);
};

/**
 * The board a log folds to with the statuses read live, the fold's second
 * input, which no log keeps: each an observation by the observer that read
 * it, in the turn it was first read in, at the time it was read and citing
 * what it was read from, stepped in where the log stood when it was read,
 * as `placeOf` gives, and dropped where the log doesn't hold its stamp's
 * turn;
 * those of one place in the targets' order, so the same statuses give the
 * same board whatever order they came in. A status read live thus folds
 * as the same observation in the log would, and an item the user opens
 * again after the read stays open. A status no reader could read isn't
 * among them, and changes nothing.
 */
export const foldStatuses = <M extends ItemShape = SpecItem>(
  model: M,
  log: readonly Entry<M>[],
  known: ReadonlyMap<string, Extract<StatusRead, { status: string }>>,
  context: Context = {},
): Board<M> => {
  const turns = log.map((entry, at) => [turnOfEntry(entry), at] as const);
  const lastOf = new Map(turns);
  const firstOf = new Map(turns.toReversed());
  const placed = [...known.keys()]
    .toSorted()
    .flatMap((target) => {
      const read = known.get(target);
      const after = read === undefined ? undefined : placeOf(firstOf, lastOf, log.length, read);
      const event =
        read === undefined || after === undefined
          ? undefined
          : observation(model, {
              target,
              status: read.status,
              by: read.by,
              in: read.in ?? "",
              ...(read.at === undefined ? {} : { at: read.at }),
              ...(read.evidence === undefined ? {} : { evidence: read.evidence }),
            });

      return event === undefined || after === undefined ? [] : [{ after, event: event as EventOf<M> }];
    })
    .toSorted((one, other) => one.after - other.after);
  const starts = placed.flatMap((each, n) => (n === 0 || each.after !== placed[n - 1]?.after ? [n] : []));
  const byPlace = new Map(
    starts.map((start, run) => [placed[start]?.after ?? -1, placed.slice(start, starts[run + 1])] as const),
  );

  return fold(
    model,
    [
      ...(byPlace.get(-1) ?? []).map((each) => each.event),
      ...log.flatMap((entry, at) => [entry, ...(byPlace.get(at) ?? []).map((each) => each.event)]),
    ],
    context,
  );
};

/** The board as it will be once the pending events, and the person's pending words about items, are sent: each stepped onto the folded board, in order. */
export const project = <M extends ItemShape = SpecItem>(
  model: M,
  board: Board<M>,
  pending: readonly (EventOf<M> | ItemWords)[],
  context: Context = {},
): Board<M> => foldOnto(model, board, pending, context);

/** The items queued: each an accepted pending event, or the event pending words decide, names, sorted, once. */
export const queued = <M extends ItemShape = SpecItem>(
  model: M,
  board: Board<M>,
  pending: readonly (EventOf<M> | ItemWords)[],
  context: Context = {},
): readonly number[] =>
  idsOf(...boardAccepted(project(model, board, pending, context), acceptedCount(board)).map((accepted) => accepted.names));

/**
 * A session's log: each turn's events in turn order, each turn closed by
 * its end, with whether it ended with a final response, as `unanswered`
 * says, its absence a final response, but the turn that is `running`,
 * which hasn't ended. A turn's events, and the person's words about items
 * among them, are typed by no model, as read; the fold judges their names
 * by the one it's given, and decides the words' event at each step.
 */
export const logOf = (turns: readonly Turn[], running: string | undefined): readonly Entry<ItemShape>[] =>
  turns.flatMap((turn) => [
    ...(turn.events ?? []),
    ...(turn.id === running ? [] : [{ ended: turn.id, answered: turn.unanswered !== true }]),
  ]);

/**
 * The turn a status read once `turns` were read is in, the latest, and
 * where the log stood then, as `placeOf` steps the read in after: the
 * latest turn and its events, where it has any; else the turn before it,
 * its events and its end, which the log holds as the latest turn runs, as
 * it does while a tool is called; no stamp where no turn holds an entry;
 * none at all where no turn was read. Between turns the log holds the
 * latest turn's end too, which the read is then stepped in before.
 */
export const whereLogStood = (
  turns: readonly Turn[],
): Readonly<{ in: string; stood?: Readonly<{ in: string; held: number }> }> | undefined => {
  const latest = turns.at(-1);
  const before = turns.at(-2);
  const held = latest?.events?.length ?? 0;

  return latest === undefined
    ? undefined
    : held > 0
      ? { in: latest.id, stood: { in: latest.id, held } }
      : before === undefined
        ? { in: latest.id }
        : { in: latest.id, stood: { in: before.id, held: (before.events?.length ?? 0) + 1 } };
};
