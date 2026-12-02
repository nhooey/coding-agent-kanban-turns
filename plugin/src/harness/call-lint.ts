// The reply lint's rules on a draft's Decide list beside its response's
// `kanban_options` calls: each difference from the calls' own items, every
// one and no other, by number, each with its options' letters, every one
// and no other, as `listDifferences` compares them; each summary and option
// name written other than as called, word for word; and a second list. The
// calls held against the list are the response's own: those made since the
// turn's previous answer. An item whose `turn` isn't the response's is one
// raised again, whatever turn it gives: the list may write it at any
// number, or not at all, and an item it writes as the drawing finds an
// item written, `isWrittenAs`, is it, held to its letters alone. A
// response whose calls raise only such items again, as an `open` reprint's
// do, isn't held to them. No `$`, no I/O: the `kanban_lint` tool
// and the `turn.complete` hook hand the responses here, read from the
// transcript; the CLI, for a harness with no plugin tools, hands none.

import { DECIDE } from "../protocol/rules.ts";
import { OPTIONS_TOOL } from "../protocol/tools.ts";
import { inWords } from "../text/words.ts";
import { isWrittenAs, listDifferences, nameKey, summaryKey, writtenLists } from "./written-list.ts";
import type { Difference, Expected, WrittenItem, WrittenList } from "./written-list.ts";
import type { ResponseCalls } from "./claude-code.ts";
import type { DecideItem } from "../../types/index.d.ts";

/** The rules, in the order a finding on one line sorts by after the layout's, each with what it tells the agent to do. */
export const CALL_RULES = {
  "item-not-in-call": `a ${DECIDE.header} item the response's ${OPTIONS_TOOL} calls don't hold, by its number for an item of this turn, or by its summary and its options' letters and names for an item they raise again, as an item whose turn isn't this turn's id is held, so a new item gives this turn's id; or one written twice: call ${OPTIONS_TOOL} with it, write it as called, or take it out`,
  "item-not-in-list": `an item the response's ${OPTIONS_TOOL} calls hold that the ${DECIDE.header} list doesn't write: write it under its number`,
  "letter-not-in-call": `an option letter the ${OPTIONS_TOOL} call doesn't give the item, or one written twice: give the call the option, or take it out`,
  "letter-not-in-list": `an option letter the ${OPTIONS_TOOL} call gives the item that the list doesn't write under it: write the option`,
  "list-without-call": `a ${DECIDE.header} list with no ${OPTIONS_TOOL} call in this response: call ${OPTIONS_TOOL} with its items before sending the response`,
  "call-without-list": `the response's ${OPTIONS_TOOL} calls hold ${DECIDE.header} items, but the draft writes no ${DECIDE.header} list: write them under the ${DECIDE.header} header`,
  "summary-not-in-call": `a ${DECIDE.header} item whose summary isn't the one the ${OPTIONS_TOOL} call gives it, word for word, its bold, code marks and a trailing colon aside: write the summary as called`,
  "name-not-in-call": `an option whose name isn't the one the ${OPTIONS_TOOL} call gives it, word for word, its bold and code marks aside: write the name as called`,
  "list-twice": `a second ${DECIDE.header} list under one topic, or in a response grouped by none; the ${OPTIONS_TOOL} buttons stand in the place of a response's one ${DECIDE.header} list, and never of two: write the items in one list, or a topic's in its own`,
} as const;

/** A rule on the list beside the calls. */
export type CallRule = keyof typeof CALL_RULES;

/** The rules on the list beside the calls, in their order. */
export const CALL_RULE_NAMES = Object.keys(CALL_RULES) as readonly CallRule[];

/** One finding: the draft's line, from 1, the rule it breaks, and which item or letter. */
export type CallFinding = Readonly<{ line: number; rule: CallRule; detail: string }>;

/**
 * The items a response's calls hold a list against: the turn's own, those
 * whose `turn` is the response's turn, held by number, and those of any
 * other turn, raised again, held by how the list writes them, as the
 * reply's drawing finds an item written, whatever turn or number they give.
 */
export type HeldCall = Readonly<{ own: readonly DecideItem[]; again: readonly DecideItem[] }>;

/**
 * The items the list is held against for the response at `at`: its calls'
 * items, those of another turn apart from the turn's own; undefined where
 * they're all of another turn, as an `open` reprint's are, so the list
 * isn't held against them.
 */
const heldItems = (responses: readonly ResponseCalls[], at: number): HeldCall | undefined => {
  const response = responses[at];
  const items = response?.items ?? [];
  const own = items.filter((item) => item.turn === response?.turn);
  const again = items.filter((item) => !own.includes(item));

  return own.length === 0 && again.length > 0 ? undefined : { own, again };
};

/** The items the list is held against for the response running while the lint runs, the last turn's after its last answer; undefined where there's no turn. */
export const runningCall = (responses: readonly ResponseCalls[]): HeldCall | undefined =>
  responses.length === 0 ? undefined : heldItems(responses, responses.length - 1);

/**
 * The items the list is held against for the last turn's response whose
 * answer is `answer`, the latest one; undefined where none of the last
 * turn's responses answers with that text, an earlier turn's answer in the
 * same words never taken for it.
 */
export const answerCall = (
  responses: readonly ResponseCalls[],
  answer: string,
): HeldCall | undefined => {
  const turn = responses.at(-1)?.turn;
  const at = responses.findLastIndex(
    (response) =>
      response.turn === turn && response.answered && response.texts.some((text) => text.trim() === answer.trim()),
  );

  return at < 0 ? undefined : heldItems(responses, at);
};

/** The calls' item of each number, the last call's where two give one, in the order the numbers first come. */
const lastByNumber = (call: readonly DecideItem[]): readonly DecideItem[] => [
  ...new Map(call.map((item) => [item.number, item])).values(),
];

/** What the calls hold of each item: its number and its options' letters, the last call's where two give one number. */
const expectedOfCall = (call: readonly DecideItem[]): readonly Expected[] =>
  lastByNumber(call).map((item) => ({ number: item.number, letters: item.options.map((option) => option.letter) }));

/** Each kind of difference: the rule it breaks, and what it says of the item, `Decide.<n>`, and the letter where there's one. */
const DIFFERENCE_FINDINGS: Readonly<
  Record<Difference["kind"], Readonly<{ rule: CallRule; detail: (item: string, letter: string) => string }>>
> = {
  "extra-item": { rule: "item-not-in-call", detail: (item) => `item ${item} is in the list and not in the call` },
  "missing-item": { rule: "item-not-in-list", detail: (item) => `item ${item} is in the call and not in the list` },
  "extra-letter": {
    rule: "letter-not-in-call",
    detail: (item, letter) => `option ${letter} of item ${item} is in the list and not in the call`,
  },
  "missing-letter": {
    rule: "letter-not-in-list",
    detail: (item, letter) => `option ${letter} of item ${item} is in the call and not in the list`,
  },
};

/** What an item the list writes and the calls don't hold isn't, where the calls raise an item again, one whose turn isn't this turn's id. */
const NOT_RAISED_AGAIN = `, nor written as an item the call raises again is, by its summary and its options' letters and names; an item whose turn isn't this turn's id is held as one raised again, so a new item gives this turn's id`;

/** A difference as the lint says it; an item the list writes and the calls don't hold said to be none raised again, too, where `isRaisingAgain`. */
const findingOf =
  (isRaisingAgain: boolean) =>
  (difference: Difference): CallFinding => {
    const { rule, detail } = DIFFERENCE_FINDINGS[difference.kind];

    return {
      line: difference.line + 1,
      rule,
      detail: `${detail(`${DECIDE.header}.${difference.number}`, "letter" in difference ? difference.letter : "")}${
        isRaisingAgain && difference.kind === "extra-item" ? NOT_RAISED_AGAIN : ""
      }`,
    };
  };

/** The numbers of the items, in words: `1, 2 and 3`. */
const numbersOf = (numbers: readonly number[]): string => inWords(numbers.map(String));

/**
 * How one item the list writes, once, at the number of `called`, words it
 * other than the call: its summary, where it isn't the call's as
 * `summaryKey` compares them, or it writes no bold summary; and each
 * option, the first written of its letter, whose name isn't the call's
 * option of that letter's.
 */
const wordingOf = (written: WrittenItem, called: DecideItem): readonly CallFinding[] => {
  const item = `${DECIDE.header}.${written.number}`;
  const summary: readonly CallFinding[] =
    written.summary !== undefined && summaryKey(written.summary) === summaryKey(called.summary)
      ? []
      : [
          {
            line: written.line + 1,
            rule: "summary-not-in-call",
            detail:
              written.summary === undefined
                ? `item ${item} writes no bold summary; the call's is "${called.summary}"`
                : `item ${item}'s summary is "${summaryKey(written.summary)}"; the call's is "${called.summary}"`,
          },
        ];
  const names = written.options
    .filter((option, n) => !written.options.slice(0, n).some((other) => other.letter === option.letter))
    .flatMap((option): readonly CallFinding[] => {
      const wanted = called.options.find((each) => each.letter === option.letter);

      return wanted === undefined || nameKey(option.name) === nameKey(wanted.name)
        ? []
        : [
            {
              line: option.line + 1,
              rule: "name-not-in-call",
              detail: `option ${option.letter} of item ${item} is named "${nameKey(option.name)}"; the call's is "${wanted.name}"`,
            },
          ];
    });

  return [...summary, ...names];
};

/** How the list words each item it writes once at a number the calls hold other than the calls do, the last call's for a number two give. */
const wordingFindings = (list: WrittenList, call: readonly DecideItem[]): readonly CallFinding[] =>
  lastByNumber(call).flatMap((called) => {
    const written = list.items.filter((item) => item.number === called.number);
    const once = written.length === 1 ? written[0] : undefined;

    return once === undefined ? [] : wordingOf(once, called);
  });

/** The items a list writes, parted: those held against the turn's own items by number, and each written as an item of another turn the calls raise again, with that item. */
type Parted = Readonly<{
  own: readonly WrittenItem[];
  again: readonly (readonly [WrittenItem, DecideItem])[];
}>;

/**
 * The list's items parted, in its order: an item written as one the calls
 * raise again, as `isWrittenAs` says, is that item, each item raised again
 * taken by the first such, unless it's written as the turn's own item of
 * its number, too; every other is held against the turn's own items.
 */
const partedOf = (list: WrittenList, held: HeldCall): Parted =>
  list.items.reduce<Parted>(
    (parted, written) => {
      const taken = parted.again.map(([, item]) => item);
      const isOwn = held.own.some((item) => item.number === written.number && isWrittenAs(item, written));
      const again = isOwn
        ? undefined
        : held.again.find((item) => !taken.includes(item) && isWrittenAs(item, written));

      return again === undefined
        ? { ...parted, own: [...parted.own, written] }
        : { ...parted, again: [...parted.again, [written, again]] };
    },
    { own: [], again: [] },
  );

/** How the list writes an item of another turn raised again other than the call gives it: each letter it writes under it that the call doesn't give, or writes twice. */
const againFindings = (list: WrittenList, [written, item]: readonly [WrittenItem, DecideItem]): readonly CallFinding[] =>
  listDifferences({ ...list, items: [written] }, [
    { number: written.number, letters: item.options.map((option) => option.letter) },
  ]).map(findingOf(false));

/** How the one list the draft writes differs from the calls' items: the turn's own, by number, and those raised again, by how the list writes them. */
const oneListFindings = (list: WrittenList | undefined, held: HeldCall): readonly CallFinding[] => {
  const call = held.own;
  const expected = expectedOfCall(call);
  const parted = list === undefined ? { own: [], again: [] } : partedOf(list, held);
  const ownList = list === undefined ? undefined : { ...list, items: parted.own };

  return ownList === undefined
    ? expected.length === 0
      ? []
      : [
          {
            line: 1,
            rule: "call-without-list",
            detail: `the calls hold items ${numbersOf(expected.map((each) => each.number))}`,
          },
        ]
    : expected.length === 0
      ? ownList.items.length === 0
        ? []
        : [
            {
              line: ownList.header + 1,
              rule: "list-without-call",
              detail: `the list writes items ${numbersOf(ownList.items.map((item) => item.number))}`,
            },
          ]
      : [
          ...wordingFindings(ownList, call),
          ...listDifferences(ownList, expected).map(findingOf(held.again.length > 0)),
          ...parted.again.flatMap((pair) => againFindings(ownList, pair)),
        ];
};

/**
 * How the draft's Decide list differs from its response's `kanban_options`
 * calls, `held`, the items `runningCall` or `answerCall` holds it against:
 * each of the turn's own items and option letters in one and not the
 * other, each summary and option name it writes other than as called, and
 * each letter it writes under an item of another turn raised again that
 * the call doesn't give it; a list with items where no call was made, or calls
 * whose items the draft has no list for; and each Decide list past the
 * first under one topic, or in a draft grouped by none, whatever the
 * calls. A draft grouped by topic, as `open` and `reassess` group theirs,
 * writes a Decide list in each topic, and that's no second list. The list
 * is held against the calls only where `held` is given, the caller knowing
 * them, and the draft writes one. In line order.
 */
export const callFindings = (
  text: string,
  held: HeldCall | undefined,
): readonly CallFinding[] => {
  const lists = writtenLists(text, DECIDE.header);
  const twice = lists
    .filter((list, n) => lists.slice(0, n).some((before) => before.topic === list.topic))
    .map(
      (list): CallFinding => ({
        line: list.header + 1,
        rule: "list-twice",
        detail: `the draft writes ${lists.filter((other) => other.topic === list.topic).length} ${DECIDE.header} lists${list.topic === 0 ? "" : " under one topic"}`,
      }),
    );

  return [...twice, ...(held === undefined || lists.length > 1 ? [] : oneListFindings(lists[0], held))].toSorted(
    (a, b) => a.line - b.line,
  );
};
