// The item tool's input, which the agent declares items and their changes
// through. Its name, and the actor each event of a call is by, are the
// spec's. Its input schema is built from the item model: one shape for
// each verb the actor may fire, the item it names and the arguments its
// rule takes, those its effects need required, and, for a verb that
// creates an item, the item's fields by their types, so a verb, a kind, a
// preset or an argument the spec adds is in the schema with no code
// changed. The shapes describe the events and constrain none of them:
// the schema takes any list of entries, so an entry that fits no shape
// is refused alone, by the reader or the fold, and the entries around it
// stand. A call's input is read into the events it declares, each by the
// tool's actor, in the turn and at the time it's read at, citing the call;
// an entry of no event's shape is refused as it's read, and every other
// is the fold's to judge, the model's invariants among its rules.

import { field, isObject } from "../json/fields.ts";
import { escaped } from "../text/patterns.ts";
import { inWords } from "../text/words.ts";
import { ACTOR_SEPARATOR, FIELD, ITEM_TARGET, PICKS, creates, isSession, verbsFor } from "./item-model.ts";
import { ARG, FIELD_TYPE, FOLD_SET, RAISED, fieldOfType, requiredArgs } from "./primitives.ts";
import { SPEC } from "./spec.ts";
import { isReport } from "./targets.ts";
import type { EventOf, EventRule, ItemShape, Json } from "../../types/index.d.ts";

/** The tool's name as the plugin registers it, and the actor each event of a call is by: the spec's. */
export const ITEM_TOOL = SPEC["item-tool"].name;
export const ITEM_ACTOR = SPEC["item-tool"].actor;

/** A JSON Schema, as a tool's input schema is given. */
export type Schema = Readonly<Record<string, unknown>>;

/** The keys an event of a call may give: its verb, the item it's about, and its arguments. */
const EVENT_KEYS: readonly string[] = ["verb", "item", "args"];

/** The key a call's input gives its events by. */
const EVENTS = "events";

/** The keyword the schema holds each verb's shape under, which describes an event and validates none. */
const SHAPES = "$defs";

/** An actor: one of the model's classes, alone or with an id after one colon. */
const actorSchema = (model: ItemShape): Schema => ({
  type: "string",
  pattern: `^(?:${model.actors.map(escaped).join("|")})(?:${escaped(ACTOR_SEPARATOR)}[^${escaped(ACTOR_SEPARATOR)}]+)?$`,
  description: `An actor: ${model.actors.join(", ")}, alone or with an id after a colon.`,
});

/** A link from an item: its relation and its target, an item's or a typed target's; taken off, as an argument, where `remove`. */
const linkSchema = (model: ItemShape, removable: boolean): Schema => ({
  type: "object",
  required: ["rel", "to"],
  properties: {
    rel: { enum: Object.keys(model.relations) },
    to: {
      type: "string",
      description: `The target: ${ITEM_TARGET}:<id> for an item, or ${Object.values(model.targets)
        .map((target) => target.form)
        .join(", ")}.`,
    },
    ...(removable ? { remove: { type: "boolean", description: "Takes the link off, where true." } } : {}),
  },
});

/** A question's response: how many options an answer picks, the options, and the one the raiser may assume. */
export const RESPONSE_SCHEMA: Schema = {
  type: "object",
  required: ["picks", "options"],
  properties: {
    picks: { enum: Object.values(PICKS) },
    options: {
      type: "array",
      items: {
        type: "object",
        required: ["letter", "name"],
        properties: {
          letter: { type: "string" },
          name: { type: "string" },
          consequence: { type: "string" },
          pros: { type: "array", items: { type: "string" } },
          cons: { type: "array", items: { type: "string" } },
        },
      },
    },
    default: { type: "string", description: "The letter of the option the raiser may assume." },
  },
};

/** Text. */
const TEXT_SCHEMA: Schema = { type: "string" };

/** Items, by their ids. */
const ITEMS_SCHEMA: Schema = { type: "array", items: { type: "integer", minimum: 1 } };

/** What a resolution carries: an answer's letters, words or both; text or a link's target; or an item's id. */
export const PAYLOAD_SCHEMA: Schema = {
  anyOf: [
    {
      type: "object",
      properties: { letters: { type: "array", items: { type: "string" } }, words: { type: "string" } },
    },
    { type: "string" },
    { type: "integer", minimum: 1 },
  ],
};

/** An argument of a rule's, by its type: an outcome among those its rule may close with, and every other by its shape. */
const argSchema = (model: ItemShape, rule: EventRule, type: string): Schema =>
  type === ARG.outcome
    ? { enum: rule.when?.outcome ?? Object.keys(model.outcomes) }
    : type === ARG.payload
      ? PAYLOAD_SCHEMA
      : type === ARG.actor
        ? actorSchema(model)
        : type === ARG.items
          ? ITEMS_SCHEMA
          : type === ARG.link
            ? linkSchema(model, true)
            : TEXT_SCHEMA;

/** An item's field, by its type: a kind, a preset or a value of a list among the model's, an actor, a response, links, or text. */
const fieldSchema = (model: ItemShape, type: string | readonly string[]): Schema =>
  typeof type !== "string"
    ? { enum: type }
    : type === FIELD_TYPE.kind
      ? { enum: Object.keys(model.kinds) }
      : type === FIELD_TYPE.preset
        ? { enum: Object.keys(model.presets) }
        : type === FIELD_TYPE.actor
          ? actorSchema(model)
          : type === FIELD_TYPE.response
            ? RESPONSE_SCHEMA
            : type === FIELD_TYPE.links
              ? { type: "array", items: linkSchema(model, false) }
              : TEXT_SCHEMA;

/** The fields a raise gives by name: every field of the model's but those the fold sets itself. */
const givenFields = (model: ItemShape): readonly (readonly [string, string | readonly string[]])[] =>
  Object.entries(model.fields).filter(
    ([name, type]) =>
      !(typeof type === "string" && FOLD_SET.includes(type)) && !(RAISED as readonly string[]).includes(name),
  );

/**
 * What a created item needs of a field, in words, where the fold refuses
 * the event without it: its kind, unless its preset gives one, and its
 * owner, unless the preset's defaults give one; none for any other field.
 */
const neededOf = (model: ItemShape, name: string): string | undefined => {
  const preset = fieldOfType(model, FIELD_TYPE.preset) ?? "";
  const owning = Object.entries(model.presets)
    .filter(([, each]) => each.defaults?.[FIELD.owner] !== undefined)
    .map(([each]) => `\`${each}\``);

  return name === FIELD.kind
    ? `Needed, unless \`${preset}\` names a preset, which gives it.`
    : name === FIELD.owner
      ? `Needed, unless \`${preset}\` names a preset whose defaults give it${owning.length === 0 ? "" : `: ${inWords(owning, "or")}`}.`
      : undefined;
};

/** A field of a created item, by its type, saying where the item needs it. */
const givenSchema = (model: ItemShape, name: string, type: string | readonly string[]): Schema => {
  const needed = neededOf(model, name);

  return needed === undefined ? fieldSchema(model, type) : { ...fieldSchema(model, type), description: needed };
};

/** A rule's arguments by name, those its effects need required, and, for one that creates an item, the item's fields beside them. */
const argsSchema = (model: ItemShape, rule: EventRule): Schema => ({
  type: "object",
  ...(requiredArgs(rule).length === 0 ? {} : { required: requiredArgs(rule) }),
  properties: {
    ...(creates(rule) ? Object.fromEntries(givenFields(model).map(([name, type]) => [name, givenSchema(model, name, type)])) : {}),
    ...Object.fromEntries(Object.entries(rule.args ?? {}).map(([name, type]) => [name, argSchema(model, rule, type)])),
  },
});

/** Whether an event of the rule names the item it's about: one on an item that creates none and reports on no target. */
const namesItem = (rule: EventRule): boolean => !creates(rule) && !isSession(rule) && !isReport(rule);

/** What a verb does, in words: the states it fires from, or that it creates the item, and the state it moves the item into. */
const verbDescription = (verb: string, rule: EventRule): string =>
  `${verb}: ${creates(rule) ? "creates an item" : `fires from ${(rule.from ?? []).join(" or ")}`}${
    rule.to === undefined ? "" : `, into ${rule.to}`
  }.`;

/** One verb's event: the verb, the item it names where it names one, and its arguments, those it needs required. */
const verbSchema = (model: ItemShape, verb: string, rule: EventRule): Schema => ({
  type: "object",
  required: ["verb", ...(namesItem(rule) ? ["item"] : []), ...(requiredArgs(rule).length === 0 ? [] : ["args"])],
  properties: {
    verb: { const: verb, description: verbDescription(verb, rule) },
    ...(namesItem(rule)
      ? { item: { type: "integer", minimum: 1, description: `The item's id, ${model["id-mark"]}12 as 12.` } }
      : {}),
    args: argsSchema(model, rule),
  },
});

/** Each verb the actor may fire, by its shape. */
const shapesOf = (model: ItemShape, actor: string): Readonly<Record<string, Schema>> =>
  Object.fromEntries(
    verbsFor(model, actor).flatMap((verb) => {
      const rule = model.events[verb];

      return rule === undefined ? [] : [[verb, verbSchema(model, verb, rule)] as const];
    }),
  );

/**
 * The tool's input schema, built from the model: a list of events, in
 * order, each described by the shape its verb has among the schema's
 * definitions, which the list doesn't hold its entries to. A call with no
 * events gives the board.
 */
export const itemToolSchema = (model: ItemShape, actor: string): Schema => ({
  type: "object",
  properties: {
    [EVENTS]: {
      type: "array",
      description: `The events, in order, each checked against the board as the events before it leave it, and refused alone where it's wrong; none gives every item that isn't closed. Each event is an object of the shape ${SHAPES} gives its verb: ${Object.keys(
        shapesOf(model, actor),
      ).join(", ")}.`,
      items: {
        description: `An event: its verb, the item it names by its id, and its arguments, as ${SHAPES} gives the verb's shape.`,
      },
    },
  },
  [SHAPES]: shapesOf(model, actor),
});

/** What a call's events are stamped with: the tool's actor, the turn and the time the call is read at, where known, and the call's id. */
export type Stamp = Readonly<{ by: string; in: string; at?: string; evidence?: string }>;

/**
 * An entry of a call as the tool reads it: the event it declares, which
 * the fold judges; or, for an entry of no event's shape, refused as
 * `payload`, with its verb and item where it gives them as text and a
 * number.
 */
export type Declared = Readonly<{ event: EventOf }> | Readonly<{ refused: "payload"; verb?: string; item?: number }>;

/** One entry of a call read: the event it declares, stamped, or why it's no event. */
const declared = (entry: unknown, stamp: Stamp): Declared => {
  const verb = field(entry, "verb");
  const item = field(entry, "item");
  const args = field(entry, "args");
  const event: EventOf | undefined =
    isObject(entry) &&
    Object.keys(entry).every((key) => EVENT_KEYS.includes(key)) &&
    typeof verb === "string" &&
    (item === undefined || typeof item === "number") &&
    (args === undefined || isObject(args))
      ? {
          verb,
          ...(item === undefined ? {} : { item }),
          by: stamp.by,
          in: stamp.in,
          ...(stamp.at === undefined ? {} : { at: stamp.at }),
          ...(args === undefined ? {} : { args: args as Readonly<Record<string, Json>> }),
          ...(stamp.evidence === undefined ? {} : { evidence: stamp.evidence }),
        }
      : undefined;

  return event === undefined
    ? {
        refused: "payload",
        ...(typeof verb === "string" ? { verb } : {}),
        ...(typeof item === "number" ? { item } : {}),
      }
    : { event };
};

/**
 * A call's input read, entry by entry, in order: each the event it
 * declares, stamped, or why it's no event. An input with no events
 * declares none, and gives the board; one whose events aren't a list is
 * one entry of no event's shape.
 */
export const declaredBy = (input: unknown, stamp: Stamp): readonly Declared[] => {
  const events = field(input, EVENTS);

  return events === undefined
    ? []
    : Array.isArray(events)
      ? events.map((entry) => declared(entry, stamp))
      : [{ refused: "payload" }];
};

/** The events of a call to step through the fold, in order: every entry read as an event. */
export const steppedOf = (entries: readonly Declared[]): readonly EventOf[] =>
  entries.flatMap((entry) => ("event" in entry ? [entry.event] : []));
