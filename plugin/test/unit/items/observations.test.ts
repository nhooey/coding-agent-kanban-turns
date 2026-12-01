// What the harness and the trackers report reaches the fold as
// observations: an `observe` in the log, judged on each item it watches,
// and the statuses read live, the fold's second input, which no log keeps,
// each stepped in after the turn it was first read in. A target's watch
// rule, in the spec, turns a status into a resolve or an unblocking, with
// no code for any one target, and a status resolves an item once. And the
// question the harness asked and the user answered, recorded born closed.

import { describe, test } from "node:test";
import { expect } from "expect";
import fc from "fast-check";

import { boardAccepted, boardItems, boardRefused, itemAt } from "../../../src/items/board.ts";
import type { Board, Entry } from "../../../src/items/board.ts";
import { derived, silenceOf } from "../../../src/items/derived.ts";
import { fold, foldStatuses, logOf, whereLogStood } from "../../../src/items/fold.ts";
import { latestStatuses, statusesOf, unreadText } from "../../../src/items/statuses.ts";
import { turnsOf } from "../../../src/harness/claude-code.ts";
import { SPEC } from "../../../src/protocol/spec.ts";
import { answeredQuestion } from "../../../src/protocol/targets.ts";
import { foldedReads, mergedOf, withKept } from "../../../src/views/pane-refresh.ts";
import { INITIAL_PANE, step } from "../../../src/views/pane-state.ts";
import type { ItemShape, Json, KnownRead, PaneState, Settings, StatusRead, Turn } from "../../../types/index.d.ts";
import { AGENT, TURNS, event, task } from "../../fixtures/events.ts";
import { RENAMED_ITEM } from "../../fixtures/item-spec.ts";
import { LINEAR_GROWTH, growth } from "../../fixtures/growth.ts";
import { human, toolAnswer, toolCall } from "../../fixtures/records.ts";
import { SETTINGS } from "../../fixtures/settings.ts";
import { plainBoard } from "../../fixtures/boards.ts";

const MODEL = SPEC.item;
const [FIRST, SECOND, THIRD, FOURTH] = TURNS;
const PULL = "github:o/r#1";
const SHELL = "shell:b3f1";
const GITHUB = "external:github";
const HARNESS = "external:claude-code";

/** A turn's end, answered. */
const end = (turn: string): Entry => ({ ended: turn, answered: true });

/** The agent's review of the pull requests, the person's to do. */
const reviewOf = (targets: readonly string[]) =>
  event("raise", AGENT, { args: { preset: "review", summary: "Look it over", links: targets.map((to) => ({ rel: "about", to })) } });
const review = (target = PULL) => reviewOf([target]);

/** The agent's approval about the pull request, a question the person answers. */
const approval = event("raise", AGENT, {
  args: { preset: "approval", summary: "Merge it?", links: [{ rel: "about", to: PULL }] },
});

/** An observation of `target` in the log, by `by`, with `status` where given. */
const observe = (
  target: string,
  status?: string,
  fields: Readonly<{ by?: string; at?: string; in?: string; item?: number; evidence?: string }> = {},
) =>
  event("observe", fields.by ?? HARNESS, {
    args: { target, ...(status === undefined ? {} : { status }) },
    evidence: fields.evidence ?? "record-1",
    in: fields.in ?? SECOND,
    ...(fields.at === undefined ? {} : { at: fields.at }),
    ...(fields.item === undefined ? {} : { item: fields.item }),
  });

/** A status `gh` read of the pull request, first read in the turn `turn`. */
const read = (status: string, word: string, target = PULL, at?: string, turn: string = SECOND): StatusRead => ({
  target,
  by: GITHUB,
  status,
  word,
  ...(at === undefined ? {} : { at }),
  evidence: "gh api graphql",
  in: turn,
});

/** What the pane keeps before any read. */
const NOTHING_KEPT = { merged: [], closed: [] };

/** The first item a board holds; none for no board. */
const firstItem = <M extends ItemShape>(board: Board<M> | undefined) => (board === undefined ? undefined : itemAt(board, 1));

/** The board a log folds to under any model, its entries the spec's events. */
const foldIn = (model: ItemShape, log: readonly Entry[]) => fold<ItemShape>(model, log as readonly Entry<ItemShape>[]);

/** The board a log folds to with the statuses read live. */
const withLive = (log: readonly Entry[], reads: readonly StatusRead[], model: ItemShape = MODEL) =>
  foldStatuses<ItemShape>(model, log as readonly Entry<ItemShape>[], statusesOf(model, reads).known);

describe("a status read live", () => {
  test("a merged pull request closes the review about it as done, by the observer, in the turn it was read, citing the read", () => {
    const board = withLive([review()], [read("merged", "MERGED")]);

    expect(boardItems(board)[0]).toMatchObject({
      state: "closed",
      resolution: { outcome: "done", by: GITHUB, in: SECOND, evidence: "gh api graphql" },
    });
  });

  test("a closed pull request closes the review about it as dropped", () => {
    expect(firstItem(withLive([review()], [read("closed", "CLOSED")]))).toMatchObject({
      state: "closed",
      resolution: { outcome: "dropped", by: GITHUB },
    });
  });

  test("an open pull request closes nothing, though the review is watched", () => {
    const board = withLive([review()], [read("open", "OPEN")]);

    expect(boardItems(board)[0]?.state).toBe("open");
    expect(derived(MODEL, board, 1, {})["watched"]).toBe(true);
  });

  test("a status that can't be read closes nothing and reopens nothing, and says why", () => {
    const unreadable: StatusRead = { target: PULL, by: GITHUB, unreadable: "gh gave no answer" };
    const statuses = statusesOf(MODEL, [unreadable]);

    expect(statuses.known.size).toBe(0);
    expect(statuses.unread).toEqual([{ target: PULL, why: ["gh gave no answer"] }]);
    expect(plainBoard(foldStatuses(MODEL, [review()], statuses.known))).toEqual(plainBoard(fold(MODEL, [review()])));
    expect(unreadText(statuses.unread)).toBe("Couldn't read the status of github:o/r#1, so it closes nothing: gh gave no answer.");
    expect(unreadText([])).toBe("");
  });

  test("never answers a question: an approval about a merged pull request stays open", () => {
    const board = withLive([approval], [read("merged", "MERGED")]);

    expect(boardItems(board)[0]?.state).toBe("open");
    expect(boardRefused(board)).toEqual([]);
  });

  test("never answers a question, even where a status resolves the question's preset with an outcome the question holds", () => {
    const model: ItemShape = {
      ...RENAMED_ITEM,
      targets: {
        ...RENAMED_ITEM.targets,
        ticket: {
          of: "artefact",
          form: "ticket:<owner>/<repo>#<number>",
          source: "pull-request",
          statuses: {
            live: { category: "open", reads: ["OPEN"] },
            landed: { category: "closed", reads: ["MERGED"], resolves: { rel: "concerns", outcome: "retracted", preset: "choice" } },
          },
        },
      },
    };
    const choice = event("file", "bot:main", {
      args: { template: "choice", summary: "Which?", links: [{ rel: "concerns", to: "ticket:o/r#1" }] },
    });
    const live = withLive([choice], [{ target: "ticket:o/r#1", by: "outsider:github", status: "landed", word: "MERGED", in: SECOND }], model);
    const logged = foldIn(model, [choice, event("spot", "outsider:github", { args: { aim: "ticket:o/r#1", reading: "landed" }, in: SECOND })]);

    expect(model.kinds["query"]?.outcomes).toContain("retracted");
    expect([firstItem(live)?.state, firstItem(logged)?.state]).toEqual(["todo", "todo"]);
    expect([boardRefused(live), boardRefused(logged)]).toEqual([[], []]);
  });

  test("watches only what links to its target by a relation its watch rules act through", () => {
    const blocked = task(AGENT, { links: [{ rel: "blocked-by", to: PULL }] });
    const about = task(AGENT, { links: [{ rel: "about", to: PULL }] });
    const board = withLive([blocked, about, review("github:o/r#2")], [read("merged", "MERGED")]);

    expect(boardItems(board).map((item) => item.state)).toEqual(["open", "open", "open"]);
    expect(boardAccepted(board).at(-1)?.item).toBe(1);
    expect(derived(MODEL, board, 1, {})["blocked"]).toBe(false);
    expect([derived(MODEL, board, 2, {})["watched"], derived(MODEL, board, 3, {})["watched"]]).toEqual([false, false]);
  });

  test("an item about several targets resolves once every one resolves it the same way, and not where their outcomes differ", () => {
    const both = reviewOf([PULL, "github:o/r#2"]);

    expect(firstItem(withLive([both], [read("merged", "MERGED")]))?.state).toBe("open");
    expect(firstItem(withLive([both], [read("merged", "MERGED"), read("merged", "MERGED", "github:o/r#2")]))).toMatchObject({
      state: "closed",
      resolution: { outcome: "done" },
    });
    expect(firstItem(withLive([both], [read("merged", "MERGED"), read("closed", "CLOSED", "github:o/r#2")]))?.state).toBe("open");
  });

  test("a read a final status gave outranks an open one, whatever order the reads came in", () => {
    const reads = [read("open", "OPEN", PULL, "2026-11-28T10:00:00Z"), read("merged", "MERGED", PULL, "2026-11-28T09:00:00Z")];

    expect(statusesOf(MODEL, reads).known.get(PULL)?.status).toBe("merged");
    expect(statusesOf(MODEL, reads.toReversed()).known.get(PULL)?.status).toBe("merged");
    expect(statusesOf(MODEL, [read("open", "OPEN", PULL, "2026-11-28T09:00:00Z"), read("open", "OPEN", PULL, "2026-11-28T10:00:00Z")]).known.get(PULL)?.at).toBe(
      "2026-11-28T10:00:00Z",
    );
    expect(statusesOf(MODEL, [{ target: PULL, by: GITHUB, unreadable: "timed out" }, read("open", "OPEN")]).unread).toEqual([]);
  });

  test("folding a log with the statuses known gives the same items whatever order the statuses arrived in, one target read both closed and merged among them", () => {
    const targets = ["github:o/r#1", "github:o/r#2", "github:o/r#3"];
    const readArb: fc.Arbitrary<StatusRead> = fc.oneof(
      fc
        .tuple(
          fc.constantFrom(...targets),
          fc.constantFrom(["open", "OPEN"], ["merged", "MERGED"], ["closed", "CLOSED"]),
          fc.integer({ min: 0, max: 9 }),
          fc.constantFrom(SECOND, THIRD),
        )
        .map(([target, [status = "", word = ""], minute, turn]) => read(status, word, target, `2026-11-28T10:0${minute}:00Z`, turn)),
      fc.constantFrom(...targets).map((target): StatusRead => ({ target, by: GITHUB, unreadable: "gh gave no answer" })),
    );
    const log: readonly Entry[] = [...targets.map((target) => review(target)), reviewOf(targets), end(FIRST), end(SECOND)];
    const both = [read("closed", "CLOSED", PULL, "2026-11-28T10:01:00Z"), read("merged", "MERGED", PULL, "2026-11-28T10:01:00Z")];

    expect(boardItems(withLive(log, both))).toEqual(boardItems(withLive(log, both.toReversed())));
    fc.assert(
      fc.property(
        fc.array(readArb, { maxLength: 8 }).chain((reads) => fc.tuple(fc.constant(reads), fc.shuffledSubarray(reads, { minLength: reads.length }))),
        ([reads, shuffled]) => {
          expect(boardItems(withLive(log, shuffled))).toEqual(boardItems(withLive(log, reads)));
        },
      ),
    );
  });

  test("a finished shell, known through the statuses given, unblocks its item", () => {
    const blocked = task(AGENT, { links: [{ rel: "blocked-by", to: SHELL }] });
    const shell: StatusRead = { target: SHELL, by: HARNESS, status: "completed", word: "completed", in: SECOND };

    expect(derived(MODEL, fold(MODEL, [blocked]), 1, { statuses: new Map([[SHELL, "completed"]]) })["blocked"]).toBe(false);
    expect(derived(MODEL, withLive([blocked], [shell]), 1, {})["blocked"]).toBe(false);
    expect(derived(MODEL, fold(MODEL, [blocked]), 1, {})["blocked"]).toBe(true);
  });

  test("a review about a pull request and a branch resolves by the pull request alone: a link whose target's status resolves nothing counts for nothing", () => {
    const board = withLive([reviewOf([PULL, "branch:fix-it"])], [read("merged", "MERGED")]);

    expect(boardItems(board)[0]).toMatchObject({ state: "closed", resolution: { outcome: "done", by: GITHUB } });
    expect(firstItem(fold(MODEL, [reviewOf([PULL, "branch:fix-it"]), observe(PULL, "merged", { by: GITHUB })]))?.state).toBe("closed");
  });

  test("steps many statuses read live, spread over the turns, onto a log in time linear in them", () => {
    const turns = 8;
    const turnOf = (k: number) => `t${String(k % turns).padStart(7, "0")}`;
    const sized = (n: number) => ({
      log: [...[0, 1, 2, 3].map((k) => review(`github:o/r#${k}`)), ...Array.from({ length: turns }, (_, k) => end(turnOf(k)))] as readonly Entry[],
      reads: Array.from({ length: n }, (_, k): StatusRead => ({
        target: `github:o/r#${k}`,
        by: GITHUB,
        status: k % 2 === 0 ? "open" : "merged",
        word: "x",
        in: turnOf(k),
        stood: { in: turnOf(k), held: 0 },
      })),
    });
    const run = ({ log, reads }: ReturnType<typeof sized>) => foldStatuses(MODEL, log, statusesOf(MODEL, reads).known);
    const grew = growth(run, sized, 400, { repeats: 4 });

    expect(boardItems(run(sized(4))).map((item) => item.state)).toEqual(["open", "closed", "open", "closed"]);
    expect(grew).toBeGreaterThan(LINEAR_GROWTH.least);
    expect(grew).toBeLessThan(LINEAR_GROWTH.most);
  });
});

describe("a status resolves an item once", () => {
  const reopen = (turn: string) => event("reopen", "user", { item: 1, in: turn });

  test("in the log: the user's later reopen holds, as the same status again resolves nothing", () => {
    const log: readonly Entry[] = [
      review(),
      end(FIRST),
      observe(PULL, "merged", { by: GITHUB, in: SECOND }),
      end(SECOND),
      reopen(THIRD),
      end(THIRD),
      observe(PULL, "merged", { by: GITHUB, in: FOURTH }),
      observe(PULL, "closed", { by: GITHUB, in: FOURTH }),
    ];
    const board = fold(MODEL, log);

    expect(firstItem(fold(MODEL, log.slice(0, 4)))?.state).toBe("closed");
    expect(boardItems(board)[0]?.state).toBe("open");
    expect(boardRefused(board)).toEqual([]);
  });

  test("read live: a read stepped in after the turn it was first read in, before the user's reopen, which holds at a later fold and a reload", () => {
    const log: readonly Entry[] = [review(), end(FIRST), end(SECOND), reopen(THIRD), end(THIRD)];
    const first = read("merged", "MERGED", PULL, "2026-11-28T10:00:00Z", SECOND);
    const again = read("merged", "MERGED", PULL, "2026-11-28T11:00:00Z", FOURTH);
    const kept = withKept(withKept(NOTHING_KEPT, [first], TURNS), [again], TURNS).merged;

    expect(kept).toEqual([first]);
    expect(firstItem(withLive(log, kept))?.state).toBe("open");
    expect(plainBoard(withLive(log, kept))).toEqual(plainBoard(withLive(log, JSON.parse(JSON.stringify(kept)) as readonly StatusRead[])));
    expect(firstItem(withLive(log.slice(0, 3), kept))?.state).toBe("closed");
  });

  test("read live in the turn the user reopens in: stepped in where the log stood, so a reopen sent after the read holds, and one before it doesn't", () => {
    const reopenAfter: readonly Entry[] = [review(), end(FIRST), observe("shell:b1", "running", { in: SECOND }), reopen(SECOND)];
    const reopenBefore: readonly Entry[] = [review(), end(FIRST), reopen(SECOND), observe("shell:b1", "running", { in: SECOND })];
    const stood = (held: number): StatusRead => ({ ...read("merged", "MERGED"), stood: { in: SECOND, held } });

    expect(firstItem(withLive(reopenAfter, [stood(1)]))?.state).toBe("open");
    expect(boardRefused(withLive(reopenAfter, [stood(1)]))).toEqual([]);
    expect(firstItem(withLive(reopenBefore, [stood(2)]))?.state).toBe("closed");
    expect(boardRefused(withLive(reopenBefore, [stood(2)])).map((refusal) => refusal.reason)).not.toEqual([]);
    expect(firstItem(withLive(reopenAfter, [read("merged", "MERGED")]))?.state).toBe("closed");
    expect(firstItem(withLive(reopenAfter, [stood(9)]))?.state).toBe("closed");
  });

  test("read live while a turn runs that holds no entry yet: stepped in after the turn before's end, the reopen the turn sends later holding", () => {
    const read2 = { ...read("merged", "MERGED"), stood: { in: FIRST, held: 2 } };

    expect(firstItem(withLive([review(), end(FIRST)], [read2]))).toMatchObject({ state: "closed", resolution: { in: SECOND } });
    expect(firstItem(withLive([review(), end(FIRST), reopen(SECOND)], [read2]))?.state).toBe("open");
  });

  test("read live, kept by the pane with where the log stood, folds the same after a reload, the reopen sent after it holding", () => {
    const log: readonly Entry[] = [review(), end(FIRST), reopen(SECOND)];
    const stamped: StatusRead = { ...read("merged", "MERGED"), stood: { in: FIRST, held: 2 } };
    const kept = withKept(NOTHING_KEPT, [stamped], TURNS).merged;

    expect(kept).toEqual([stamped]);
    expect(firstItem(withLive(log, JSON.parse(JSON.stringify(kept)) as readonly StatusRead[]))?.state).toBe("open");
  });

  test("read live in another conversation, kept by the pane after a clear or a resume, is dropped: the log holds no turn its stamp names", () => {
    const log: readonly Entry[] = [review(), end(FIRST), reopen(SECOND), end(SECOND)];
    const old: StatusRead = { ...read("merged", "MERGED", PULL, undefined, "zzzz9999"), stood: { in: "zzzz9998", held: 3 } };
    const kept = withKept(NOTHING_KEPT, [old], ["zzzz9998", "zzzz9999"]).merged;

    expect(plainBoard(withLive(log, kept))).toEqual(plainBoard(fold(MODEL, log)));
    expect(plainBoard(withLive([review(), end(FIRST)], kept))).toEqual(plainBoard(fold(MODEL, [review(), end(FIRST)])));
  });

  test("read live in another conversation, its pull request asked about again in this one: the list path and the fold settle the review alike once it's read here", () => {
    const turn = (id: string, events: readonly Entry[] = []) =>
      ({ id, prompt: { owner: "user", text: "" }, replies: [], decide: [], messages: [], ...(events.length === 0 ? {} : { events }) }) as unknown as Turn;
    const turns = [turn(FIRST, [review()]), turn(SECOND)];
    const log = logOf(turns, SECOND) as readonly Entry[];
    const old = { ...read("merged", "MERGED", PULL, undefined, "zzzz9999"), stood: { in: "zzzz9998", held: 3 } } as KnownRead;
    const elsewhere: PaneState = { ...INITIAL_PANE, merged: [old] };
    const here: StatusRead = { ...read("merged", "MERGED", PULL, undefined, SECOND), stood: { in: FIRST, held: 2 } };
    const now = step(elsewhere, { type: "statuses-found", reads: [here], over: [FIRST, SECOND] }).state;
    const settled = (state: PaneState) => [mergedOf(state, turns).has("o/r#1"), firstItem(withLive(log, foldedReads(state, [], [FIRST, SECOND])))?.state];

    expect(settled(elsewhere)).toEqual([false, "open"]);
    expect(now.merged).toEqual([old, here]);
    expect(settled(now)).toEqual([true, "closed"]);
  });

  test("where the log stood once the turns were read: the latest turn and its events, else the turn before with its end; none with no turn", () => {
    const turn = (id: string, events = 0) => ({
      id,
      prompt: { owner: "user", text: "" },
      replies: [],
      decide: [],
      messages: [],
      ...(events === 0 ? {} : { events: Array.from({ length: events }, () => observe("shell:b1", "running", { in: id })) }),
    });
    const turns = [turn(FIRST, 2), turn(SECOND, 3)] as unknown as readonly Turn[];
    const empty = [turn(FIRST, 2), turn(SECOND)] as unknown as readonly Turn[];

    expect(whereLogStood([])).toBeUndefined();
    expect(whereLogStood(turns)).toEqual({ in: SECOND, stood: { in: SECOND, held: 3 } });
    expect(whereLogStood(empty)).toEqual({ in: SECOND, stood: { in: FIRST, held: 3 } });
    expect(whereLogStood(empty.slice(1))).toEqual({ in: SECOND });
    expect(logOf(empty, SECOND).length).toBe(3);
  });

  test("a status known before a review is raised about its target resolves the review, once, in the turn the review was raised", () => {
    const later = event("raise", AGENT, {
      in: SECOND,
      args: { preset: "review", summary: "Look it over", links: [{ rel: "about", to: PULL }] },
    });
    const merged = observe(PULL, "merged", { by: GITHUB, in: FIRST, evidence: "record-7" });
    const log: readonly Entry[] = [merged, end(FIRST), later, end(SECOND), reopen(THIRD), end(THIRD), observe(PULL, "merged", { by: GITHUB, in: FOURTH })];

    expect(firstItem(fold(MODEL, log.slice(0, 3)))).toMatchObject({
      state: "closed",
      resolution: { outcome: "done", by: GITHUB, in: SECOND, evidence: "record-7" },
    });
    expect(firstItem(fold(MODEL, log))?.state).toBe("open");
    expect(boardRefused(fold(MODEL, log))).toEqual([]);
    expect(firstItem(withLive([end(FIRST), later], [read("merged", "MERGED", PULL, undefined, FIRST)]))?.state).toBe("closed");
  });

  test("a status known before an item's link to its target is added resolves the item when the link is added", () => {
    const plain = event("raise", AGENT, { args: { preset: "review", summary: "Look it over", links: [{ rel: "about", to: "github:o/r#2" }] } });
    const linked = event("link", AGENT, { item: 1, in: SECOND, args: { link: { rel: "about", to: PULL } } });
    const log: readonly Entry[] = [plain, observe(PULL, "merged", { by: GITHUB, in: FIRST }), observe("github:o/r#2", "merged", { by: GITHUB, in: FIRST })];

    expect(firstItem(fold(MODEL, log))?.state).toBe("closed");
    expect(firstItem(fold(MODEL, [plain, observe(PULL, "merged", { by: GITHUB, in: FIRST })]))?.state).toBe("open");
    expect(firstItem(fold(MODEL, [plain, observe(PULL, "merged", { by: GITHUB, in: FIRST }), linked]))?.state).toBe("open");
    expect(firstItem(fold(MODEL, [plain, observe(PULL, "merged", { by: GITHUB, in: FIRST }), linked, observe("github:o/r#2", "merged", { by: GITHUB, in: SECOND })]))?.state).toBe(
      "closed",
    );
  });

  test("a status that acted on an item acts on it no more when a link to its target by another relation is added", () => {
    const blockedBy = event("link", AGENT, { item: 1, in: FOURTH, args: { link: { rel: "blocked-by", to: PULL } } });
    const log: readonly Entry[] = [review(), end(FIRST), observe(PULL, "merged", { by: GITHUB, in: SECOND }), end(SECOND), reopen(THIRD), end(THIRD), blockedBy];
    const board = fold(MODEL, log);

    expect(firstItem(fold(MODEL, log.slice(0, 3)))?.state).toBe("closed");
    expect(boardItems(board)[0]?.state).toBe("open");
    expect(boardItems(board)[0]?.links).toContainEqual({ rel: "blocked-by", to: PULL });
    expect(boardRefused(board)).toEqual([]);
  });

  test("a status that hasn't acted on an item, its target linked by another relation, acts once a link by its own relation is added", () => {
    const blocked = event("raise", AGENT, {
      args: { preset: "review", summary: "Look it over", links: [{ rel: "about", to: "branch:x" }, { rel: "blocked-by", to: PULL }] },
    });
    const about = event("link", AGENT, { item: 1, in: SECOND, args: { link: { rel: "about", to: PULL } } });
    const log: readonly Entry[] = [blocked, observe(PULL, "merged", { by: GITHUB, in: FIRST }), end(FIRST), about];

    expect(firstItem(fold(MODEL, log.slice(0, 3)))?.state).toBe("open");
    expect(firstItem(fold(MODEL, log))).toMatchObject({ state: "closed", resolution: { outcome: "done", by: GITHUB, in: SECOND } });
    expect(boardRefused(fold(MODEL, log))).toEqual([]);
  });

  test("a status that acted on an item acts on it no more when a link to its target is removed and added back", () => {
    const relink = (remove: boolean) =>
      event("link", AGENT, { item: 1, in: FOURTH, args: { link: { rel: "about", to: "github:o/r#2", ...(remove ? { remove } : {}) } } });
    const log: readonly Entry[] = [
      reviewOf([PULL, "github:o/r#2"]),
      end(FIRST),
      observe(PULL, "merged", { by: GITHUB, in: SECOND }),
      observe("github:o/r#2", "merged", { by: GITHUB, in: SECOND }),
      end(SECOND),
      reopen(THIRD),
      end(THIRD),
      relink(true),
      relink(false),
    ];
    const board = fold(MODEL, log);

    expect(firstItem(fold(MODEL, log.slice(0, 4)))?.state).toBe("closed");
    expect(boardItems(board)[0]?.state).toBe("open");
    expect(boardItems(board)[0]?.links).toContainEqual({ rel: "about", to: "github:o/r#2" });
    expect(boardRefused(board)).toEqual([]);
  });

  test("a status in the log and the same status read live fold to the same items", () => {
    const at = "2026-11-28T10:00:00Z";
    const logged = fold(MODEL, [review(), end(FIRST), observe(PULL, "merged", { by: GITHUB, in: SECOND, at, evidence: "gh api graphql" })]);
    const live = withLive([review(), end(FIRST)], [read("merged", "MERGED", PULL, at, SECOND)]);

    expect(boardItems(live)).toEqual(boardItems(logged));
    expect(latestStatuses(MODEL, live)).toEqual(latestStatuses(MODEL, logged));
  });

  test("what the pane keeps of a read, each merged and closed read with its turn, folds the same way again", () => {
    const log: readonly Entry[] = [review(), review("github:o/r#2"), end(FIRST)];
    const reads = [read("merged", "MERGED"), read("closed", "CLOSED", "github:o/r#2"), { target: "github:o/r#3", by: GITHUB, unreadable: "x" } as StatusRead];
    const kept = withKept(NOTHING_KEPT, reads, TURNS);

    expect(kept).toEqual({ merged: [reads[0]], closed: [reads[1]] });
    expect(boardItems(withLive(log, [...kept.merged, ...kept.closed]))).toEqual(boardItems(withLive(log, reads.slice(0, 2))));
  });
});

describe("a closed pull request the pane keeps for the fold", () => {
  const reopen = (turn: string) => event("reopen", "user", { item: 1, in: turn });
  const ALL = TURNS;
  /** A refresh's read of the pull request, in `turn`, stamped where the log held `held` of that turn's entries. */
  const refreshed = (status: string, word: string, turn: string, held: number): StatusRead => ({
    ...read(status, word, PULL, undefined, turn),
    stood: { in: turn, held },
  });
  /** The pane after each refresh's reads, and the board the fold gives the log with what the pane passes it. */
  const refreshes = (log: readonly Entry[], reads: readonly StatusRead[], model: ItemShape = MODEL) =>
    reads.reduce<readonly Readonly<{ state: PaneState; board: ReturnType<typeof withLive> }>[]>((sofar, each) => {
      const state = step(sofar.at(-1)?.state ?? INITIAL_PANE, { type: "statuses-found", reads: [each], over: ALL }).state;

      return [...sofar, { state, board: withLive(log, foldedReads(state, [each], ALL), model) }];
    }, []);
  const log: readonly Entry[] = [review(), end(FIRST), end(SECOND), reopen(THIRD), end(THIRD), end(FOURTH)];

  test("drops the review once, and the user's reopen after it holds across two more refreshes, the resolution's turn the first read's", () => {
    const steps = refreshes(log, [
      refreshed("closed", "CLOSED", SECOND, 0),
      refreshed("closed", "CLOSED", THIRD, 1),
      refreshed("closed", "CLOSED", FOURTH, 0),
    ]);

    expect(firstItem(withLive(log.slice(0, 3), foldedReads(steps[0]?.state ?? INITIAL_PANE, [], ALL)))).toMatchObject({
      state: "closed",
      resolution: { outcome: "dropped", in: SECOND },
    });
    expect(steps.map(({ board }) => boardItems(board)[0]?.state)).toEqual(["open", "open", "open"]);
    expect(steps.map(({ state }) => state.closed)).toEqual(Array.from({ length: 3 }, () => [refreshed("closed", "CLOSED", SECOND, 0)]));
    expect(steps.map(({ board }) => boardRefused(board))).toEqual([[], [], []]);
  });

  test("read closed, then open, then closed again, drops the review a second time, after the reopen", () => {
    const steps = refreshes(log, [refreshed("closed", "CLOSED", SECOND, 0), refreshed("open", "OPEN", THIRD, 1), refreshed("closed", "CLOSED", FOURTH, 0)]);

    expect(steps.map(({ state }) => state.closed.length)).toEqual([1, 0, 1]);
    expect(steps.map(({ board }) => boardItems(board)[0]?.state)).toEqual(["open", "open", "closed"]);
    expect(firstItem(steps.at(-1)?.board)?.resolution).toMatchObject({ outcome: "dropped", in: FOURTH });
  });

  test("read closed, then merged, becomes the merge, which resolves the reopened review as done", () => {
    const steps = refreshes(log, [refreshed("closed", "CLOSED", SECOND, 0), refreshed("merged", "MERGED", FOURTH, 0)]);

    expect(steps.at(-1)?.state).toMatchObject({ closed: [], merged: [refreshed("merged", "MERGED", FOURTH, 0)] });
    expect(firstItem(steps.at(-1)?.board)).toMatchObject({ state: "closed", resolution: { outcome: "done", in: FOURTH } });
  });

  test("is kept by its status's category alone: where no watch rule resolves a closed pull request, it closes nothing", () => {
    const { github } = MODEL.targets;
    const model = {
      ...MODEL,
      targets: { ...MODEL.targets, github: { ...github, statuses: { ...github.statuses, closed: { category: "closed", reads: ["CLOSED"] } } } },
    } as unknown as ItemShape;
    const steps = refreshes(log, [refreshed("closed", "CLOSED", SECOND, 0), refreshed("closed", "CLOSED", FOURTH, 0)], model);

    expect(steps.map(({ state }) => state.closed.length)).toEqual([1, 1]);
    expect(steps.map(({ board }) => boardItems(board)[0]?.state)).toEqual(["open", "open"]);
    expect(firstItem(withLive(log.slice(0, 3), foldedReads(steps[0]?.state ?? INITIAL_PANE, [], ALL), model))?.state).toBe("open");
  });

  test("an open read asked before the closed one was kept, answering after it, lets go of nothing, so the reopen holds", () => {
    const steps = refreshes(log, [
      refreshed("closed", "CLOSED", SECOND, 0),
      refreshed("open", "OPEN", FIRST, 1),
      refreshed("closed", "CLOSED", FOURTH, 0),
    ]);

    expect(steps.map(({ state }) => state.closed)).toEqual(Array.from({ length: 3 }, () => [refreshed("closed", "CLOSED", SECOND, 0)]));
    expect(steps.map(({ board }) => boardItems(board)[0]?.state)).toEqual(["open", "open", "open"]);
  });
});

describe("the reads the pane keeps across conversations", () => {
  const turn = (id: string, events: readonly Entry[] = []) =>
    ({ id, prompt: { owner: "user", text: "" }, replies: [], decide: [], messages: [], ...(events.length === 0 ? {} : { events }) }) as unknown as Turn;
  const reopen = (turn: string) => event("reopen", "user", { item: 1, in: turn });
  const A = ["aaaa0001", "aaaa0002", "aaaa0003"] as const;
  const B = ["bbbb0001", "bbbb0002"] as const;
  /** Conversation A: a review raised, a read in its second turn, the reopen in its third. */
  const turnsA = [turn(A[0], [review()]), turn(A[1]), turn(A[2], [reopen(A[2])])];
  /** Conversation B, after a clear: its own review of the same pull request. */
  const turnsB = [turn(B[0], [review()]), turn(B[1])];
  const stamped = (status: string, word: string, at: string, held: number): StatusRead => ({
    ...read(status, word, PULL, undefined, at),
    stood: { in: at, held },
  });
  const found = (state: PaneState, reads: readonly StatusRead[], turns: readonly Turn[]) =>
    step(state, { type: "statuses-found", reads, over: turns.map((each) => each.id) }).state;
  const boardOf = (state: PaneState, turns: readonly Turn[], reads: readonly StatusRead[] = []) =>
    withLive(logOf(turns, undefined) as readonly Entry[], foldedReads(state, reads, turns.map((each) => each.id)));

  for (const [status, word] of [
    ["closed", "CLOSED"],
    ["merged", "MERGED"],
  ] as const) {
    test(`a ${status} read kept in A holds A's reopen after a clear to B and a resume of A, each conversation keeping its own`, () => {
      const inA = found(INITIAL_PANE, [stamped(status, word, A[1], 0)], turnsA);
      const inB = found(inA, [stamped(status, word, B[1], 0)], turnsB);
      const backInA = found(inB, [stamped(status, word, A[2], 1)], turnsA);
      const kept = [...backInA.merged, ...backInA.closed];

      expect(firstItem(boardOf(inA, turnsA))?.state).toBe("open");
      expect(firstItem(boardOf(inB, turnsB))?.state).toBe("closed");
      expect(kept).toEqual([stamped(status, word, B[1], 0), stamped(status, word, A[1], 0)]);
      expect(firstItem(boardOf(backInA, turnsA, [stamped(status, word, A[2], 1)]))?.state).toBe("open");
      expect(firstItem(boardOf(backInA, turnsB))?.state).toBe("closed");
      expect([mergedOf(backInA, turnsA).has("o/r#1"), mergedOf(backInA, turnsB).has("o/r#1")]).toEqual([status === "merged", status === "merged"]);
    });
  }

  test("a late answer to A's ask, landing after the clear to B, keeps its read in A and changes nothing of B's", () => {
    const inB = found(INITIAL_PANE, [stamped("closed", "CLOSED", B[1], 0)], turnsB);
    const late = found(inB, [stamped("open", "OPEN", A[1], 0)], turnsA);
    const lateClosed = found(inB, [stamped("closed", "CLOSED", A[1], 0)], turnsA);

    expect(late.closed).toEqual([stamped("closed", "CLOSED", B[1], 0)]);
    expect(lateClosed.closed).toEqual([stamped("closed", "CLOSED", B[1], 0), stamped("closed", "CLOSED", A[1], 0)]);
    expect([firstItem(boardOf(lateClosed, turnsB))?.state, firstItem(boardOf(lateClosed, turnsA))?.state]).toEqual(["closed", "open"]);
  });
});

describe("an observation in the log", () => {
  test("a finished shell unblocks the item it blocked, and closes nothing", () => {
    const blocked = task(AGENT, { links: [{ rel: "blocked-by", to: SHELL }] });
    const blockedOf = (log: readonly Entry[]) => derived(MODEL, fold(MODEL, log), 1, {})["blocked"];

    expect(blockedOf([blocked])).toBe(true);
    expect(blockedOf([blocked, observe(SHELL, "running")])).toBe(true);
    expect(blockedOf([blocked, observe(SHELL, "completed")])).toBe(false);
    expect(blockedOf([blocked, observe(SHELL, "failed")])).toBe(false);
    expect(blockedOf([blocked, observe(SHELL, "killed")])).toBe(false);
    expect(firstItem(fold(MODEL, [blocked, observe(SHELL, "completed")]))?.state).toBe("open");
  });

  test("an expired or fired monitor and a fired wakeup unblock; a stopped one doesn't", () => {
    const blockedOf = (target: string, status: string) =>
      derived(MODEL, fold(MODEL, [task(AGENT, { links: [{ rel: "blocked-by", to: target }] }), observe(target, status)]), 1, {})["blocked"];

    expect([blockedOf("monitor:m1", "expired"), blockedOf("monitor:m1", "fired"), blockedOf("monitor:m1", "stopped")]).toEqual([
      false,
      false,
      true,
    ]);
    expect([blockedOf("wakeup:w1", "scheduled"), blockedOf("wakeup:w1", "fired"), blockedOf("wakeup:w1", "stopped")]).toEqual([
      true,
      false,
      true,
    ]);
  });

  test("is judged on each item it watches, and accepted on each", () => {
    const blocked = task(AGENT, { links: [{ rel: "blocked-by", to: SHELL }] });
    const board = fold(MODEL, [blocked, blocked, task(), observe(SHELL, "completed")]);

    expect(boardAccepted(board).slice(3).map((accepted) => accepted.item)).toEqual([1, 2]);
    expect(boardRefused(board)).toEqual([]);
  });

  test("of a shell an item is only about, which no watch rule acts through, watches nothing, and is evidence alone", () => {
    const board = fold(MODEL, [task(AGENT, { links: [{ rel: "about", to: SHELL }] }), observe(SHELL, "completed")]);

    expect(boardAccepted(board).at(-1)).toEqual({ event: observe(SHELL, "completed"), names: [] });
    expect(derived(MODEL, board, 1, {})["watched"]).toBe(false);
  });

  test("a merged pull request in the log closes its review, as a read one does", () => {
    const board = fold(MODEL, [review(), observe(PULL, "merged", { by: GITHUB })]);

    expect(boardItems(board)[0]).toMatchObject({ state: "closed", resolution: { outcome: "done", by: GITHUB, in: SECOND, evidence: "record-1" } });
  });

  test("one no item links to records its evidence and changes nothing", () => {
    const before = fold(MODEL, [task()]);
    const board = fold(MODEL, [task(), observe("session:github-config")]);

    expect(boardItems(board)).toEqual(boardItems(before));
    expect(boardAccepted(board).at(-1)).toEqual({ event: observe("session:github-config"), names: [] });
    expect(boardRefused(board)).toEqual([]);
  });

  test("a task-list call is evidence alone, which no item may link to", () => {
    const board = fold(MODEL, [observe("task:t1", "pending")]);
    const linked = fold(MODEL, [task(AGENT, { links: [{ rel: "blocked-by", to: "task:t1" }] })]);

    expect(boardItems(board)).toEqual([]);
    expect(boardAccepted(board).map((accepted) => accepted.names)).toEqual([[]]);
    expect(boardRefused(linked).map((refusal) => refusal.reason)).toEqual(["payload"]);
  });

  test("raises no item: no target type's observation gives the harness's shell, agent or pull request a row", () => {
    const log = Object.entries(MODEL.targets as ItemShape["targets"]).flatMap(([name, type]) =>
      Object.keys(type.statuses ?? { none: {} }).map((status) =>
        observe(`${name}:${name === "github" ? "o/r#1" : name === "ci" ? "o/r/1" : "x"}`, type.statuses === undefined ? undefined : status),
      ),
    );
    const board = fold(MODEL, log);

    expect(boardItems(board)).toEqual([]);
    expect(boardRefused(board)).toEqual([]);
  });

  test("is refused from an actor outside the observer class, and for a status its target's type doesn't hold", () => {
    const blocked = task(AGENT, { links: [{ rel: "blocked-by", to: SHELL }] });
    const reasons = (entry: Entry) => boardRefused(fold(MODEL, [blocked, entry])).map((refusal) => refusal.reason);

    expect(reasons(observe(SHELL, "completed", { by: AGENT }))).toEqual(["role"]);
    expect(reasons(observe(SHELL, "completed", { by: "user" }))).toEqual(["role"]);
    expect(reasons(observe("session:x", undefined, { by: AGENT }))).toEqual(["role"]);
    expect(reasons(observe(SHELL, "merged"))).toEqual(["payload"]);
    expect(reasons(observe("session:x", "completed"))).toEqual(["payload"]);
    expect(reasons(observe("nothing:x", "completed"))).toEqual(["payload"]);
  });

  test("on one item names it, and is refused on an item that doesn't link to its target, whose observer the actor isn't", () => {
    const blocked = task(AGENT, { links: [{ rel: "blocked-by", to: SHELL }] });

    expect(boardAccepted(fold(MODEL, [blocked, observe(SHELL, "completed", { item: 1 })])).at(-1)?.names).toEqual([1]);
    expect(boardRefused(fold(MODEL, [task(), observe(SHELL, "completed", { item: 1 })])).map((refusal) => refusal.reason)).toEqual(["role"]);
  });

  test("a closed status never reopens: the latest status of a target stays the final one once given", () => {
    const board = fold(MODEL, [review(), observe(PULL, "merged", { by: GITHUB }), observe("shell:b", "completed"), observe("shell:b", "running")]);

    expect(latestStatuses(MODEL, board)).toEqual(new Map([[PULL, "merged"], ["shell:b", "completed"]]));
  });

  test("the statuses given join the board's own, a final one of the board's kept", () => {
    const blocked = task(AGENT, { links: [{ rel: "blocked-by", to: SHELL }, { rel: "blocked-by", to: "shell:b2" }] });
    const board = fold(MODEL, [blocked, observe(SHELL, "completed")]);
    const given = new Map([["shell:b2", "completed"], [SHELL, "running"], ["shell:b3", "exploded"]]);

    expect(derived(MODEL, board, 1, {})["blocked"]).toBe(true);
    expect(derived(MODEL, board, 1, { statuses: given })["blocked"]).toBe(false);
    expect(latestStatuses(MODEL, board, given)).toEqual(new Map([[SHELL, "completed"], ["shell:b2", "completed"]]));
  });

  test("the latest statuses come sorted by target, whatever order the board took its reports and the given ones came in", () => {
    const board = fold(MODEL, [review(), observe("shell:c", "completed"), observe(PULL, "merged", { by: GITHUB }), observe("shell:a", "running")]);
    const given = new Map([["shell:d", "completed"], ["shell:b", "running"]]);

    expect([...latestStatuses(MODEL, board, given).keys()]).toEqual([PULL, "shell:a", "shell:b", "shell:c", "shell:d"]);
  });

  test("never answers a question, whoever it reports from", () => {
    const board = fold(MODEL, [approval, observe(PULL, "merged", { by: GITHUB })]);

    expect(boardItems(board)[0]?.state).toBe("open");
  });

  // What this growth catches, and what it can't: the observations and
  // their targets grow with n, and the items as its square root. A cost
  // per report that grows with the log or with the targets, as a status
  // looked up by scanning them, makes the run quadratic, a ratio near 16
  // at a step of 4, which the bound of 8 refuses. A report judged by
  // scanning every item costs n times the square root of n, a ratio near
  // 8, at the bound itself, so this can't tell it from a linear run; the
  // fold's growth test, whose session reports three statuses a turn as its
  // items grow with n, refuses it, at a ratio near 10.
  test("folds a long log of them with no cost per report that grows with the log or its targets, each status looked up by its target", () => {
    const log = (n: number): readonly Entry[] => [
      ...Array.from({ length: Math.round(Math.sqrt(n)) }, (_, k) => task(AGENT, { links: [{ rel: "blocked-by", to: `shell:b${k}` }] })),
      ...Array.from({ length: n }, (_, k) => observe(`shell:b${k}`, k % 2 === 0 ? "running" : "completed")),
    ];
    const grew = growth((entries) => fold(MODEL, entries), log, 500, { repeats: 12 });

    expect(boardAccepted(fold(MODEL, log(4)))).toHaveLength(6);
    expect(grew).toBeGreaterThan(LINEAR_GROWTH.least);
    expect(grew).toBeLessThan(LINEAR_GROWTH.most);
  });

  test("reads an item's derived fields in time at most linear in the observations, its statuses from the board, the log read once", () => {
    const blocked = task(AGENT, { links: [{ rel: "blocked-by", to: "shell:b0" }] });
    const log = (n: number): readonly Entry[] => [
      blocked,
      ...Array.from({ length: n }, (_, k) => observe(`shell:b${k}`, "completed")),
    ];
    const boards = new Map([125, 500].map((n) => [n, fold(MODEL, log(n))] as const));
    const grew = growth((n: number) => derived(MODEL, boards.get(n) ?? fold(MODEL, []), 1, {}), (n) => n, 125, { repeats: 16_000 });

    expect(derived(MODEL, boards.get(125) ?? fold(MODEL, []), 1, {})["blocked"]).toBe(false);
    expect(grew).toBeLessThan(LINEAR_GROWTH.most);
  });
});

describe("the record of a question already answered", () => {
  const asked = (by: string, more: Readonly<{ in?: string; item?: number }> = {}) => {
    const recorded = answeredQuestion(
      MODEL,
      {
        question: "Which?",
        options: ["The first", "The second"],
        picks: "one",
        answer: "The first",
        by,
        in: more.in ?? FIRST,
        evidence: "record-9",
      },
      SPEC.reference.letters,
    );

    return { ...(recorded ?? event("record", by)), ...(more.item === undefined ? {} : { item: more.item }) } as Entry;
  };

  test("raises the question born closed, answered with the words the harness gave, owned by the user", () => {
    const board = fold(MODEL, [asked(HARNESS)]);

    expect(boardItems(board)[0]).toMatchObject({
      kind: "question",
      owner: "user",
      state: "closed",
      response: { picks: "one", options: [{ letter: "A", name: "The first" }, { letter: "B", name: "The second" }] },
      resolution: { outcome: "answered", by: HARNESS, payload: { words: "The first" } },
    });
    expect(boardRefused(board)).toEqual([]);
  });

  test("is refused from any actor but the observer, and never acts on an item already raised, only raising its own", () => {
    const reasons = (log: readonly Entry[]) => boardRefused(fold(MODEL, log)).map((refusal) => refusal.reason);
    const board = fold(MODEL, [task(), asked(HARNESS, { item: 1 })]);

    expect(reasons([asked(AGENT)])).toEqual(["condition"]);
    expect(reasons([asked("user")])).toEqual(["condition"]);
    expect(boardItems(board).map((item) => [item.kind, item.state])).toEqual([
      ["task", "open"],
      ["question", "closed"],
    ]);
  });

  test("the user may reopen, as any question answered, and answer again by its letters", () => {
    const reopened = [asked(HARNESS), end(FIRST), event("reopen", "user", { item: 1, in: SECOND })];
    const answered = fold(MODEL, [...reopened, { item: 1, by: "user", in: SECOND, words: "B" }]);

    expect(firstItem(fold(MODEL, reopened))?.state).toBe("open");
    expect(firstItem(answered)).toMatchObject({ state: "closed", resolution: { outcome: "answered", by: "user", payload: { letters: ["B"] } } });
    expect(boardRefused(answered)).toEqual([]);
  });

  test("of a preset is held to what the preset requires, as a raise is, so the user's reopen of any it records is taken", () => {
    const approval = (links: readonly Readonly<{ rel: string; to: string }>[]) =>
      event("record", HARNESS, { args: { preset: "approval", owner: "user", summary: "Settle it", payload: { words: "yes" }, links } });
    const bare = fold(MODEL, [approval([])]);
    const about = fold(MODEL, [approval([{ rel: "about", to: "branch:x" }]), end(FIRST), event("reopen", "user", { item: 1, in: SECOND })]);

    expect([boardItems(bare), boardRefused(bare).map((refusal) => refusal.reason)]).toEqual([[], ["payload"]]);
    expect([firstItem(about)?.state, boardRefused(about)]).toEqual(["open", []]);
  });

  test("is read from the harness's records and folded closed, never opening", () => {
    const records = [
      human(FIRST, "go"),
      toolCall("AskUserQuestion", "toolu_ask", { questions: [{ question: "Which?", options: [{ label: "A one" }] }] }),
      toolAnswer("toolu_ask", "User has answered your questions: Which?=A one"),
    ];
    const board = fold<ItemShape>(MODEL, logOf(turnsOf(records), undefined));

    expect(boardItems(board).map((item) => [item.kind, item.state, item.resolution?.outcome])).toEqual([["question", "closed", "answered"]]);
  });
});

describe("a target type added to the fixture spec, with a watch rule", () => {
  const MODEL_ADDED: ItemShape = {
    ...RENAMED_ITEM,
    presets: { ...RENAMED_ITEM.presets, bell: { kind: "alarm", glyph: "🔔", defaults: { owner: "human" } } },
    targets: {
      ...RENAMED_ITEM.targets,
      clock: {
        of: "entity",
        form: "clock:<id>",
        source: "wakeup",
        statuses: {
          ticking: { category: "open" },
          rang: { category: "closed", resolves: { rel: "concerns", outcome: "rung", preset: "bell" } },
        },
      },
    },
  };
  const alarm = (to: string) =>
    event("file", "bot:main", { args: { template: "bell", owner: "bot:main", summary: "Wake up", links: [{ rel: "concerns", to }] } });
  const spot = (aim: string, reading: string) => event("spot", "outsider:clock", { args: { aim, reading }, in: SECOND });

  test("closes its item with no code changed, from the log and from a status read live", () => {
    const logged = foldIn(MODEL_ADDED, [alarm("clock:c1"), spot("clock:c1", "rang")]);
    const live = withLive([alarm("clock:c1")], [{ target: "clock:c1", by: "outsider:clock", status: "rang", word: "rang", in: SECOND }], MODEL_ADDED);

    expect(firstItem(logged)).toMatchObject({ state: "finished", resolution: { outcome: "rung", by: "outsider:clock" } });
    expect(firstItem(live)).toMatchObject({ state: "finished", resolution: { outcome: "rung", by: "outsider:clock" } });
    expect(firstItem(foldIn(MODEL_ADDED, [alarm("clock:c1"), spot("clock:c1", "ticking")]))?.state).toBe("todo");
  });

  test("the fixture's own types close and unblock by their names", () => {
    const check = event("file", "bot:main", { args: { template: "check", summary: "Check it", links: [{ rel: "concerns", to: "ticket:o/r#1" }] } });
    const chore = event("file", "bot:main", { args: { kind: "chore", owner: "human", summary: "Then this", links: [{ rel: "waits-on", to: "job:j1" }] } });

    expect(firstItem(foldIn(MODEL_ADDED, [check, spot("ticket:o/r#1", "landed")]))).toMatchObject({
      state: "finished",
      resolution: { outcome: "completed" },
    });
    expect(derived(MODEL_ADDED, foldIn(MODEL_ADDED, [chore]), 1, {})["blocked"]).toBe(true);
    expect(derived(MODEL_ADDED, foldIn(MODEL_ADDED, [chore, spot("job:j1", "finished")]), 1, {})["blocked"]).toBe(false);
  });
});

describe("stale", () => {
  const external = (at: string, links: readonly Json[] = [{ rel: "blocked-by", to: "ci:o/r/7" }]) =>
    event("raise", AGENT, { at, args: { kind: "task", owner: "external:github", summary: "CI on the pull request", links } });
  const RAISED = "2026-11-28T10:00:00.000Z";
  const minutes = (n: number) => Date.parse(RAISED) + n * 60_000;
  const time = (n: number) => new Date(minutes(n)).toISOString();
  const staleOf = (log: readonly Entry[], now: number) => derived(MODEL, fold(MODEL, log), 1, { now, silence: 60 * 60_000 })["stale"];

  test("an item an external actor owns is stale once its watch has reported nothing for longer than the setting allows", () => {
    const running = observe("ci:o/r/7", "running", { by: GITHUB, at: time(30) });

    expect(staleOf([external(RAISED)], minutes(59))).toBe(false);
    expect(staleOf([external(RAISED)], minutes(61))).toBe(true);
    expect(staleOf([external(RAISED), running], minutes(61))).toBe(false);
    expect(staleOf([external(RAISED), running], minutes(91))).toBe(true);
  });

  test("an untimed last report is never silent", () => {
    expect(staleOf([external(RAISED), observe("ci:o/r/7", "running", { by: GITHUB })], minutes(600))).toBe(false);
  });

  test("counts its silence from when the item was given its external owner", () => {
    const own = event("raise", AGENT, { at: RAISED, args: { kind: "task", owner: AGENT, summary: "CI", links: [{ rel: "blocked-by", to: "ci:o/r/7" }] } });
    const handed = event("assign", AGENT, { item: 1, at: time(50), args: { owner: "external:github" } });

    expect(staleOf([own, handed], minutes(100))).toBe(false);
    expect(staleOf([own, handed], minutes(111))).toBe(true);
  });

  test("a mention of a branch the item names, which no watch rule acts through, doesn't reset the silence", () => {
    const links = [{ rel: "blocked-by", to: "ci:o/r/7" }, { rel: "about", to: "branch:fix-it" }];

    expect(staleOf([external(RAISED, links), observe("branch:fix-it", undefined, { at: time(30) })], minutes(61))).toBe(true);
  });

  test("an item another actor owns is never stale, nor one whose times are unknown", () => {
    const own = event("raise", AGENT, { at: RAISED, args: { kind: "task", owner: AGENT, summary: "Mine" } });
    const untimed = event("raise", AGENT, { args: { kind: "task", owner: "external:github", summary: "CI" } });

    expect(staleOf([own], minutes(600))).toBe(false);
    expect(staleOf([untimed], minutes(600))).toBe(false);
  });

  test("takes how long a watch may be silent from the setting, in minutes; 0 or less makes no item stale", () => {
    const settings = (n: number): Settings => ({ ...SETTINGS, watch: { "stale-after-minutes": n } });

    expect(silenceOf(settings(90))).toBe(90 * 60_000);
    expect([silenceOf(settings(0)), silenceOf(settings(-5))]).toEqual([undefined, undefined]);
    const silence = silenceOf(settings(0));

    expect(derived(MODEL, fold(MODEL, [external(RAISED)]), 1, { now: minutes(6000), ...(silence === undefined ? {} : { silence }) })["stale"]).toBe(false);
    expect(SETTINGS.watch["stale-after-minutes"]).toBe(60);
  });
});

describe("only the person's text answers", () => {
  test("an observation's actor is no person, so its words decide no event and its report runs no command", () => {
    const words = { item: 1, by: HARNESS, in: FIRST, words: "B" };
    const board = fold(MODEL, [approval, words]);

    expect(boardItems(board)[0]?.state).toBe("open");
    expect(boardRefused(board).map((refusal) => refusal.reason)).toEqual(["role"]);
    expect(boardRefused(fold(MODEL, [approval, event("reassess", HARNESS, { args: {} as Readonly<Record<string, Json>> })])).map((refusal) => refusal.reason)).toEqual([
      "role",
    ]);
  });
});
