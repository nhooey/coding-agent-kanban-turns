import { describe, test } from "node:test";
import { expect } from "expect";

import { boardItems, boardRefused, itemAt, touchesOf } from "../../../src/items/board.ts";
import { derivedByItem } from "../../../src/items/derived.ts";
import { fold } from "../../../src/items/fold.ts";
import { SPEC } from "../../../src/protocol/spec.ts";
import { LINEAR_GROWTH, growth } from "../../fixtures/growth.ts";
import { PLACES, RAISES_PER_TURN, idIn, sessionOf } from "../../fixtures/session.ts";

const MODEL = SPEC.item;

// A session of 2,500 raises, then of 10,000, with the events a real one
// holds beside them. A step that copies the board's items or its accepted
// events, or scans them, makes the fold quadratic, a ratio near 16 at a
// step of 4, which the bound of 8 refuses.
describe("the fold's growth with the session", () => {
  test("every event of the session lands: none refused, each shell report reaches the task linked to the shell, each merge report resolves its turn's review and leaves its approval to the reassess, which withdraws what it covers", () => {
    const board = fold(MODEL, sessionOf(40));
    const turns = Array.from({ length: 40 / RAISES_PER_TURN }, (_, t) => t);
    const outcomes = (place: number) => turns.map((t) => itemAt(board, idIn(t, place))?.resolution?.outcome);
    const reported = (t: number) =>
      touchesOf(board, idIn(t, PLACES.kept)).flatMap(({ accepted }) => (accepted.event.verb === "observe" ? [accepted.event.args?.["status"]] : []));

    expect(boardRefused(board)).toEqual([]);
    expect(turns.map(reported)).toEqual(turns.map(() => ["running", "completed"]));
    expect(outcomes(PLACES.review)).toEqual(turns.map(() => "done"));
    expect(outcomes(PLACES.approval)).toEqual(turns.map(() => "withdrawn"));
    expect(boardItems(board).at(-1)?.resolution?.outcome).toBe("withdrawn");
  });

  test("folds a session of 10,000 raises in time near linear in it", () => {
    const grew = growth((log) => fold(MODEL, log), sessionOf, 2500);

    expect(grew).toBeGreaterThan(LINEAR_GROWTH.least);
    expect(grew).toBeLessThan(LINEAR_GROWTH.most);
  });

  test("reads every item's derived fields of a session of 10,000 raises in time near linear in it", () => {
    const boards = new Map([2500, 10_000].map((n) => [n, fold(MODEL, sessionOf(n))] as const));
    const grew = growth(
      (n: number) => derivedByItem(MODEL, boards.get(n) ?? fold(MODEL, []), { queued: new Set() }),
      (n) => n,
      2500,
      { repeats: 4 },
    );

    expect(grew).toBeGreaterThan(LINEAR_GROWTH.least);
    expect(grew).toBeLessThan(LINEAR_GROWTH.most);
  });
});
