// The person's references as entries of the item model's log, by the one
// grammar in reference-grammar.ts: `eventsOf` reads a text into candidate
// entries, each `by` the person, with the line it came from. The words a
// reference types are the model's controls', so a control added to the
// spec is read with no code changed. Whether an entry is legal, and what
// the person's words are, is the fold's to say, never this module's; the
// draft's writer, items/draft-references.ts, writes them back. No `$`, no
// I/O.
//
// A reference reads as:
//
// - letters, `12.B`, `12.{A,C}`: the person's answer, the model's event
//   and outcome of an answer, the letters its payload, words after them
//   its note, `12.B: words`;
// - a control's word, `12 done`, `12 to agent`: that control's event and
//   arguments, words after it the event's words, where it takes them;
// - words alone, `12: words`: one entry of the person's words, which the
//   fold decides by the item's kind, an answer to a question or a note on a
//   task; words that are exactly a pick, `12: A, C`, among them, which the
//   fold reads as the answer's letters on a question.
//
// On a line that asks a question, each reference with words is a note of
// them, as the note control, the one typed as words, fires it, and one
// without is no entry.

import type { EventOf, ItemShape, ItemWords, Json } from "../../types/index.d.ts";
import { ARG_TYPE, WORDS_FORM, answerRuleOf, argOfType } from "./item-model.ts";
import type { SpecItem } from "./item-model.ts";
import { GRAMMAR, asksQuestion, readLines } from "./reference-grammar.ts";
import type { Grammar, Line, Reference } from "./reference-grammar.ts";
import { SPEC } from "./spec.ts";

/** An entry of the person's: an event, or their words about an item, which the fold decides an event of; its turn is the reader's to give. */
export type PersonEntry<M extends ItemShape = SpecItem> = Omit<EventOf<M>, "in"> | Omit<ItemWords, "in">;

/** An entry a reference reads as, with the line of the text it came from, from 0. */
export type Candidate<M extends ItemShape = SpecItem> = Readonly<{
  entry: PersonEntry<M>;
  line: number;
}>;

/** The words a model's controls type, each once, in the model's order. */
export const wordsOf = (model: ItemShape): readonly string[] => [
  ...new Set(Object.values(model.controls).flatMap((control) => (control.word === undefined ? [] : [control.word]))),
];

/** The words the spec's controls type. */
export const CONTROL_WORDS: readonly string[] = wordsOf(SPEC.item);

/** The control typed as the person's words alone. */
export const wordsControlOf = (model: ItemShape): ItemShape["controls"][string] | undefined =>
  Object.values(model.controls).find((control) => control.form === WORDS_FORM);

/** An event of the person's on an item, its arguments left out where it gives none. */
const personEvent = (
  model: ItemShape,
  verb: string,
  item: number,
  args: Readonly<Record<string, Json>>,
): Omit<EventOf, "in"> => ({ verb, item, by: model.person, ...(Object.keys(args).length === 0 ? {} : { args }) });

/** A control's event with its fixed arguments and, where given, the person's words in the event's argument of words; undefined where it takes none. */
const controlEvent = (
  model: ItemShape,
  control: ItemShape["controls"][string],
  item: number,
  words: string | undefined,
): Omit<EventOf, "in"> | undefined => {
  const rule = model.events[control.event];
  const wordsArg = rule === undefined ? undefined : argOfType(rule, ARG_TYPE.words);

  return rule === undefined || (words !== undefined && wordsArg === undefined)
    ? undefined
    : personEvent(model, control.event, item, {
        ...(control.args ?? {}),
        ...(words === undefined || wordsArg === undefined ? {} : { [wordsArg]: words }),
      });
};

/** The person's answer to an item: the model's event and outcome of an answer, with the letters and words its payload holds. */
const answerEvent = (
  model: ItemShape,
  item: number,
  payload: Readonly<{ letters?: readonly string[]; words?: string }>,
): Omit<EventOf, "in"> | undefined => {
  const rule = answerRuleOf(model);

  return rule === undefined
    ? undefined
    : personEvent(model, rule.verb, item, { [rule.outcomeArg]: rule.outcome, [rule.payloadArg]: payload as Json });
};

/** The entry a reference reads as, on a line that asks a question or not; undefined where it reads as none. */
const entryOf = (model: ItemShape, reference: Reference, question: boolean): PersonEntry<ItemShape> | undefined => {
  const { ordinal: item, letters, word, words } = reference;
  const note = wordsControlOf(model);
  const control = Object.values(model.controls).find((each) => each.word !== undefined && each.word === word);

  return question
    ? words === undefined || note === undefined
      ? undefined
      : controlEvent(model, note, item, words)
    : letters !== undefined
      ? answerEvent(model, item, words === undefined ? { letters } : { letters, words })
      : control !== undefined
        ? controlEvent(model, control, item, words)
        : words === undefined
          ? undefined
          : { item, by: model.person, words };
};

/**
 * The entry each reference on a line reads as, in the line's order, by a
 * model and a grammar: undefined for one that reads as none, as one with
 * no words on a line that asks a question.
 */
export const entriesOfLine = <M extends ItemShape>(model: M, grammar: Grammar, line: Line): readonly (PersonEntry<M> | undefined)[] => {
  const question = asksQuestion(grammar, line.body, line.references);

  return line.references.map((reference) => entryOf(model, reference, question) as PersonEntry<M> | undefined);
};

/**
 * The candidate entries a text holds by a model and a grammar: each
 * reference on each line, in order, as the entry it reads as, with its
 * line. A line that asks a question answers nothing, and a fenced code
 * block's lines hold none.
 */
export const eventsIn = <M extends ItemShape>(model: M, grammar: Grammar, text: string): readonly Candidate<M>[] =>
  readLines(grammar, wordsOf(model), text).flatMap((line, at) =>
    entriesOfLine(model, grammar, line).flatMap((entry) => (entry === undefined ? [] : [{ entry, line: at }])),
  );

/** The candidate entries the person's text holds, by the spec's model and grammar. */
export const eventsOf = (text: string): readonly Candidate[] => eventsIn(SPEC.item, GRAMMAR, text);
