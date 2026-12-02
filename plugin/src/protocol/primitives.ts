// The item model's primitive types, which the spec's schema closes as
// enums: the types an event's arguments, an item's fields and an
// outcome's payload are given as. The spec names everything else; these
// names are the ones the code reads the spec's sections by.

import { LINK, NOTE, OPTIONS, effectValues, setFields } from "./item-model.ts";
import { STATUS_ARG, TARGET_ARG } from "./targets.ts";
import type { EventRule, ItemShape } from "../../types/index.d.ts";

/**
 * The argument types: what an outcome, a payload, an actor, some items, a
 * link, words, an item field's text, a response's options, the letter of
 * one of them, which the `options` effect makes the response's default,
 * and evidence are given as, and a link target that's no item and its
 * status, which an observation reports.
 */
export const ARG = {
  outcome: "outcome",
  payload: "payload",
  actor: "actor",
  items: "items",
  link: "link",
  words: "words",
  text: "text",
  options: "options",
  letter: "letter",
  evidence: "evidence",
  target: TARGET_ARG,
  status: STATUS_ARG,
} as const;

/** The field types: the schema's, which the fold reads a field by where the spec may name it otherwise. */
export const FIELD_TYPE = {
  id: "id",
  kind: "kind",
  preset: "preset",
  text: "text",
  actor: "actor",
  turn: "turn",
  state: "state",
  resolution: "resolution",
  response: "response",
  links: "links",
} as const;

/** The field types the fold sets itself, which no event's arguments give: an item's id, state and resolution. */
export const FOLD_SET: readonly string[] = [FIELD_TYPE.id, FIELD_TYPE.state, FIELD_TYPE.resolution];

/** The fields the fold sets by name: who raised an item and in which turn. */
export const RAISED = ["raised-by", "raised-in"] as const;

/** The payload types: none, an answer, text, a link's target and an item. */
export const PAYLOAD = { none: "none", answer: "answer", text: "text", link: "link", item: "item" } as const;

/**
 * The primitive effects that act only through an argument, by the types
 * of the arguments each acts through: `note`, its words, `link`, its
 * link, and `options`, its options or its default's letter, either of
 * which is a change alone.
 */
export const ARG_BORNE: Readonly<Record<string, readonly string[]>> = {
  [NOTE]: [ARG.words],
  [LINK]: [ARG.link],
  [OPTIONS]: [ARG.options, ARG.letter],
};

/**
 * The arguments an event of the rule must give, by name, read from its
 * effects: the one a `set` sets, but an optional one, the one a
 * `close-with` closes the item with, and, where every effect acts only
 * through an argument, as a `note` or a `link` alone does, the argument
 * each acts through where the rule gives it one alone; an effect the rule
 * gives two arguments to act through, as `options` with its options and
 * a letter, needs one of them, none in particular, which `mustChange`
 * holds. The fold refuses an event without them as `payload`.
 */
export const requiredArgs = (rule: EventRule): readonly string[] => {
  const effects = rule.effects ?? [];
  const borne = effects.every((effect) => typeof effect === "string" && ARG_BORNE[effect] !== undefined);
  const bearers = (effect: string): readonly string[] =>
    Object.entries(rule.args ?? {}).flatMap(([name, type]) => ((ARG_BORNE[effect] ?? []).includes(type) ? [name] : []));
  const named = [
    ...setFields(rule, false),
    ...effectValues(rule, "close-with"),
    ...(effects.length > 0 && borne
      ? effects.flatMap((effect) => ((names) => (names.length === 1 ? names : []))(typeof effect === "string" ? bearers(effect) : []))
      : []),
  ];

  return [...new Set(named)].filter((name) => rule.args !== undefined && Object.hasOwn(rule.args, name));
};

/** The name of the model's field of `type`, the first it gives; none where it gives no field of the type. */
export const fieldOfType = (model: ItemShape, type: string): string | undefined =>
  Object.entries(model.fields).find(([, of]) => of === type)?.[0];

/** The preset an item, or a raise's arguments, name, by the model's field of the preset type; none where they name none. */
export const presetOf = (model: ItemShape, fields: Readonly<Record<string, unknown>>): string | undefined => {
  const field = fieldOfType(model, FIELD_TYPE.preset);
  const preset = field === undefined || !Object.hasOwn(fields, field) ? undefined : fields[field];

  return typeof preset === "string" ? preset : undefined;
};
