// The fold's invariants, each a property over random logs: the spec's own
// item model, and, where the property reads no name, the fixture model with
// other names too.

import { describe, test } from "node:test";
import { isDeepStrictEqual } from "node:util";
import { expect } from "expect";
import fc from "fast-check";

import { fold, foldOnto, project, queued, step } from "../../../src/items/fold.ts";
import {
  acceptedCount,
  boardAccepted,
  boardItems,
  boardRefused,
  emptyBoard,
  isWords,
  itemAt,
  itemCount,
  refusedCount,
} from "../../../src/items/board.ts";
import type { Board, Entry, Refusal } from "../../../src/items/board.ts";
import { rolesOf } from "../../../src/items/actors.ts";
import { brokenBy } from "../../../src/items/predicates.ts";
import { ARG, FIELD_TYPE, fieldOfType } from "../../../src/protocol/primitives.ts";
import { answerFault } from "../../../src/items/shapes.ts";
import { headOf } from "../../../src/items/links.ts";
import { SPEC } from "../../../src/protocol/spec.ts";
import type { EventOf, EventRule, ItemOf, ItemShape, ItemWords, Json, Response } from "../../../types/index.d.ts";
import { plainBoard, scannedIndexes, keptIndexes } from "../../fixtures/boards.ts";
import { RENAMED_ITEM } from "../../fixtures/item-spec.ts";
import { verdictFaults } from "../../fixtures/verdicts.ts";
import { ANSWER_WORDS, ARG_TYPE, LINK, WORDS_FORM, answerRuleOf, argOfType, creates, effectObjects } from "../../../src/protocol/item-model.ts";
import { AGENT, TURNS, actorsOf, event, eventArb, logArb, pendingArb, task, wildEventArb } from "../../fixtures/events.ts";

const MODELS: readonly Readonly<{ name: string; model: ItemShape }>[] = [
  { name: "the spec's", model: SPEC.item },
  { name: "the fixture's, with other names", model: RENAMED_ITEM },
];

const RUNS = { numRuns: 300 } as const;

/** An actor's class: what's before its colon. */
const classOf = (actor: string): string => actor.split(":")[0] ?? actor;

/** The ids an item links to by `rel`. */
const linkedBy = (item: ItemOf<ItemShape>, rel: string): readonly number[] =>
  item.links.flatMap((link) =>
    link.rel === rel && link.to.startsWith("item:") ? [Number(link.to.slice("item:".length))] : [],
  );

/** Whether the items' links of `rel` reach `to` from `from`. */
const reaches = (
  items: readonly ItemOf<ItemShape>[],
  rel: string,
  from: number,
  to: number,
  seen: readonly number[] = [],
): boolean => {
  const item = items.find((each) => each.id === from);

  return (
    item !== undefined &&
    linkedBy(item, rel).some(
      (next) => next === to || (!seen.includes(next) && reaches(items, rel, next, to, [...seen, next])),
    )
  );
};

/** Whether an actor owns an item: the item's owner is the actor, or the actor's class alone. */
const owns = (item: ItemOf<ItemShape>, actor: string): boolean =>
  item.owner === actor || item.owner === classOf(actor);

/** The ids each accepted creating event took, in log order. */
const createdIds = (model: ItemShape, board: Board<ItemShape>): readonly (number | undefined)[] =>
  boardAccepted(board)
    .filter((accepted) => (model.events[accepted.event.verb]?.effects ?? []).includes("create"))
    .map((accepted) => accepted.item);

/**
 * Random logs, and now and then one with a link event after it, by an
 * item's raiser, that takes off a link the item holds, of a relation that
 * doesn't close its target: a link dropped, which random link events
 * alone seldom reach, as few name a link their item holds.
 */
const removalLogArb = (model: ItemShape): fc.Arbitrary<readonly Entry<ItemShape>[]> => {
  const [verb, rule] = Object.entries(model.events).find(([, each]) => (each.effects ?? []).includes(LINK)) ?? [];
  const arg = Object.entries(rule?.args ?? {}).find(([, type]) => type === ARG.link)?.[0];

  return fc.oneof(
    { weight: 2, arbitrary: logArb(model) },
    {
      weight: 1,
      arbitrary: fc.tuple(logArb(model), fc.nat()).map(([log, pick]): readonly Entry<ItemShape>[] => {
        const held = boardItems(fold(model, log)).flatMap((item) =>
          item.links.filter((link) => model.relations[link.rel]?.closes === undefined).map((link) => ({ item, link })),
        );
        const chosen = held[pick % Math.max(held.length, 1)];

        return chosen === undefined || verb === undefined || arg === undefined
          ? log
          : [
              ...log,
              event(verb, chosen.item["raised-by"], {
                item: chosen.item.id,
                args: { [arg]: { rel: chosen.link.rel, to: chosen.link.to, remove: true } },
              }),
            ];
      }),
    },
  );
};

/**
 * A report on a link target already landed, then an item raised with a
 * link to it of the relation its status resolves the item's preset
 * through: the watch rule acts as the link is added.
 */
const REPORTED_THEN_LINKED: readonly Readonly<{ name: string; model: ItemShape; log: readonly EventOf<ItemShape>[] }>[] = [
  {
    name: "the spec's",
    model: SPEC.item,
    log: [
      { verb: "observe", by: "external:gh", in: "a0000001", args: { target: "github:o/r#1", status: "merged" } },
      {
        verb: "raise",
        by: "user",
        in: "a0000001",
        args: { preset: "review", owner: "user", summary: "A pull request to review", links: [{ rel: "about", to: "github:o/r#1" }] },
      },
    ] as unknown as readonly EventOf<ItemShape>[],
  },
  {
    name: "the fixture's, with other names",
    model: RENAMED_ITEM,
    log: [
      { verb: "spot", by: "outsider:other", in: "a0000001", args: { aim: "ticket:o/r#1", reading: "landed" } },
      {
        verb: "file",
        by: "human",
        in: "a0000001",
        args: { template: "check", owner: "human", summary: "A thing to settle", links: [{ rel: "concerns", to: "ticket:o/r#1" }] },
      },
    ] as unknown as readonly EventOf<ItemShape>[],
  },
];

const SPEC_BLOCKED = {
  verb: "raise",
  by: "agent:main",
  in: "a0000001",
  args: { kind: "task", owner: "agent:main", summary: "Run the migration", links: [{ rel: "blocked-by", to: "shell:b3f1" }] },
};
const RENAMED_BLOCKED = {
  verb: "file",
  by: "bot:main",
  in: "a0000001",
  args: { kind: "chore", owner: "bot:main", summary: "Run the migration", links: [{ rel: "waits-on", to: "job:b3f1" }] },
};

/** Two items linked to one target by the relation it unblocks through, then a report on the target that names no item. */
const REPORTED_ON_TWO: readonly Readonly<{ name: string; model: ItemShape; log: readonly EventOf<ItemShape>[] }>[] = [
  {
    name: "the spec's",
    model: SPEC.item,
    log: [
      SPEC_BLOCKED,
      SPEC_BLOCKED,
      { verb: "observe", by: "external:claude-code", in: "a0000001", args: { target: "shell:b3f1", status: "completed" }, evidence: "record-1" },
    ] as unknown as readonly EventOf<ItemShape>[],
  },
  {
    name: "the fixture's, with other names",
    model: RENAMED_ITEM,
    log: [
      RENAMED_BLOCKED,
      RENAMED_BLOCKED,
      { verb: "spot", by: "outsider:shell", in: "a0000001", args: { aim: "job:b3f1", reading: "finished" }, evidence: "record-1" },
    ] as unknown as readonly EventOf<ItemShape>[],
  },
];

/** An item linked to a target by the relation it unblocks through, closed, then a report on the target that names no item: none watches it. */
const CLOSED_THEN_REPORTED: readonly Readonly<{ name: string; model: ItemShape; log: readonly EventOf<ItemShape>[] }>[] = [
  {
    name: "the spec's",
    model: SPEC.item,
    log: [
      SPEC_BLOCKED,
      { verb: "withdraw", by: "agent:main", in: "a0000001", item: 1 },
      { verb: "observe", by: "external:claude-code", in: "a0000001", args: { target: "shell:b3f1", status: "completed" }, evidence: "record-1" },
    ] as unknown as readonly EventOf<ItemShape>[],
  },
  {
    name: "the fixture's, with other names",
    model: RENAMED_ITEM,
    log: [
      RENAMED_BLOCKED,
      { verb: "retract", by: "bot:main", in: "a0000001", item: 1 },
      { verb: "spot", by: "outsider:shell", in: "a0000001", args: { aim: "job:b3f1", reading: "finished" }, evidence: "record-1" },
    ] as unknown as readonly EventOf<ItemShape>[],
  },
];

/** An item a watch rule resolved, opened again by the person, then noted: the note adds no link and reports on no target. */
const RESOLVED_REOPENED_NOTED: readonly Readonly<{ name: string; model: ItemShape; log: readonly EventOf<ItemShape>[] }>[] = [
  {
    name: "the spec's",
    model: SPEC.item,
    log: [
      REPORTED_THEN_LINKED[0]?.log[1],
      { verb: "observe", by: "external:gh", in: "a0000001", args: { target: "github:o/r#1", status: "merged" } },
      { verb: "reopen", by: "user", in: "a0000001", item: 1 },
      { verb: "note", by: "user", in: "a0000001", item: 1, args: { words: "Still to read" } },
    ] as unknown as readonly EventOf<ItemShape>[],
  },
  {
    name: "the fixture's, with other names",
    model: RENAMED_ITEM,
    log: [
      REPORTED_THEN_LINKED[1]?.log[1],
      { verb: "spot", by: "outsider:other", in: "a0000001", args: { aim: "ticket:o/r#1", reading: "landed" } },
      { verb: "revive", by: "human", in: "a0000001", item: 1 },
      { verb: "remark", by: "human", in: "a0000001", item: 1, args: { words: "Still to read" } },
    ] as unknown as readonly EventOf<ItemShape>[],
  },
];

/**
 * A review about a pull request and a task blocked by it, then a report
 * that closes the pull request, which drops the review, then one that
 * merges it, undoing the close: the review opens again, the report is
 * judged on both, and the merge resolves the review. The fixture model's
 * targets hold no status that undoes another, so the spec's model alone.
 */
const UNDONE_ON_TWO: readonly EventOf<ItemShape>[] = [
  REPORTED_THEN_LINKED[0]?.log[1],
  {
    verb: "raise",
    by: "agent:main",
    in: "a0000001",
    args: { kind: "task", owner: "agent:main", summary: "Ship once merged", links: [{ rel: "blocked-by", to: "github:o/r#1" }] },
  },
  { verb: "observe", by: "external:gh", in: "a0000001", args: { target: "github:o/r#1", status: "closed" } },
  { verb: "observe", by: "external:gh", in: "a0000001", args: { target: "github:o/r#1", status: "merged" } },
] as unknown as readonly EventOf<ItemShape>[];

/** An item a watch rule resolved, opened again by the person, then the same status reported again: it isn't new, so it resolves nothing. */
const REPORTED_AGAIN: readonly Readonly<{ name: string; model: ItemShape; log: readonly EventOf<ItemShape>[] }>[] = [
  {
    name: "the spec's",
    model: SPEC.item,
    log: [
      REPORTED_THEN_LINKED[0]?.log[1],
      { verb: "observe", by: "external:gh", in: "a0000001", args: { target: "github:o/r#1", status: "merged" } },
      { verb: "reopen", by: "user", in: "a0000001", item: 1 },
      { verb: "observe", by: "external:gh", in: "a0000001", args: { target: "github:o/r#1", status: "merged" } },
    ] as unknown as readonly EventOf<ItemShape>[],
  },
  {
    name: "the fixture's, with other names",
    model: RENAMED_ITEM,
    log: [
      REPORTED_THEN_LINKED[1]?.log[1],
      { verb: "spot", by: "outsider:other", in: "a0000001", args: { aim: "ticket:o/r#1", reading: "landed" } },
      { verb: "revive", by: "human", in: "a0000001", item: 1 },
      { verb: "spot", by: "outsider:other", in: "a0000001", args: { aim: "ticket:o/r#1", reading: "landed" } },
    ] as unknown as readonly EventOf<ItemShape>[],
  },
];

/**
 * An item a watch rule resolved, opened again by the person, then its
 * link to the target taken off and added again: the target's status has
 * acted on the item already, so the link resolves nothing. A second link,
 * to a target of a type with no status that resolves, keeps the item from
 * being left with no link of the relation, which the model refuses.
 */
const RELINKED: readonly Readonly<{ name: string; model: ItemShape; log: readonly EventOf<ItemShape>[] }>[] = [
  {
    name: "the spec's",
    model: SPEC.item,
    log: [
      {
        verb: "raise",
        by: "agent:main",
        in: "a0000001",
        args: {
          preset: "review",
          owner: "agent:main",
          summary: "A pull request to review",
          links: [
            { rel: "about", to: "github:o/r#1" },
            { rel: "about", to: "shell:b3f1" },
          ],
        },
      },
      { verb: "observe", by: "external:gh", in: "a0000001", args: { target: "github:o/r#1", status: "merged" } },
      { verb: "reopen", by: "user", in: "a0000001", item: 1 },
      { verb: "link", by: "agent:main", in: "a0000001", item: 1, args: { link: { rel: "about", to: "github:o/r#1", remove: true } } },
      { verb: "link", by: "agent:main", in: "a0000001", item: 1, args: { link: { rel: "about", to: "github:o/r#1" } } },
    ] as unknown as readonly EventOf<ItemShape>[],
  },
  {
    name: "the fixture's, with other names",
    model: RENAMED_ITEM,
    log: [
      {
        verb: "file",
        by: "bot:main",
        in: "a0000001",
        args: {
          template: "check",
          owner: "bot:main",
          summary: "A thing to settle",
          links: [
            { rel: "concerns", to: "ticket:o/r#1" },
            { rel: "concerns", to: "job:b3f1" },
          ],
        },
      },
      { verb: "spot", by: "outsider:other", in: "a0000001", args: { aim: "ticket:o/r#1", reading: "landed" } },
      { verb: "revive", by: "human", in: "a0000001", item: 1 },
      { verb: "tie", by: "bot:main", in: "a0000001", item: 1, args: { link: { rel: "concerns", to: "ticket:o/r#1", remove: true } } },
      { verb: "tie", by: "bot:main", in: "a0000001", item: 1, args: { link: { rel: "concerns", to: "ticket:o/r#1" } } },
    ] as unknown as readonly EventOf<ItemShape>[],
  },
];

describe("the fold on input of any shape", () => {
  for (const { name, model } of MODELS) {
    test(`never throws, over ${name} item model, whatever a log's events name, and judges each as the fold's verdicts must`, () => {
      fc.assert(
        fc.property(fc.array(fc.oneof(eventArb(model), wildEventArb(model)), { maxLength: 20 }), (log) => {
          expect(verdictFaults(model, log)).toEqual([]);
        }),
        { numRuns: 300 },
      );
    });
  }

  for (const { name, model, log } of REPORTED_THEN_LINKED) {
    test(`judges each event once, over ${name} item model, where a report lands before an item links to its target, and the watch rule's resolve besides`, () => {
      expect(acceptedCount(fold(model, log))).toBe(log.length + 1);
      expect(verdictFaults(model, log)).toEqual([]);
    });
  }

  for (const { name, model, log } of REPORTED_ON_TWO) {
    test(`judges a report that names no item once on each item watching its target, over ${name} item model`, () => {
      expect(boardAccepted(fold(model, log)).slice(2).map((accepted) => accepted.item)).toEqual([1, 2]);
      expect(verdictFaults(model, log)).toEqual([]);
    });
  }

  for (const { name, model, log } of CLOSED_THEN_REPORTED) {
    test(`judges a report that names no item once, naming none, where the item linked to its target is closed, over ${name} item model`, () => {
      expect(verdictFaults(model, log)).toEqual([]);
      expect(boardAccepted(fold(model, log)).map((accepted) => accepted.item)).toStrictEqual([1, 1, undefined]);
    });
  }

  for (const { name, model, log } of RESOLVED_REOPENED_NOTED) {
    test(`resolves an item by its watch rule once, leaving it open once the person reopens it and notes it, over ${name} item model`, () => {
      const board = fold(model, log);

      expect(verdictFaults(model, log)).toEqual([]);
      expect(acceptedCount(board)).toBe(log.length + 1);
      expect(itemAt(board, 1)?.resolution).toBeUndefined();
    });
  }

  test("judges a report that undoes its target's status on the items it opens again and the others watching, over the spec's item model", () => {
    const model: ItemShape = SPEC.item;
    const board = fold(model, UNDONE_ON_TWO);
    const last = UNDONE_ON_TWO.at(-1);

    expect(verdictFaults(model, UNDONE_ON_TWO)).toEqual([]);
    expect(
      boardAccepted(board)
        .filter((accepted) => accepted.event === last)
        .map((accepted) => accepted.item),
    ).toStrictEqual([1, 2]);
    expect(itemAt(board, 1)?.resolution?.outcome).toBe("done");
  });

  for (const { name, model, log } of REPORTED_AGAIN) {
    test(`resolves nothing on a report of the status its target holds already, over ${name} item model`, () => {
      const board = fold(model, log);

      expect(verdictFaults(model, log)).toEqual([]);
      expect(acceptedCount(board)).toBe(log.length + 1);
      expect(itemAt(board, 1)?.resolution).toBeUndefined();
    });
  }

  for (const { name, model, log } of RELINKED) {
    test(`resolves nothing on a link added again to a target whose status has acted on the item, over ${name} item model`, () => {
      const board = fold(model, log);

      expect(verdictFaults(model, log)).toEqual([]);
      expect(acceptedCount(board)).toBe(log.length + 1);
      expect(itemAt(board, 1)?.resolution).toBeUndefined();
    });
  }
});

describe("the fold's invariants", () => {
  for (const { name, model } of MODELS) {
    describe(`over ${name} item model`, () => {
      test("1. every item has exactly one kind, one owner and one state, each the model's", () => {
        fc.assert(
          fc.property(logArb(model), (log) =>
            boardItems(fold(model, log)).every(
              (item) =>
                Object.hasOwn(model.kinds, item.kind) &&
                model.actors.includes(classOf(item.owner)) &&
                (model.kinds[item.kind]?.states ?? []).includes(item.state),
            ),
          ),
          RUNS,
        );
      });

      test("1a. no item on the board breaks one of the model's invariants, whoever's events, the tool's actor's among them, built it", () => {
        const agent = model.actors.find((actor) => actor !== model.person && actor !== model.observer) ?? "";
        const byTool = logArb(model).map((log) =>
          log.map((entry) => ("verb" in entry && classOf(entry.by) !== model.person ? { ...entry, by: `${agent}:main` } : entry)),
        );
        const unbroken = (log: readonly Entry<ItemShape>[]): boolean => {
          const board = fold(model, log);

          return boardItems(board).every((item) => brokenBy(model, board, item) === undefined);
        };

        fc.assert(fc.property(logArb(model), unbroken), RUNS);
        fc.assert(fc.property(byTool, unbroken), RUNS);
        expect(
          fc
            .sample(logArb(model), { numRuns: 300, seed: 5 })
            .some((log) =>
              boardItems(fold(model, log)).some(
                (item) => classOf(item.owner) === model.observer && model.states[item.state]?.category === "open",
              ),
            ),
        ).toBe(true);
      });

      test("2. an item is closed exactly when it has a resolution", () => {
        fc.assert(
          fc.property(logArb(model), (log) =>
            boardItems(fold(model, log)).every(
              (item) => (model.states[item.state]?.category === "closed") === (item.resolution !== undefined),
            ),
          ),
          RUNS,
        );
      });

      test("4. no relation the model holds acyclic holds a cycle", () => {
        const acyclic = Object.entries(model.relations)
          .filter(([, relation]) => relation.acyclic === true)
          .map(([rel]) => rel);

        fc.assert(
          fc.property(logArb(model), (log) => {
            const items = boardItems(fold(model, log));

            return acyclic.every((rel) => items.every((item) => !reaches(items, rel, item.id, item.id)));
          }),
          RUNS,
        );
      });

      test("5. an item's response after any log is its response at its raise, its own or its preset's default, with the options its last accepted event giving options gave, the default its last accepted event giving a default gave, and every letter it has had and doesn't hold retired", () => {
        const presetField = fieldOfType(model, FIELD_TYPE.preset) ?? FIELD_TYPE.preset;
        const responseField = fieldOfType(model, FIELD_TYPE.response) ?? FIELD_TYPE.response;
        /** What an event gives by its rule's argument of `type`; none where it gives none. */
        const argOf = (event: EventOf<ItemShape>, type: string): unknown =>
          event.args?.[Object.entries(model.events[event.verb]?.args ?? {}).find(([, each]) => each === type)?.[0] ?? ""];
        /** The options an event gives, by its rule's argument of the type options; none where it gives none. */
        const optionsOf = (event: EventOf<ItemShape>): unknown => argOf(event, ARG.options);
        const lettersIn = (options: unknown): readonly string[] =>
          Array.isArray(options) ? options.map((option) => (option as Readonly<{ letter: string }>).letter) : [];

        fc.assert(
          fc.property(logArb(model), (log) => {
            const board = fold(model, log);

            return boardAccepted(board).every((accepted) => {
              const args = accepted.event.args ?? {};
              const preset = args[presetField];
              const raised = (args[responseField] ??
                (typeof preset === "string" ? model.presets[preset]?.defaults?.[responseField] : undefined)) as Response | undefined;
              const item = boardItems(board).find((each) => each.id === accepted.item);
              const later = boardAccepted(board).filter((each) => each.item === accepted.item && each !== accepted);
              const given = later.map((each) => optionsOf(each.event)).filter((options) => options !== undefined);
              const options = given.at(-1) ?? raised?.options;
              const chosen = later.map((each) => argOf(each.event, ARG.letter)).filter((letter) => letter !== undefined).at(-1);
              const retired = [...new Set([raised?.options, ...given].flatMap(lettersIn))].filter((letter) => !lettersIn(options).includes(letter));
              const response = item?.response as Response | undefined;

              return (
                !(model.events[accepted.event.verb]?.effects ?? []).includes("create") ||
                item === undefined ||
                (raised === undefined
                  ? response === undefined
                  : isDeepStrictEqual(
                      { ...response, retired: [...(response?.retired ?? [])].toSorted() },
                      { ...raised, options, ...(chosen === undefined ? {} : { default: chosen }), retired: retired.toSorted() },
                    ))
              );
            });
          }),
          RUNS,
        );
      });

      test("6. the fold of a log equals its fold again, and the fold of a prefix then its rest", () => {
        fc.assert(
          fc.property(logArb(model), fc.nat(), (log, cut) => {
            const at = log.length === 0 ? 0 : cut % (log.length + 1);
            const whole = fold(model, log);

            return (
              isDeepStrictEqual(plainBoard(whole), plainBoard(fold(model, log))) &&
              isDeepStrictEqual(plainBoard(whole), plainBoard(foldOnto(model, fold(model, log.slice(0, at)), log.slice(at))))
            );
          }),
          RUNS,
        );
      });

      test("7. every id is the count of accepted raises up to and including its own", () => {
        fc.assert(
          fc.property(logArb(model), (log) => {
            const board = fold(model, log);

            return (
              isDeepStrictEqual(createdIds(model, board), boardItems(board).map((_, n) => n + 1)) &&
              boardItems(board).every((item, n) => item.id === n + 1)
            );
          }),
          RUNS,
        );
      });

      test("8. project equals the fold of the log with the pending events after it, and project of none is the fold", () => {
        fc.assert(
          fc.property(logArb(model), fc.array(pendingArb(model), { maxLength: 6 }), (log, pending) => {
            const board = fold(model, log);

            return (
              isDeepStrictEqual(plainBoard(project(model, board, pending)), plainBoard(fold(model, [...log, ...pending]))) &&
              project(model, board, []) === board
            );
          }),
          RUNS,
        );
      });

      test("9. the queued items are those an accepted pending event names, and with an event taken out, its item is as the fold alone has it", () => {
        /** Whether every item no accepted pending event names is as the fold alone has it. */
        const unnamedUnchanged = (
          board: Board<ItemShape>,
          pending: readonly (EventOf<ItemShape> | ItemWords)[],
        ): boolean => {
          const named = queued(model, board, pending);
          const projected = project(model, board, pending);

          return boardItems(board).every(
            (item) =>
              named.includes(item.id) ||
              isDeepStrictEqual(itemAt(projected, item.id), item),
          );
        };

        fc.assert(
          fc.property(logArb(model), fc.array(pendingArb(model), { maxLength: 6 }), (log, pending) => {
            const board = fold(model, log);
            const projected = project(model, board, pending);
            const accepted = boardAccepted(projected, acceptedCount(board));
            const named = [...new Set(accepted.flatMap((each) => each.names))].toSorted((a, b) => a - b);

            return (
              isDeepStrictEqual(queued(model, board, pending), named) &&
              unnamedUnchanged(board, pending) &&
              pending.every((_, n) => unnamedUnchanged(board, pending.toSpliced(n, 1)))
            );
          }),
          RUNS,
        );
      });

      test("10. a refusal names a head only for the person's event on an item it supersedes, the item's head as the board stood, and a refusal as option, edited or picks is the fault answerFault finds in its answer on the item it was judged on", () => {
        const rule = answerRuleOf(model);
        const item = fc.integer({ min: 1, max: 4 });
        // Answers the random questions, of options A and B, take or don't, as letters and as the person's words, in either case.
        const answers = fc.array(
          fc.oneof(
            fc.tuple(item, fc.constantFrom(["B"], ["C"], ["A", "B"])).map(
              ([id, letters]): Entry<ItemShape> => ({
                verb: rule?.verb ?? "",
                item: id,
                by: model.person,
                in: TURNS[1],
                args: { [rule?.outcomeArg ?? ""]: rule?.outcome ?? "", [rule?.payloadArg ?? ""]: { letters } },
              }),
            ),
            fc.tuple(item, fc.constantFrom("B", "b", "d", "a, b")).map(([id, words]): Entry<ItemShape> => ({ item: id, by: model.person, in: TURNS[1], words })),
          ),
          { maxLength: 4 },
        );
        const presetField = fieldOfType(model, FIELD_TYPE.preset) ?? FIELD_TYPE.preset;
        const responseField = fieldOfType(model, FIELD_TYPE.response) ?? FIELD_TYPE.response;
        /** The response of the item an event is judged on: a raise's own or its preset's default, else the item's, or its head's, on the board. */
        const responseOf = (before: Board<ItemShape>, refusal: Refusal<ItemShape>): unknown => {
          const args = ("verb" in refusal.event ? refusal.event.args : undefined) ?? {};
          const preset = args[presetField];
          const creates = "verb" in refusal.event && (model.events[refusal.event.verb]?.effects ?? []).includes("create");

          return creates
            ? (args[responseField] ?? (typeof preset === "string" ? model.presets[preset]?.defaults?.[responseField] : undefined))
            : itemAt(before, refusal.head ?? refusal.event.item)?.response;
        };
        /** Whether a refusal given on `before` names a head and a fault as the property says. */
        const holds = (before: Board<ItemShape>, refusal: Refusal<ItemShape>): boolean => {
          const response = responseOf(before, refusal) as Parameters<typeof answerFault>[1];
          const payload = "verb" in refusal.event ? refusal.event.args?.[rule?.payloadArg ?? ""] : undefined;

          return (
            (refusal.head === undefined ||
              (classOf(refusal.event.by) === model.person &&
                refusal.event.item !== undefined &&
                refusal.event.item !== refusal.head &&
                refusal.head === headOf(model, before, refusal.event.item))) &&
            (!["option", "edited", "picks"].includes(refusal.reason) || answerFault(payload, response) === refusal.reason)
          );
        };

        fc.assert(
          fc.property(logArb(model), answers, (log, after) =>
            [...log, ...after].reduce<Readonly<{ board: Board<ItemShape>; holds: boolean }>>(
              (sofar, entry) => {
                const board = step(model, sofar.board, entry);

                return { board, holds: sofar.holds && boardRefused(board, refusedCount(sofar.board)).every((refusal) => holds(sofar.board, refusal)) };
              },
              { board: emptyBoard<ItemShape>(), holds: true },
            ).holds,
          ),
          RUNS,
        );
      });

      test("11. the board's indexes, of the items linking to each target and the accepted events on, naming and of no item, are what a scan of its items and accepted events gives", () => {
        fc.assert(
          fc.property(removalLogArb(model), fc.array(pendingArb(model), { maxLength: 6 }), (log, pending) => {
            const board = fold(model, log);
            const projected = project(model, board, pending);

            return (
              isDeepStrictEqual(keptIndexes(board), scannedIndexes(board)) &&
              isDeepStrictEqual(keptIndexes(projected), scannedIndexes(projected))
            );
          }),
          RUNS,
        );
      });
    });
  }

  /**
   * Random logs, and now and then one with the agent's task for the person
   * in it, and later the agent's done on it, citing evidence or not: the
   * case invariant 3 allows, which random events alone seldom reach.
   */
  const raiserLogArb = (model: ItemShape): fc.Arbitrary<readonly Entry<ItemShape>[]> =>
    fc.oneof(
      { weight: 3, arbitrary: logArb(model) },
      {
        weight: 1,
        arbitrary: fc
          .tuple(logArb(model), logArb(model), fc.boolean())
          .map(([before, after, cites]): readonly Entry<ItemShape>[] => [
            ...before,
            task("user"),
            ...after,
            event("resolve", AGENT, {
              item: itemCount(fold(model, [...before, task("user")])),
              args: { outcome: "done", ...(cites ? { cites: "bash-output-1" } : {}) },
            }),
          ]),
      },
    );

  test("3. an agent's resolve on an item it doesn't own is refused, but the raiser's done on a task that cites evidence", () => {
    const model: ItemShape = SPEC.item;
    const agents = actorsOf(model).filter((actor) => classOf(actor) === "agent");

    fc.assert(
      fc.property(raiserLogArb(model), (log: readonly Entry<ItemShape>[]) => {
        const board = fold(model, log);
        const before = (n: number) => boardItems(fold(model, log.slice(0, n)));

        return log.every((entry, n) => {
          if (!("verb" in entry) || entry.verb !== "resolve" || !agents.includes(entry.by)) {
            return true;
          }
          const item = before(n).find((each) => each.id === entry.item);
          const isAccepted = boardAccepted(board).some((accepted) => accepted.event === entry);

          return (
            item === undefined ||
            owns(item, entry.by) ||
            !isAccepted ||
            (item["raised-by"] === entry.by &&
              item.kind === "task" &&
              entry.args?.["outcome"] === "done" &&
              typeof entry.args["cites"] === "string")
          );
        });
      }),
      RUNS,
    );
  });

  test("3. some agent's resolve on an item it doesn't own is accepted, so the property tests a case", () => {
    const model: ItemShape = SPEC.item;

    expect(
      fc.sample(raiserLogArb(model), { numRuns: 500, seed: 7 }).some((log) => {
        const board = fold(model, log);

        return boardAccepted(board).some(
          (accepted) =>
            accepted.event.verb === "resolve" &&
            classOf(accepted.event.by) === "agent" &&
            boardItems(board).some((item) => item.id === accepted.item && !owns(item, accepted.event.by)),
        );
      }),
    ).toBe(true);
  });

  for (const { name, model } of MODELS) {
    describe(`the random logs of ${name} item model reach every invariant's cases`, () => {
      const logs = fc.sample(logArb(model), { numRuns: 1000, seed: 3 });
      const boards = logs.map((log) => fold(model, log));
      const hasEffect = (verb: string, effect: string): boolean =>
        (model.events[verb]?.effects ?? []).some((each) => each === effect || Object.hasOwn(Object(each), effect));
      const closingOutcomes = Object.values(model.relations).flatMap((relation) =>
        relation.closes === undefined ? [] : [relation.closes.outcome],
      );

      test("some events are accepted, some refused, and some items close", () => {
        expect(boards.some((board) => boardAccepted(board).length > 3)).toBe(true);
        expect(boards.some((board) => boardRefused(board).length > 0)).toBe(true);
        expect(boards.some((board) => boardItems(board).some((item) => item.resolution !== undefined))).toBe(true);
      });

      test("some links are accepted, by a link event and by a raise's links field, and some refused as a cycle", () => {
        expect(boards.some((board) => boardAccepted(board).some((accepted) => hasEffect(accepted.event.verb, "link")))).toBe(true);
        expect(
          boards.some((board) =>
            boardAccepted(board).some(
              (accepted) =>
                hasEffect(accepted.event.verb, "create") &&
                Array.isArray(accepted.event.args?.[fieldOfType(model, FIELD_TYPE.links) ?? FIELD_TYPE.links]) &&
                (boardItems(board).find((item) => item.id === accepted.item)?.links.length ?? 0) > 0,
            ),
          ),
        ).toBe(true);
        expect(boards.some((board) => boardRefused(board).some((refusal) => refusal.reason === "cycle"))).toBe(true);
      });

      test("some link events that take a link off are accepted, so invariant 11 sees a linker dropped", () => {
        const removes = (args: Readonly<Record<string, unknown>> | undefined): boolean =>
          Object.values(args ?? {}).some((value) => typeof value === "object" && value !== null && "remove" in value && value.remove === true);
        const removals = fc.sample(removalLogArb(model), { numRuns: 300, seed: 3 }).map((log) => fold(model, log));

        expect(
          removals.some((board) =>
            boardAccepted(board).some((accepted) => hasEffect(accepted.event.verb, LINK) && removes(accepted.event.args)),
          ),
        ).toBe(true);
      });

      test("some raises of a preset that requires links are accepted", () => {
        const presetField = fieldOfType(model, FIELD_TYPE.preset) ?? FIELD_TYPE.preset;
        const requiring = Object.entries(model.presets)
          .filter(([, preset]) => preset.requires !== undefined)
          .map(([preset]) => preset);

        expect(
          requiring.every((preset) =>
            boards.some((board) =>
              boardItems(board).some((item) => (item as Readonly<Record<string, unknown>>)[presetField] === preset),
            ),
          ),
        ).toBe(true);
      });

      test("some raises supersede an item, which closes", () => {
        expect(
          boards.some((board) => boardItems(board).some((item) => closingOutcomes.includes(item.resolution?.outcome ?? ""))),
        ).toBe(true);
      });

      // The roles a relation's `by` names, by the outcome the relation closes its target with.
      const guardedBy = new Map(
        Object.values(model.relations).flatMap((relation) =>
          relation.closes === undefined || relation.by === undefined ? [] : [[relation.closes.outcome, relation.by] as const],
        ),
      );
      const guarded = [...guardedBy.keys()];
      const supersededBy = (board: Board<ItemShape>, by: (item: ItemOf<ItemShape>, actor: string) => boolean): boolean =>
        boardItems(board).some(
          (item) =>
            item.resolution !== undefined && guarded.includes(item.resolution.outcome) && by(item, item.resolution.by),
        );

      // A question raised after a random log by the model's own creating
      // event that can close another by a relation, a supersede, with the
      // response of options A and B, by `by`, owned by the person, with
      // `more` beside; for the cases a random log reaches too rarely for a
      // sample of any seed to be sure of them.
      const closingLinkArg = (rule: EventRule): string | undefined =>
        effectObjects(rule).find(
          (effect) => effect["link-to"] !== undefined && effect.rel !== undefined && model.relations[effect.rel]?.closes !== undefined,
        )?.["link-to"];
      const [raiseVerb, raiseRule] =
        Object.entries(model.events).find(([, each]) => creates(each) && closingLinkArg(each) !== undefined) ?? [];
      const closer = (raiseRule === undefined ? undefined : closingLinkArg(raiseRule)) ?? "";
      const [preset] =
        Object.entries(model.presets).find(([, each]) => model.kinds[each.kind]?.words === ANSWER_WORDS && each.requires === undefined) ?? [];
      const raiserClass = model.actors.find((actor) => actor !== model.person && actor !== model.observer) ?? "";
      const raiser = `${raiserClass}:main`;
      const asked = (by: string, more: Readonly<Record<string, Json>>): EventOf<ItemShape> => ({
        verb: raiseVerb ?? "",
        by,
        in: TURNS[0],
        args: {
          [fieldOfType(model, FIELD_TYPE.preset) ?? ""]: preset ?? "",
          owner: model.person,
          summary: "Which way to go",
          response: { picks: "one", options: [{ letter: "A", name: "First" }, { letter: "B", name: "Second" }] },
          ...more,
        },
      });

      test("some supersedes of an item a bare class raised, by another actor of that class, are refused as role", () => {
        // A random log holds one too rarely for a sample of any seed to be
        // sure of it, so each random log is followed by a question the
        // raisers' bare class raises and a raise by one of that class's
        // actors that supersedes it.
        const more = fc.sample(logArb(model), { numRuns: 50 }).map((log) => {
          const first = itemCount(fold(model, log)) + 1;

          return fold(model, [...log, asked(raiserClass, {}), asked(raiser, { [closer]: [first] })]);
        });

        expect(
          more.some((board) =>
            boardRefused(board).some((refusal) => {
              const raiser = boardItems(board).find((item) => item.id === refusal.target)?.["raised-by"];

              return (
                refusal.reason === "role" &&
                raiser !== undefined &&
                model.actors.includes(raiser) &&
                raiser !== refusal.event.by &&
                classOf(refusal.event.by) === raiser
              );
            }),
          ),
        ).toBe(true);
      });

      // Each words entry of the random logs, by whether its actor is of the person's class, with the verdict `step` gave it.
      const wordsVerdicts = logs.flatMap((log) =>
        log.reduce<
          Readonly<{
            board: Board<ItemShape>;
            verdicts: readonly Readonly<{ person: boolean; accepted: boolean; reason?: string }>[];
          }>
        >(
          (sofar, entry) => {
            const board = step(model, sofar.board, entry);
            const accepted = acceptedCount(board) > acceptedCount(sofar.board);

            return {
              board,
              verdicts: isWords(entry)
                ? [
                    ...sofar.verdicts,
                    {
                      person: classOf(entry.by) === model.person,
                      accepted,
                      ...(accepted ? {} : { reason: boardRefused(board).at(-1)?.reason }),
                    },
                  ]
                : sofar.verdicts,
            };
          },
          { board: emptyBoard<ItemShape>(), verdicts: [] },
        ).verdicts,
      );

      test("some of the person's words about an item are accepted, as the event the item's kind decides, and some refused", () => {
        expect([
          wordsVerdicts.some((verdict) => verdict.person && verdict.accepted),
          wordsVerdicts.some((verdict) => verdict.person && !verdict.accepted),
        ]).toEqual([true, true]);
      });

      test("some of the person's notes on a question are accepted, some on a superseded question go on to its head, and some answers are refused as option and some as picks", () => {
        const rule = answerRuleOf(model);
        const note = Object.values(model.controls).find((control) => control.form === WORDS_FORM);
        const noteRule = note === undefined ? undefined : model.events[note.event];
        const wordsArg = noteRule === undefined ? undefined : argOfType(noteRule, ARG_TYPE.words);
        const item = fc.integer({ min: 1, max: 4 });
        const noteOn = (id: number): EventOf<ItemShape> => ({ verb: note?.event ?? "", item: id, by: model.person, in: TURNS[1], args: { [wordsArg ?? ""]: "how would B work?" } });
        // An answer of letters the random questions, of options A and B, don't offer or pick too many of, and a note that asks a question.
        const more = fc.array(
          fc.oneof(
            fc.tuple(item, fc.constantFrom(["C"], ["A", "B"])).map(
              ([id, letters]): EventOf<ItemShape> => ({
                verb: rule?.verb ?? "",
                item: id,
                by: model.person,
                in: TURNS[1],
                args: { [rule?.outcomeArg ?? ""]: rule?.outcome ?? "", [rule?.payloadArg ?? ""]: { letters } },
              }),
            ),
            item.map(noteOn),
          ),
          { minLength: 1, maxLength: 4 },
        );
        const extended = fc.sample(fc.tuple(logArb(model), more), { numRuns: 1500, seed: 3 }).map(([log, after]) => fold(model, [...log, ...after]));
        // A note on a question closed by a relation, such as a supersede.
        // A random log closes one whose head picks as it does from the same
        // options too rarely for a sample of any seed to be sure of it, so
        // each random log is followed by a question raised and a second
        // that closes it by such a relation, with the same response, and
        // the note is on the first.
        const headed = fc.sample(logArb(model), { numRuns: 50 }).map((log) => {
          const first = itemCount(fold(model, log)) + 1;

          return fold(model, [...log, asked(raiser, {}), asked(raiser, { [closer]: [first] }), noteOn(first)]);
        });
        const answersIn = (board: Board<ItemShape>, id: number | undefined): boolean =>
          model.kinds[boardItems(board).find((each) => each.id === id)?.kind ?? ""]?.words === ANSWER_WORDS;
        const notes = (board: Board<ItemShape>) =>
          boardAccepted(board).filter((accepted) => accepted.event.verb === note?.event && classOf(accepted.event.by) === model.person && answersIn(board, accepted.event.item));

        expect({
          onQuestion: extended.some((board) => notes(board).some((accepted) => accepted.item === accepted.event.item)),
          onHead: headed.some((board) => notes(board).some((accepted) => accepted.item !== accepted.event.item)),
          option: extended.some((board) => boardRefused(board).some((refusal) => refusal.reason === "option")),
          picks: extended.some((board) => boardRefused(board).some((refusal) => refusal.reason === "picks")),
        }).toEqual({ onQuestion: true, onHead: true, option: true, picks: true });
      });

      test("words about an item from an actor who isn't the person are each refused as role, and some are drawn", () => {
        const others = wordsVerdicts.filter((verdict) => !verdict.person);

        expect([others.length > 0, others.every((verdict) => !verdict.accepted && verdict.reason === "role")]).toEqual([
          true,
          true,
        ]);
      });

      test("some supersedes are by the item's raiser and accepted, some by the person and accepted, and some by another agent and refused as role, naming the item", () => {
        expect(guarded.length).toBeGreaterThan(0);
        expect(boards.some((board) => supersededBy(board, (item, actor) => item["raised-by"] === actor))).toBe(true);
        expect(
          boards.some((board) =>
            supersededBy(board, (item, actor) => item["raised-by"] !== actor && classOf(actor) === model.person),
          ),
        ).toBe(true);
        expect(
          boards.some((board) =>
            boardRefused(board).some(
              (refusal) =>
                refusal.reason === "role" &&
                refusal.target !== undefined &&
                classOf(refusal.event.by) !== model.person &&
                boardItems(board).find((item) => item.id === refusal.target)?.["raised-by"] !== refusal.event.by,
            ),
          ),
        ).toBe(true);
      });

      test("each item a relation with roles closed was closed by an actor holding one of them on it", () => {
        expect(
          boards.every((board) =>
            boardItems(board).every((item) => {
              const by = item.resolution === undefined ? undefined : guardedBy.get(item.resolution.outcome);

              return (
                item.resolution === undefined ||
                by === undefined ||
                rolesOf(model, item, item.resolution.by).some((role) => by.includes(role))
              );
            }),
          ),
        ).toBe(true);
      });

      test("some turn ends withdraw what a session event covers, which the same log with no final responses leaves open", () => {
        const unanswered = (log: readonly Entry<ItemShape>[]): readonly Entry<ItemShape>[] =>
          log.map((entry) => ("ended" in entry ? { ...entry, answered: false } : entry));

        expect(
          logs.some((log, n) => !isDeepStrictEqual(boardItems(boards[n] ?? emptyBoard()), boardItems(fold(model, unanswered(log))))),
        ).toBe(true);
      });

      test("some pending events are accepted, and name items", () => {
        const pendings = fc.sample(fc.array(eventArb(model), { maxLength: 6 }), { numRuns: 500, seed: 5 });

        expect(
          boards.some((board, n) => queued(model, board, pendings[n] ?? []).length > 0),
        ).toBe(true);
      });
    });
  }
});
