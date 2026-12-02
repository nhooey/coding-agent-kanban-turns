// The shapes an event's arguments and an item's fields must have, by the
// types the model gives them: the primitives of the item model's `args`
// and `fields`, and of its outcomes' payloads. Each is a test of a value
// read from JSON, which no type has checked.

import { isObject } from "../json/fields.ts";
import { ITEM_TARGET, PICKS, isOptions, isResponse } from "../protocol/item-model.ts";
import type { AnswerReading } from "../protocol/item-model.ts";
import { isLetterIn } from "../protocol/kinds.ts";
import { answerOfWords } from "../protocol/picks.ts";
import { ARG, FIELD_TYPE, PAYLOAD } from "../protocol/primitives.ts";
import { SPEC } from "../protocol/spec.ts";
import { targetType } from "../protocol/targets.ts";
import type { Answer, ItemShape, Json, Response } from "../../types/index.d.ts";
import { isActor } from "./actors.ts";
import { isItemShaped, itemOfTarget } from "./links.ts";

const isString = (value: unknown): value is string => typeof value === "string" && value !== "";

const isStrings = (value: unknown): value is readonly string[] =>
  Array.isArray(value) && value.every((each) => typeof each === "string");

/** Whether an object holds no key outside `keys`. */
const onlyKeys = (value: Readonly<Record<string, unknown>>, keys: readonly string[]): boolean =>
  Object.keys(value).every((key) => keys.includes(key));

/** Whether a value is an item's id: a whole number, 1 or more. */
export const isId = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value > 0;

/** Whether a value is a list of items' ids. */
export const isIds = (value: unknown): value is readonly number[] => Array.isArray(value) && value.every(isId);

/** The letters a response's options give, in order; none for no response. */
export const lettersOf = (response: Response | undefined): readonly string[] =>
  (response?.options ?? []).map((option) => option.letter);

/** The range the reference grammar gives an option's letter, so `1.B` names it: the only letters an option takes. */
export const OPTION_LETTERS = SPEC.reference.letters;

/** The first of `letters` that isn't one of the reference grammar's, which no answer could name; none where each is. */
export const strayLetter = (letters: readonly string[]): string | undefined =>
  letters.find((letter) => !isLetterIn(OPTION_LETTERS, letter));

/**
 * An option as two responses' options compare: everything it says, in a
 * fixed order, by what's drawn of it, so an empty consequence is none and
 * empty pros or cons are none.
 */
const optionKey = (option: Response["options"][number]): string =>
  JSON.stringify([option.letter, option.name, option.consequence || null, option.pros ?? [], option.cons ?? []]);

/** Whether two responses offer the same options, each letter for letter and word for word, in the same order. */
export const isSameOptions = (one: Response | undefined, other: Response | undefined): boolean =>
  JSON.stringify((one?.options ?? []).map(optionKey)) === JSON.stringify((other?.options ?? []).map(optionKey));

/**
 * Whether two responses are the same as an edit's checks read them: how
 * many options an answer picks, the default, the letters retired, and
 * the options as `isSameOptions` compares them; two of none alike.
 */
export const isSameResponse = (one: Response | undefined, other: Response | undefined): boolean =>
  one === undefined || other === undefined
    ? one === other
    : one.picks === other.picks &&
      one.default === other.default &&
      JSON.stringify(one.retired ?? []) === JSON.stringify(other.retired ?? []) &&
      isSameOptions(one, other);

/**
 * Why an edit's options `given` and default `chosen`, each where it gives
 * it, can't be a response's, with the letter at fault, as a letter names
 * one option, its letter and words, for the item's whole life: `none`,
 * there's no response; `shape`, the options are of another shape, none
 * or a letter twice; `undefaulted`, a default given to a response that
 * has none, as an edit moves only the default the person was shown and
 * gives none to a question raised without one, the letter where it's
 * text; `stray`, a letter, among the options or as the
 * default, that isn't one of the reference grammar's, as `strayLetter`
 * says; `retired`, a letter the response retired, among the
 * options or as the default; `reworded`, a letter it holds given other
 * words; `unoffered`, a default that's no letter of the options the
 * response holds after the edit, the letter where it's text; `default`,
 * the default's letter left out of the options with no default given in
 * its place. None where they can be.
 */
export type OptionsFault = Readonly<{
  fault: "none" | "shape" | "undefaulted" | "stray" | "retired" | "reworded" | "unoffered" | "default";
  letter?: string;
}>;

export const optionsFault = (response: Response | undefined, given: unknown, chosen?: unknown): OptionsFault | undefined => {
  const options = given === undefined ? (response?.options ?? []) : isOptions(given) ? given : [];
  const letters = options.map((option) => option.letter);
  const named = [...letters, ...(isString(chosen) ? [chosen] : [])];
  const held = new Map((response?.options ?? []).map((option) => [option.letter, optionKey(option)] as const));
  const stray = strayLetter(named);
  const retired = named.find((letter) => (response?.retired ?? []).includes(letter));
  const reworded = options.find((option) => (held.get(option.letter) ?? optionKey(option)) !== optionKey(option))?.letter;
  const unoffered = chosen !== undefined && !(isString(chosen) && letters.includes(chosen));
  const dropped = chosen === undefined && response?.default !== undefined && !letters.includes(response.default) ? response.default : undefined;

  return response === undefined
    ? { fault: "none" }
    : given !== undefined && !isOptions(given)
      ? { fault: "shape" }
      : chosen !== undefined && response.default === undefined
        ? { fault: "undefaulted", ...(isString(chosen) ? { letter: chosen } : {}) }
        : stray !== undefined
          ? { fault: "stray", letter: stray }
          : retired !== undefined
            ? { fault: "retired", letter: retired }
            : reworded !== undefined
              ? { fault: "reworded", letter: reworded }
              : unoffered
                ? { fault: "unoffered", ...(isString(chosen) ? { letter: chosen } : {}) }
                : dropped !== undefined
                  ? { fault: "default", letter: dropped }
                  : undefined;
};

/**
 * A response with the options `given`, in their order, or those it holds
 * where none are given, each letter it held that they leave out retired,
 * after those retired before, and the default `chosen` where given; none
 * where they can't be its options, as `optionsFault` says.
 */
export const editedResponse = (response: Response | undefined, given: unknown, chosen?: unknown): Response | undefined => {
  const options = isOptions(given) ? given : (response?.options ?? []);
  const kept = options.map((option) => option.letter);
  const retired = [...(response?.retired ?? []), ...lettersOf(response).filter((letter) => !kept.includes(letter))];

  return response === undefined || optionsFault(response, given, chosen) !== undefined
    ? undefined
    : {
        ...response,
        options,
        ...(isString(chosen) ? { default: chosen } : {}),
        ...(retired.length === 0 ? {} : { retired }),
      };
};

/**
 * Whether a value is an answer to a question with `response`: letters it
 * offers, each once, and one at most where it picks one; words; or both;
 * and something.
 */
export const isAnswer = (value: unknown, response: Response | undefined): value is Answer => {
  const letters = isObject(value) ? value["letters"] : undefined;
  const words = isObject(value) ? value["words"] : undefined;

  return (
    isObject(value) &&
    onlyKeys(value, ["letters", "words"]) &&
    (letters === undefined ||
      (isStrings(letters) &&
        new Set(letters).size === letters.length &&
        (response?.picks !== PICKS.one || letters.length <= 1) &&
        letters.every((letter) => lettersOf(response).includes(letter)))) &&
    (words === undefined || isString(words)) &&
    ((isStrings(letters) && letters.length > 0) || isString(words))
  );
};

/**
 * What's wrong with letters an answer gives that a question with
 * `response` can't take: `edited`, a letter an edit of its options
 * retired, named first; `option`, a letter it never offered; `picks`,
 * more than one where it picks one; none where it takes them, or where
 * the answer is badly shaped anyway, a key beside its letters and words,
 * a letter twice or words that aren't text, which the payload's test
 * refuses.
 */
export const answerFault = (value: unknown, response: Response | undefined): "edited" | "option" | "picks" | undefined => {
  const letters = isObject(value) && isStrings(value["letters"]) ? value["letters"] : [];
  const words = isObject(value) ? value["words"] : undefined;
  const shaped =
    isObject(value) &&
    onlyKeys(value, ["letters", "words"]) &&
    new Set(letters).size === letters.length &&
    (words === undefined || isString(words));

  return !shaped
    ? undefined
    : letters.some((letter) => (response?.retired ?? []).includes(letter))
      ? "edited"
      : letters.some((letter) => !lettersOf(response).includes(letter))
        ? "option"
        : response?.picks === PICKS.one && letters.length > 1
          ? "picks"
          : undefined;
};

/**
 * How the fold reads the person's words as an answer to a question with
 * `response`: where it has options, the letters of words that are exactly
 * a pick in either case, upper-cased, by `answerOfWords`, whether or not
 * it takes them, so `12: b` picks B, and it refuses a letter it doesn't
 * offer or more than it picks as it refuses them typed as letters; else
 * the words as typed, so `12: A` and `12: b` on a question with no options
 * are answers in words, as it has no letters to miss.
 */
export const answerReadingOf =
  (response: Response | undefined): AnswerReading =>
  (words) =>
    ((answer) => ("letters" in answer && lettersOf(response).length > 0 ? answer : { words }))(answerOfWords(words));

/** A link an event adds or, with `remove`, takes off: its relation and its target. */
export type LinkArg = Readonly<{ rel: string; to: string; remove?: boolean }>;

/**
 * Whether a value is a link of the model: a relation it names, and a
 * target of a type the relation takes, an item's, or one of the model's
 * target types, of its form, whose class the relation names. A target
 * that opens as an item's but names no whole id, such as `item:01`, is no
 * link, rather than another's target; nor is one of a type no relation
 * names, a record's; nor one whose relation the model gives by no own
 * key, `constructor`.
 */
export const isLink = (model: ItemShape, value: unknown): value is LinkArg => {
  const rel = isObject(value) ? value["rel"] : undefined;
  const relation = typeof rel === "string" && Object.hasOwn(model.relations, rel) ? model.relations[rel] : undefined;
  const to = isObject(value) ? value["to"] : undefined;

  return (
    isObject(value) &&
    onlyKeys(value, ["rel", "to", "remove"]) &&
    relation !== undefined &&
    isString(to) &&
    (value["remove"] === undefined || typeof value["remove"] === "boolean") &&
    (itemOfTarget(to) === undefined
      ? !isItemShaped(to) && (relation.to as readonly string[]).includes(targetType(model, to)?.of ?? "")
      : relation.to.includes(ITEM_TARGET))
  );
};

/** The ids of the items a link or a list of them names, by an item target. */
export const linkedItems = (value: unknown): readonly number[] =>
  (Array.isArray(value) ? value : [value]).flatMap((link) => {
    const id = isObject(link) && typeof link["to"] === "string" ? itemOfTarget(link["to"]) : undefined;

    return id === undefined ? [] : [id];
  });

/** The ids an argument of a type names: a list of items', a link's item target, else none. */
export const namedIds = (type: string, value: unknown): readonly number[] =>
  type === ARG.items && isIds(value) ? value : type === ARG.link ? linkedItems(value) : [];

/**
 * Whether a value is an argument of `type`, its outcome apart, which the
 * model's outcomes hold or not, and its payload, whose shape its outcome
 * says: a target is one of the model's target types, of its form;
 * options, a response's; a letter, text, which the `options` effect
 * reads against the options; a status, text, which the fold reads by its
 * target's type.
 */
export const isArg = (model: ItemShape, type: string, value: unknown): boolean =>
  type === ARG.outcome || type === ARG.payload
    ? true
    : type === ARG.actor
      ? isActor(model, value)
      : type === ARG.items
        ? isIds(value)
        : type === ARG.link
          ? isLink(model, value)
          : type === ARG.target
            ? typeof value === "string" && targetType(model, value) !== undefined
            : type === ARG.options
              ? isOptions(value)
              : isString(value);

/**
 * Whether a value is a payload of `type`, given the question's response
 * and how many items there are: none, absent; an answer to the response;
 * text or a link's target, a string; an item, an id among the items'.
 */
export const isPayload = (
  type: string,
  value: unknown,
  response: Response | undefined,
  count: number,
): boolean =>
  type === PAYLOAD.none
    ? value === undefined
    : type === PAYLOAD.answer
      ? isAnswer(value, response)
      : type === PAYLOAD.item
        ? isId(value) && value <= count
        : isString(value);

/**
 * Whether a value is a value of a field's type that an event may give: an
 * actor, a kind or a preset the model names, text or a turn, a response
 * whose letters are each the reference grammar's, links of the model, or
 * one of a list's values. A field the fold sets takes none.
 */
export const isFieldValue = (model: ItemShape, type: string | readonly string[], value: Json): boolean =>
  typeof type !== "string"
    ? typeof value === "string" && type.includes(value)
    : type === FIELD_TYPE.actor
      ? isActor(model, value)
      : type === FIELD_TYPE.kind
        ? typeof value === "string" && Object.hasOwn(model.kinds, value)
        : type === FIELD_TYPE.preset
          ? typeof value === "string" && Object.hasOwn(model.presets, value)
          : type === FIELD_TYPE.response
            ? isResponse(value) && strayLetter(lettersOf(value)) === undefined
            : type === FIELD_TYPE.links
              ? Array.isArray(value) && value.every((link) => isLink(model, link) && !("remove" in (link as object)))
              : type === FIELD_TYPE.text || type === FIELD_TYPE.turn
                ? isString(value)
                : false;
