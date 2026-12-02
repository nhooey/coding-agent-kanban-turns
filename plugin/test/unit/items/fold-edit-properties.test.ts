// The fold's properties over random runs of a question's raise, the
// edits of its options and default and the person's answers, for the
// spec's model and the fixture's with other names: no letter of an item
// ever names two options, the default is always one of its options and
// is there just where the raise gave one, an
// answer is accepted only where its letters name options the item holds,
// and a pick in the draft, made before an edit lands and sent after it,
// is judged by the fold as the log's own entry would be. The raise picks
// one or any, with a default or none, and an answer picks one letter or
// several.

import { describe, test } from "node:test";
import { isDeepStrictEqual } from "node:util";
import { expect } from "expect";
import fc from "fast-check";

import { acceptedCount, boardAccepted, boardRefused, emptyBoard, itemAt } from "../../../src/items/board.ts";
import type { Board, Entry } from "../../../src/items/board.ts";
import { fold, project, queued, step } from "../../../src/items/fold.ts";
import { ANSWER_WORDS, CREATE, OPTIONS, answerRuleOf, argOfType } from "../../../src/protocol/item-model.ts";
import { ARG, FIELD_TYPE, fieldOfType } from "../../../src/protocol/primitives.ts";
import { GRAMMAR } from "../../../src/protocol/reference-grammar.ts";
import { eventsIn } from "../../../src/protocol/references.ts";
import { SPEC } from "../../../src/protocol/spec.ts";
import type { EventOf, ItemShape, Json, Response } from "../../../types/index.d.ts";
import { plainBoard } from "../../fixtures/boards.ts";
import { TURNS, letterArb, optionsArb } from "../../fixtures/events.ts";
import { RENAMED_ITEM } from "../../fixtures/item-spec.ts";

const MODELS: readonly Readonly<{ name: string; model: ItemShape }>[] = [
  { name: "the spec's", model: SPEC.item },
  { name: "the fixture's, with other names", model: RENAMED_ITEM },
];

const RUNS = { numRuns: 300 } as const;

/** The letters an answer may pick: the raise's two, three an edit may add, and one no option has. */
const LETTERS = ["A", "B", "C", "D", "E", "F"] as const;

/**
 * A model's events for a run on one question: the raise of a preset that
 * answers, with options A and B, picking one or any, with A its default
 * or none, by an agent the edit takes as the raiser, owned by the person;
 * that agent's edits of the options, the default or both, a default only
 * where the raise gave one, as an edit gives none to a question raised
 * without one; and the person's answers, of one letter or several, by the
 * model's names. A run is the raise and the edits and answers after it,
 * with an edit of the same raise that lands after it.
 */
const runOf = (model: ItemShape) => {
  const [createVerb] = Object.entries(model.events).find(([, rule]) => (rule.effects ?? []).includes(CREATE)) ?? [""];
  const [editVerb, editRule] = Object.entries(model.events).find(([, rule]) => (rule.effects ?? []).includes(OPTIONS)) ?? [""];
  const optionsArg = editRule === undefined ? "" : (argOfType(editRule, ARG.options) ?? "");
  const letterArg = editRule === undefined ? "" : (argOfType(editRule, ARG.letter) ?? "");
  const [preset] =
    Object.entries(model.presets).find(([, each]) => model.kinds[each.kind]?.words === ANSWER_WORDS && each.requires === undefined) ?? [""];
  const by = editRule?.by?.[0];
  const raiser = `${typeof by === "object" ? (by.when?.actor?.[0] ?? "") : ""}:main`;
  const answer = answerRuleOf(model);
  const raiseOf = (picks: string, byDefault: boolean): EventOf<ItemShape> => ({
    verb: createVerb,
    by: raiser,
    in: TURNS[0],
    args: {
      [fieldOfType(model, FIELD_TYPE.preset) ?? ""]: preset,
      owner: model.person,
      summary: "Which way to go",
      response: {
        picks,
        options: [
          { letter: "A", name: "First" },
          { letter: "B", name: "Second" },
        ],
        ...(byDefault ? { default: "A" } : {}),
      },
    },
  });
  const optionsOnly = optionsArb.map((options): Readonly<Record<string, Json>> => ({ [optionsArg]: options }));
  const editArgs = (byDefault: boolean): fc.Arbitrary<Readonly<Record<string, Json>>> =>
    byDefault
      ? fc.oneof(
          { weight: 3, arbitrary: optionsOnly },
          { weight: 1, arbitrary: letterArb.map((letter) => ({ [letterArg]: letter })) },
          { weight: 1, arbitrary: fc.tuple(optionsArb, letterArb).map(([options, letter]) => ({ [optionsArg]: options, [letterArg]: letter })) },
        )
      : optionsOnly;
  const edit = (byDefault: boolean): fc.Arbitrary<EventOf<ItemShape>> =>
    editArgs(byDefault).map((args): EventOf<ItemShape> => ({ verb: editVerb, item: 1, by: raiser, in: TURNS[1], args }));
  const pick = fc.subarray([...LETTERS], { minLength: 1, maxLength: 3 });
  const answerOf = (letters: readonly string[]): EventOf<ItemShape> => ({
    verb: answer?.verb ?? "",
    item: 1,
    by: model.person,
    in: TURNS[2],
    args: { [answer?.outcomeArg ?? ""]: answer?.outcome ?? "", [answer?.payloadArg ?? ""]: { letters } as Json },
  });
  const landedRuns = fc.record({ picks: fc.constantFrom("one", "any"), byDefault: fc.boolean() }).chain(({ picks, byDefault }) =>
    fc
      .tuple(
        fc.array(fc.oneof({ weight: 2, arbitrary: edit(byDefault) }, { weight: 1, arbitrary: pick.map(answerOf) }), { maxLength: 8 }),
        edit(byDefault),
      )
      .map(([after, landed]) => ({ run: [raiseOf(picks, byDefault), ...after] as readonly EventOf<ItemShape>[], landed })),
  );
  const runs = landedRuns.map(({ run }) => run);

  return { landedRuns, pick, answerOf, runs };
};

/** The response of the question a board holds, if it holds one. */
const responseOn = (board: Board<ItemShape>): Response | undefined => itemAt(board, 1)?.response as Response | undefined;

/** The responses of the question each board holds, where it holds one. */
const responsesOn = (boards: readonly Board<ItemShape>[]): readonly Response[] =>
  boards.flatMap((board) => {
    const response = responseOn(board);

    return response === undefined ? [] : [response];
  });

/** What's drawn of an option beside its letter: its name, and its consequence, pros and cons, an empty one as none. */
const drawn = (option: Response["options"][number]): string =>
  JSON.stringify([option.name, option.consequence || null, option.pros ?? [], option.cons ?? []]);

/** The boards a log steps through, the empty one first. */
const boardsOf = (model: ItemShape, log: readonly Entry<ItemShape>[]): readonly Board<ItemShape>[] =>
  log.reduce<readonly Board<ItemShape>[]>((boards, entry) => [...boards, step(model, boards.at(-1) ?? emptyBoard(), entry)], [emptyBoard()]);

/** The letters an answer event picks. */
const lettersOf = (event: EventOf<ItemShape>, payloadArg: string): readonly string[] =>
  ((event.args?.[payloadArg] ?? {}) as Readonly<{ letters?: readonly string[] }>).letters ?? [];

describe("the fold's edits of a question's options and default", () => {
  for (const { name, model } of MODELS) {
    describe(`in ${name} item model`, () => {
      const { landedRuns, pick, answerOf, runs } = runOf(model);
      const payloadArg = answerRuleOf(model)?.payloadArg ?? "";

      // Each case is one that many runs of up to eight events reach, so a
      // sample of any seed holds each.
      test("the raise is accepted, and some edits retire a letter, some move the default, some are refused, some answers are refused as edited, and some of several letters are accepted", () => {
        const boards = fc.sample(runs, RUNS).map((run) => fold(model, run));
        const several = (board: Board<ItemShape>): boolean =>
          boardAccepted(board).some((accepted) => accepted.event.verb === answerOf([]).verb && lettersOf(accepted.event, payloadArg).length > 1);

        expect({
          raised: boards.every((board) => itemAt(board, 1) !== undefined),
          edited: boards.some((board) => (responseOn(board)?.retired ?? []).length > 0),
          moved: boards.some((board) => (responseOn(board)?.default ?? "A") !== "A"),
          refused: boards.some((board) => boardRefused(board).some((refusal) => refusal.reason === "payload")),
          answered: boards.some((board) => boardRefused(board).some((refusal) => refusal.reason === "edited")),
          several: boards.some(several),
        }).toEqual({ raised: true, edited: true, moved: true, refused: true, answered: true, several: true });
      });

      test("no letter of the item ever names two options, and no letter it retired comes back", () => {
        fc.assert(
          fc.property(runs, (run) => {
            const responses = responsesOn(boardsOf(model, run));
            const named = responses.flatMap((response) => response.options.map((option) => [option.letter, drawn(option)] as const));
            const retired = (at: number): readonly string[] => responses[at]?.retired ?? [];

            return (
              named.every(([letter, option]) => named.every(([other, words]) => other !== letter || words === option)) &&
              responses.every((response, at) =>
                responses.slice(at).every((later) => later.options.every((option) => !retired(at).includes(option.letter))),
              )
            );
          }),
          RUNS,
        );
      });

      test("the default, where the item has one, is always the letter of one of its options, the item has one just where it was raised with one, and keeps it", () => {
        fc.assert(
          fc.property(runs, (run) => {
            const responses = responsesOn(boardsOf(model, run));
            const raisedWith = responses[0]?.default !== undefined;

            return (
              responses.every((response) => response.default === undefined || response.options.some((option) => option.letter === response.default)) &&
              responses.every((response) => (response.default !== undefined) === raisedWith)
            );
          }),
          RUNS,
        );
      });

      test("an answer is accepted only where its letters name options the item holds, and one refused as edited names a letter it retired", () => {
        fc.assert(
          fc.property(runs, (run) =>
            boardsOf(model, run).every((board, at, boards) => {
              const before = boards[at - 1];
              const event = at === 0 ? undefined : run[at - 1];
              const held = (responseOn(before ?? emptyBoard())?.options ?? []).map((option) => option.letter);
              const letters = event === undefined || event.verb !== answerOf([]).verb ? [] : lettersOf(event, payloadArg);
              const accepted = before !== undefined && acceptedCount(board) > acceptedCount(before);
              const refusal = before === undefined || accepted ? undefined : boardRefused(board).at(-1);

              return (
                letters.length === 0 ||
                (accepted
                  ? letters.every((letter) => held.includes(letter))
                  : refusal?.reason !== "edited" || letters.some((letter) => (responseOn(before ?? emptyBoard())?.retired ?? []).includes(letter)))
              );
            }),
          ),
          RUNS,
        );
      });

      test("a pick in the draft before an edit lands and sent after it is queued and projected as the fold of the log with it after the edit, and refused as edited where the edit retired one of its letters", () => {
        fc.assert(
          fc.property(landedRuns, pick, ({ run: before, landed }, letters) => {
            const log = [...before, landed];
            const board = fold(model, log);
            const draft = letters.length === 1 ? `1.${letters[0] ?? ""}` : `1.{${letters.join(",")}}`;
            // Stamped with the running turn, as the view steps the draft's entries.
            const pending = eventsIn(model, GRAMMAR, draft).map((candidate) => ({ ...candidate.entry, in: TURNS[2] }));
            const projected = project(model, board, pending);
            const retired = responseOn(board)?.retired ?? [];
            const open = itemAt(board, 1)?.resolution === undefined;

            return (
              pending.length === 1 &&
              isDeepStrictEqual(plainBoard(projected), plainBoard(fold(model, [...log, ...pending]))) &&
              isDeepStrictEqual(
                queued(model, board, pending),
                boardAccepted(projected, acceptedCount(board)).flatMap((accepted) => accepted.names),
              ) &&
              (!open ||
                !letters.some((letter) => retired.includes(letter)) ||
                boardRefused(projected).at(-1)?.reason === "edited")
            );
          }),
          RUNS,
        );
      });
    });
  }
});
