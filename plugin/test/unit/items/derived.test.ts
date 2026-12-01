import { describe, test } from "node:test";
import { expect } from "expect";

import { derived } from "../../../src/items/derived.ts";
import type { View } from "../../../src/items/derived.ts";
import { fold } from "../../../src/items/fold.ts";
import { boardRefused } from "../../../src/items/board.ts";
import type { Entry } from "../../../src/items/board.ts";
import { inverseOf } from "../../../src/items/links.ts";
import { SPEC } from "../../../src/protocol/spec.ts";
import type { ItemShape, ItemWords } from "../../../types/index.d.ts";
import { AGENT, TURNS, decision, event, task } from "../../fixtures/events.ts";

const MODEL = SPEC.item;
const [FIRST, SECOND] = TURNS;

/** The derived field `name` of item `id` after the log, in the view. */
const field = (
  log: readonly Entry<ItemShape>[],
  id: number,
  name: string,
  view: View<ItemShape> = {},
  model: ItemShape = MODEL,
): boolean | undefined => derived(model, fold(model, log), id, view)[name];

/** A task, raised by the agent for itself, that the first frees. */
const freed = event("raise", AGENT, {
  args: { kind: "task", owner: AGENT, summary: "Deploy", frees: [1] },
});

describe("derived", () => {
  test("gives every derived field the spec names, and none it doesn't", () => {
    expect(Object.keys(derived(MODEL, fold(MODEL, [task()]), 1, {})).toSorted()).toEqual(
      Object.keys(MODEL.derived).toSorted(),
    );
  });

  test("gives nothing for an item the board doesn't hold", () => {
    expect(derived(MODEL, fold(MODEL, []), 1, {})).toEqual({});
  });
});

describe("blocked and ready", () => {
  test("an open item is blocked while an item it's blocked by is open, and ready once that closes", () => {
    const log = [task(), freed];
    const resolved = [...log, event("resolve", AGENT, { item: 2, args: { outcome: "done" } })];

    expect([field(log, 1, "blocked"), field(log, 1, "ready")]).toEqual([true, false]);
    expect([field(resolved, 1, "blocked"), field(resolved, 1, "ready")]).toEqual([false, true]);
  });

  test("reads a target outside the session by its latest status, closed where it unblocks, and a target with no status as not closed", () => {
    const log = [
      task(),
      event("link", AGENT, { item: 1, args: { link: { rel: "blocked-by", to: "github:o/r#9" } } }),
    ];
    const statuses = (status: string) => ({ statuses: new Map([["github:o/r#9", status]]) });

    expect(field(log, 1, "blocked", statuses("merged"))).toBe(false);
    expect(field(log, 1, "blocked", statuses("open"))).toBe(true);
    expect(field(log, 1, "blocked", { statuses: new Map() })).toBe(true);
    expect(field(log, 1, "blocked")).toBe(true);
    expect(
      field([...log, event("observe", "external:github", { args: { target: "github:o/r#9", status: "merged" } })], 1, "blocked"),
    ).toBe(false);
  });

  test("reads a closed pull request, which no watch rule unblocks by, as not closed", () => {
    const log = [task(AGENT, { links: [{ rel: "blocked-by", to: "github:o/r#9" }] })];

    expect(field(log, 1, "blocked", { statuses: new Map([["github:o/r#9", "closed"]]) })).toBe(true);
    expect(
      field([...log, event("observe", "external:github", { args: { target: "github:o/r#9", status: "closed" } })], 1, "blocked"),
    ).toBe(true);
  });

  test("reads a status no watch rule unblocks by as not closed: a stopped monitor never fired", () => {
    const log = [task(AGENT, { links: [{ rel: "blocked-by", to: "monitor:m1" }] })];

    expect(field(log, 1, "blocked", { statuses: new Map([["monitor:m1", "stopped"]]) })).toBe(true);
    expect(field(log, 1, "blocked", { statuses: new Map([["monitor:m1", "fired"]]) })).toBe(false);
  });

  test("an active item is never ready, and a closed one never blocked", () => {
    expect(field([task(), event("start", AGENT, { item: 1 })], 1, "ready")).toBe(false);
    expect(
      field([task(), freed, event("resolve", AGENT, { item: 1, args: { outcome: "done" } })], 1, "blocked"),
    ).toBe(false);
  });
});

describe("blocks-agent", () => {
  test("holds of an open item that an open item an agent owns is blocked by", () => {
    const log = [task(), event("raise", AGENT, { args: { preset: "decision", summary: "Which", frees: [1] } })];

    expect(field(log, 2, "blocks-agent")).toBe(true);
    expect(field(log, 1, "blocks-agent")).toBe(false);
    expect(
      field([...log, event("resolve", AGENT, { item: 1, args: { outcome: "dropped" } })], 2, "blocks-agent"),
    ).toBe(false);
  });
});

describe("new", () => {
  test("holds of an item raised in the latest turn", () => {
    expect(field([task()], 1, "new", { latest: FIRST })).toBe(true);
    expect(field([task()], 1, "new", { latest: SECOND })).toBe(false);
    expect(field([task()], 1, "new")).toBe(false);
  });
});

describe("watched and stale", () => {
  test("no actor holds the observer's role, so the spec's own observe fires for none", () => {
    expect(
      ["user", AGENT, "external:gh"].map(
        (by) => boardRefused(fold(MODEL, [task(), event("observe", by, { item: 1 })]))[0]?.reason,
      ),
    ).toEqual(["role", "role", "role"]);
    expect(field([task()], 1, "watched")).toBe(false);
  });

  test("hold, in a model whose observe any actor fires, of an item with a watch, and one silent too long", () => {
    const observing: ItemShape = {
      ...MODEL,
      events: { ...MODEL.events, observe: { ...MODEL.events.observe, by: ["any"] } },
    };
    const log = [
      task("external:ci", { links: [{ rel: "blocked-by", to: "ci:o/r/7" }] }),
      event("observe", "external:ci", { item: 1, evidence: "poll", at: "2026-11-28T10:00:00Z" }),
    ];
    const at = (iso: string): View => ({ now: Date.parse(iso), silence: 60 * 60 * 1000 });

    expect(field(log, 1, "watched", {}, observing)).toBe(true);
    expect(field(log, 1, "stale", at("2026-11-28T10:30:00Z"), observing)).toBe(false);
    expect(field(log, 1, "stale", at("2026-11-28T12:00:00Z"), observing)).toBe(true);
    expect(field(log, 1, "stale", {}, observing)).toBe(false);
  });
});

describe("queued", () => {
  test("holds of an item an accepted pending event names, and of none a refused one names", () => {
    const pick = event("resolve", "user", {
      item: 1,
      in: SECOND,
      args: { outcome: "answered", payload: { letters: ["A"] } },
    });

    expect(field([decision()], 1, "queued", { pending: [pick] })).toBe(true);
    expect(field([decision()], 1, "queued", { pending: [event("start", "user", { item: 1 })] })).toBe(false);
    expect(field([decision()], 1, "queued")).toBe(false);
  });

  test("holds of an item the person's pending words about it are accepted on, as the event its kind decides", () => {
    const words: ItemWords = { item: 1, by: "user", in: SECOND, words: "Whichever builds" };

    expect(field([decision()], 1, "queued", { pending: [words] })).toBe(true);
    expect(field([decision()], 1, "queued", { pending: [{ ...words, item: 2 }] })).toBe(false);
  });
});

describe("reassessing", () => {
  const log = [
    task(),
    task(),
    task(),
    event("reassess", "user", { in: SECOND }),
    event("keep", AGENT, { item: 1, in: SECOND, args: { words: "still on it" } }),
    event("raise", AGENT, { in: SECOND, args: { kind: "task", owner: AGENT, supersedes: [2] } }),
  ];

  test("holds, while the reassess's turn runs, of each item it covers that the turn hasn't kept or raised again", () => {
    expect([1, 2, 3, 4].map((id) => field(log, id, "reassessing", { running: SECOND }))).toEqual([
      false,
      false,
      true,
      false,
    ]);
  });

  test("holds of none once the turn has ended, however it ended", () => {
    expect(field(log, 3, "reassessing", { running: undefined })).toBe(false);
    expect(field([...log, { ended: SECOND, answered: false }], 3, "reassessing")).toBe(false);
    expect(field([...log, { ended: SECOND, answered: true }], 3, "reassessing")).toBe(false);
  });

  test("holds while the reassess's own turn runs, and not while another runs, however that turn ended", () => {
    const [, , THIRD] = TURNS;

    expect([
      field(log, 3, "reassessing", { running: SECOND }),
      field(log, 3, "reassessing", { running: THIRD }),
      field([...log, { ended: SECOND, answered: false }], 3, "reassessing", { running: THIRD }),
      field([...log, { ended: SECOND, answered: true }], 3, "reassessing", { running: THIRD }),
      field([...log, { ended: SECOND, answered: true }], 3, "reassessing", { running: SECOND }),
    ]).toEqual([true, false, false, false, false]);
  });
});

describe("inverseOf", () => {
  test("gives what an item frees: the items blocked by it, by the inverse's label", () => {
    const board = fold(MODEL, [task(), task(), event("raise", AGENT, { args: { kind: "task", owner: AGENT, frees: [1, 2] } })]);

    expect(inverseOf(MODEL, board, 3)).toEqual({ frees: [1, 2] });
    expect(inverseOf(MODEL, board, 1)).toEqual({ frees: [] });
  });
});
