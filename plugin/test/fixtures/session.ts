// A session's log of the kinds a real one holds, at any size, for the
// fold's growth tests: raises with presets and links, the person's answers,
// supersedes, notes, starts, keeps, links, resolves, an observer's report,
// a turn's end after each turn, and a reassess in the last turn, before
// its end.

import type { Entry } from "../../src/items/board.ts";
import type { Json } from "../../types/index.d.ts";
import { AGENT, decision, event, task } from "./events.ts";

/** How many items a turn of the session raises. */
export const RAISES_PER_TURN = 10;

/**
 * Where among a turn's raises, from 1, `turnOf` raises the review of the
 * turn's pull request, the task linked to the turn's shell, and the
 * approval of the pull request.
 */
export const PLACES = { review: 3, kept: 7, approval: 8 } as const;

/** The id the turn `t` gives the item it raises at `place`. */
export const idIn = (t: number, place: number): number => RAISES_PER_TURN * t + place;

/** The observers that report a pull request's status and a shell's. */
const GITHUB = "external:github";
const HARNESS = "external:claude-code";

/** The turn `t`'s id. */
const turnId = (t: number): string => `t${String(t).padStart(7, "0")}`;

/**
 * The entries of the turn `t`, whose raises take the ids after
 * `RAISES_PER_TURN * t`: a decision the person answers, a task blocked by
 * it, a review and an approval about a pull request, a task that frees the
 * turn's first task, a decision that supersedes the last turn's open one, a
 * task started, noted and resolved, one kept and linked to a shell the
 * harness reports running then completed, each report reaching that
 * task, the pull request reported merged, which resolves the review and
 * leaves the approval open, one task the user drops, one assigned to the
 * user, and the turn's end.
 */
const turnOf = (t: number, last: boolean): readonly Entry[] => {
  const id = (k: number): number => idIn(t, k);
  const turn = turnId(t);
  const on = (verb: string, by: string, item: number, args?: Readonly<Record<string, Json>>): Entry =>
    event(verb, by, { item, in: turn, ...(args === undefined ? {} : { args }) });
  const raise = (entry: Entry): Entry => ({ ...entry, in: turn }) as Entry;
  const pull = `github:o/r#${t + 1}`;

  return [
    raise(decision()),
    raise(task(AGENT, { links: [{ rel: "blocked-by", to: `item:${id(1)}` }] })),
    raise(event("raise", AGENT, { args: { preset: "review", summary: "Look it over", links: [{ rel: "about", to: pull }] } })),
    raise(task(AGENT, { frees: [id(2)] })),
    raise(decision(t === 0 ? {} : { supersedes: [id(5) - RAISES_PER_TURN] })),
    raise(task()),
    on("start", AGENT, id(6)),
    on("note", AGENT, id(6), { words: "Halfway through" }),
    on("resolve", AGENT, id(6), { outcome: "done" }),
    raise(task()),
    on("keep", AGENT, id(PLACES.kept), { words: "Still needed" }),
    on("link", AGENT, id(PLACES.kept), { link: { rel: "blocked-by", to: `shell:b${t}` } }),
    event("observe", HARNESS, { args: { target: `shell:b${t}`, status: "running" }, evidence: "record-1", in: turn }),
    event("observe", HARNESS, { args: { target: `shell:b${t}`, status: "completed" }, evidence: "record-2", in: turn }),
    raise(event("raise", AGENT, { args: { preset: "approval", summary: "Merge it?", links: [{ rel: "about", to: pull }] } })),
    event("observe", GITHUB, { args: { target: pull, status: "merged" }, evidence: "record-1", in: turn }),
    raise(task("user")),
    on("resolve", "user", id(9), { outcome: "dropped" }),
    raise(task()),
    on("assign", AGENT, id(10), { owner: "user" }),
    { item: id(1), by: "user", in: turn, words: "A" },
    ...(last ? [event("reassess", "user", { in: turn })] : []),
    { ended: turn, answered: true },
  ];
};

/** A session that raises `raises` items, rounded up to a whole turn's, `RAISES_PER_TURN` a turn. */
export const sessionOf = (raises: number): readonly Entry[] => {
  const turns = Math.ceil(raises / RAISES_PER_TURN);

  return Array.from({ length: turns }, (_, t) => turnOf(t, t === turns - 1)).flat();
};
