// The fold's properties over random runs of a question's raise, the
// edits of its options and the person's answers, for the spec's model and
// the fixture's with other names: no letter of an item ever names two
// options, an answer is accepted only where its letters name options the
// item holds, and a pick in the draft, made before an edit lands and sent
// after it, is judged by the fold as the log's own entry would be.

import { describe, test } from "node:test";
import { isDeepStrictEqual } from "node:util";
import { expect } from "expect";
import fc from "fast-check";

import { acceptedCount, boardAccepted, boardItems, boardRefused, emptyBoard, itemAt } from "../../../src/items/board.ts";
import type { Board, Entry } from "../../../src/items/board.ts";
import { fold, project, queued, step } from "../../../src/items/fold.ts";
import { ANSWER_WORDS, CREATE, OPTIONS, answerRuleOf, argOfType } from "../../../src/protocol/item-model.ts";
import { ARG, FIELD_TYPE, fieldOfType } from "../../../src/protocol/primitives.ts";
import { GRAMMAR } from "../../../src/protocol/reference-grammar.ts";
import { eventsIn } from "../../../src/protocol/references.ts";
import { SPEC } from "../../../src/protocol/spec.ts";
import type { EventOf, ItemShape, Json, Response } from "../../../types/index.d.ts";
import { plainBoard } from "../../fixtures/boards.ts";
import { TURNS, optionsArb } from "../../fixtures/events.ts";
import { RENAMED_ITEM } from "../../fixtures/item-spec.ts";

const MODELS: readonly Readonly<{ name: string; model: ItemShape }>[] = [
  { name: "the spec's", model: SPEC.item },
  { name: "the fixture's, with other names", model: RENAMED_ITEM },
];

const RUNS = { numRuns: 300 } as const;

/** The letters an answer may pick: the raise's two, one an edit may add, and one no option has. */
const LETTERS = ["A", "B", "C", "D"] as const;

/**
 * A model's events for a run on one question: the raise of a preset that
 * answers, with options A and B, by an agent the edit takes as the
 * raiser, owned by the person; that agent's edit of the options; and the
 * person's answer, by the model's names.
 */
const runOf = (model: ItemShape) => {
  const [createVerb] = Object.entries(model.events).find(([, rule]) => (rule.effects ?? []).includes(CREATE)) ?? [""];
  const [editVerb, editRule] = Object.entries(model.events).find(([, rule]) => (rule.effects ?? []).includes(OPTIONS)) ?? [""];
  const [preset] =
    Object.entries(model.presets).find(([, each]) => model.kinds[each.kind]?.words === ANSWER_WORDS && each.requires === undefined) ?? [""];
  const by = editRule?.by?.[0];
  const raiser = `${typeof by === "object" ? (by.when?.actor?.[0] ?? "") : ""}:main`;
  const answer = answerRuleOf(model);
  const raise: EventOf<ItemShape> = {
    verb: createVerb,
    by: raiser,
    in: TURNS[0],
    args: {
      [fieldOfType(model, FIELD_TYPE.preset) ?? ""]: preset,
      owner: model.person,
      summary: "Which way to go",
      response: { picks: "one", options: [{ letter: "A", name: "First" }, { letter: "B", name: "Second" }] },
    },
  };
  const edit = optionsArb.map(
    (options): EventOf<ItemShape> => ({
      verb: editVerb,
      item: 1,
      by: raiser,
      in: TURNS[1],
      args: { [editRule === undefined ? "" : (argOfType(editRule, ARG.options) ?? "")]: options },
    }),
  );
  const pick = fc.subarray([...LETTERS], { minLength: 1, maxLength: 2 });
  const answerOf = (letters: readonly string[]): EventOf<ItemShape> => ({
    verb: answer?.verb ?? "",
    item: 1,
    by: model.person,
    in: TURNS[2],
    args: { [answer?.outcomeArg ?? ""]: answer?.outcome ?? "", [answer?.payloadArg ?? ""]: { letters } as Json },
  });

  return { raise, edit, pick, answerOf, runs: fc.array(fc.oneof({ weight: 2, arbitrary: edit }, { weight: 1, arbitrary: pick.map(answerOf) }), { maxLength: 8 }) };
};

/** The response of the question a board holds, if it holds one. */
const responseOn = (board: Board<ItemShape>): Response | undefined => itemAt(board, 1)?.response as Response | undefined;

/** The boards a log steps through, the empty one first. */
const boardsOf = (model: ItemShape, log: readonly Entry<ItemShape>[]): readonly Board<ItemShape>[] =>
  log.reduce<readonly Board<ItemShape>[]>((boards, entry) => [...boards, step(model, boards.at(-1) ?? emptyBoard(), entry)], [emptyBoard()]);

/** The letters an answer event picks. */
const lettersOf = (event: EventOf<ItemShape>, payloadArg: string): readonly string[] =>
  ((event.args?.[payloadArg] ?? {}) as Readonly<{ letters?: readonly string[] }>).letters ?? [];

describe("the fold's edits of a question's options", () => {
  for (const { name, model } of MODELS) {
    describe(`in ${name} item model`, () => {
      const { raise, edit, pick, answerOf, runs } = runOf(model);
      const payloadArg = answerRuleOf(model)?.payloadArg ?? "";

      test("the raise is accepted, and some edits are accepted, some refused, and some answers refused as edited", () => {
        const boards = fc.sample(runs, { numRuns: 300, seed: 3 }).map((run) => fold(model, [raise, ...run]));

        expect({
          raised: boards.every((board) => itemAt(board, 1) !== undefined),
          edited: boards.some((board) => (responseOn(board)?.retired ?? []).length > 0),
          refused: boards.some((board) => boardRefused(board).some((refusal) => refusal.reason === "payload")),
          answered: boards.some((board) => boardRefused(board).some((refusal) => refusal.reason === "edited")),
        }).toEqual({ raised: true, edited: true, refused: true, answered: true });
      });

      test("no letter of the item ever names two options, and no letter it retired comes back", () => {
        fc.assert(
          fc.property(runs, (run) => {
            const responses = boardsOf(model, [raise, ...run]).flatMap((board) => {
              const response = responseOn(board);

              return response === undefined ? [] : [response];
            });
            const named = responses.flatMap((response) => response.options.map((option) => [option.letter, JSON.stringify(option)] as const));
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

      test("an answer is accepted only where its letters name options the item holds, and one refused as edited names a letter it retired", () => {
        fc.assert(
          fc.property(runs, (run) =>
            boardsOf(model, [raise, ...run]).every((board, at, boards) => {
              const before = boards[at - 1];
              const event = at === 0 ? undefined : [raise, ...run][at - 1];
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

      test("a pick in the draft before an edit lands and sent after it is queued and projected as the fold of the log with it after the edit, and refused as edited where the edit retired its letter", () => {
        fc.assert(
          fc.property(runs, edit, pick, (before, landed, letters) => {
            const log = [raise, ...before, landed];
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
