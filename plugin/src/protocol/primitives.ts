// The item model's primitive types, which the spec's schema closes as
// enums: the types an event's arguments, an item's fields and an
// outcome's payload are given as. The spec names everything else; these
// names are the ones the code reads the spec's sections by.

import { STATUS_ARG, TARGET_ARG } from "./targets.ts";
import type { ItemShape } from "../../types/index.d.ts";

/**
 * The argument types: what an outcome, a payload, an actor, some items, a
 * link, words and evidence are given as, and a link target that's no item
 * and its status, which an observation reports.
 */
export const ARG = {
  outcome: "outcome",
  payload: "payload",
  actor: "actor",
  items: "items",
  link: "link",
  words: "words",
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

/** The name of the model's field of `type`, the first it gives; none where it gives no field of the type. */
export const fieldOfType = (model: ItemShape, type: string): string | undefined =>
  Object.entries(model.fields).find(([, of]) => of === type)?.[0];

/** The preset an item, or a raise's arguments, name, by the model's field of the preset type; none where they name none. */
export const presetOf = (model: ItemShape, fields: Readonly<Record<string, unknown>>): string | undefined => {
  const field = fieldOfType(model, FIELD_TYPE.preset);
  const preset = field === undefined || !Object.hasOwn(fields, field) ? undefined : fields[field];

  return typeof preset === "string" ? preset : undefined;
};
