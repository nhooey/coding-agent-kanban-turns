// The item model with other names: every kind, state, outcome, verb,
// preset, actor, relation and control renamed, and the preset field too,
// and a kind, `alarm`, and a state, `waiting`, added. The build step, and
// every reader of the item model, run on it as on the spec's own, with no
// code changed.

import { SPEC } from "../../src/protocol/spec.ts";

/** The `item` section with other names, a kind and a state added. */
export const RENAMED_ITEM = {
  kinds: {
    chore: {
      glyph: "▢",
      states: ["todo", "doing", "waiting", "finished"],
      outcomes: ["completed", "abandoned", "broke", "handed-off", "replaced", "retracted"],
      words: "note",
    },
    query: {
      glyph: "¿",
      states: ["todo", "finished"],
      outcomes: ["replied", "presumed", "retracted", "replaced"],
      words: "answer",
    },
    alarm: {
      glyph: "⏰",
      states: ["todo", "finished"],
      outcomes: ["rung", "retracted", "replaced"],
      words: "note",
    },
  },
  presets: {
    choice: { kind: "query", glyph: "🤔", defaults: { owner: "human" } },
    permit: {
      kind: "query",
      glyph: "🎫",
      defaults: {
        owner: "human",
        response: { picks: "one", options: [{ letter: "A", name: "Yes" }, { letter: "B", name: "No" }] },
      },
      requires: { "any-of": ["concerns", "unblocks", "refused"] },
    },
    check: { kind: "chore", glyph: "🔎", defaults: { owner: "human" }, requires: ["concerns"] },
  },
  fields: {
    id: "id",
    kind: "kind",
    template: "preset",
    summary: "text",
    body: "text",
    "raised-by": "actor",
    "raised-in": "turn",
    owner: "actor",
    state: "state",
    resolution: "resolution",
    response: "response",
    urgency: ["now", "later"],
    refused: "text",
    links: "links",
  },
  "id-mark": "№",
  states: {
    todo: { mark: "○", category: "open" },
    doing: { mark: "◐", category: "open" },
    waiting: { mark: "◌", category: "open" },
    finished: { mark: "●", category: "closed" },
  },
  outcomes: {
    completed: { payload: "none" },
    abandoned: { payload: "none" },
    broke: { payload: "text" },
    "handed-off": { payload: "link" },
    replaced: { payload: "item" },
    replied: { payload: "answer" },
    presumed: { payload: "answer" },
    retracted: { payload: "none" },
    rung: { payload: "none" },
  },
  actors: ["human", "bot", "outsider"],
  person: "human",
  observer: "outsider",
  events: {
    file: {
      from: [],
      to: "todo",
      by: ["any"],
      args: { replaces: "items", unblocks: "items" },
      effects: [
        "create",
        { "link-to": "replaces", rel: "replaces" },
        { "link-from": "unblocks", rel: "waits-on" },
      ],
    },
    begin: { from: ["todo"], to: "doing", by: ["owner"] },
    hold: { from: ["doing"], to: "todo", by: [{ role: "owner", when: { actor: ["bot"] } }] },
    park: { from: ["doing"], to: "waiting", by: [{ role: "owner", when: { actor: ["bot"] } }] },
    hand: {
      from: ["todo", "doing", "waiting"],
      to: "todo",
      by: ["owner", "raiser", "user"],
      args: { owner: "actor" },
      effects: [{ set: "owner" }],
    },
    settle: {
      from: ["todo", "doing", "waiting"],
      to: "finished",
      by: [
        { role: "owner", when: { actor: ["bot"] } },
        { role: "user", when: { outcome: ["completed", "abandoned", "replied", "rung"] } },
        { role: "observer", when: { kind: ["chore", "alarm"] } },
        { role: "raiser", when: { kind: ["chore"], outcome: ["completed"], evidence: true } },
      ],
      when: { outcome: ["completed", "abandoned", "broke", "handed-off", "replied", "rung"] },
      args: { outcome: "outcome", payload: "payload", words: "words", proof: "evidence" },
      effects: [{ "close-with": "outcome" }, "note"],
    },
    presume: {
      from: ["todo"],
      to: "finished",
      by: [{ role: "raiser", when: { actor: ["bot"] } }],
      when: { kind: ["query"], "has-default": true },
      effects: [{ close: "presumed" }],
    },
    retract: {
      from: ["todo", "doing", "waiting"],
      to: "finished",
      by: [
        { role: "raiser", when: { actor: ["bot"] } },
        { role: "user", when: { kind: ["query"] } },
      ],
      args: { words: "words" },
      effects: [{ close: "retracted" }, "note"],
    },
    revive: {
      from: ["finished"],
      to: "todo",
      by: ["user", { role: "owner", when: { actor: ["bot"], kind: ["chore"] } }],
      effects: [{ unset: "resolution" }],
    },
    tie: {
      from: ["todo", "doing", "waiting"],
      by: [
        { role: "raiser", when: { actor: ["bot"] } },
        { role: "owner", when: { actor: ["bot"] } },
      ],
      args: { link: "link" },
      effects: ["link"],
    },
    remark: {
      from: ["todo", "doing", "waiting"],
      by: [
        { role: "any", when: { actor: ["bot", "outsider"] } },
        "user",
      ],
      args: { words: "words" },
      effects: ["note"],
    },
    retain: {
      from: ["todo", "doing", "waiting"],
      by: [{ role: "raiser", when: { actor: ["bot"] } }],
      args: { words: "words" },
      effects: ["keep", "note"],
    },
    amend: {
      from: ["todo", "doing", "waiting"],
      by: [{ role: "raiser", when: { actor: ["bot"] } }],
      args: { summary: "text", body: "text", choices: "options", fallback: "letter" },
      effects: [{ set: "summary", optional: true }, { set: "body", optional: true }, "options", "keep"],
    },
    rethink: {
      scope: "session",
      to: "finished",
      by: ["user"],
      covers: { category: "open", "raised-by": "bot", watched: false },
      effects: [{ close: "retracted" }],
    },
    spot: {
      from: ["todo", "doing", "waiting"],
      by: ["observer"],
      args: { aim: "target", reading: "status" },
      effects: ["watch"],
    },
  },
  relations: {
    "waits-on": { to: ["item", "entity", "artefact"], acyclic: true, inverse: "unblocks", released: "cleared" },
    replaces: { to: ["item"], acyclic: true, by: ["raiser", "user"], closes: { state: "finished", outcome: "replaced" } },
    concerns: { to: ["entity", "artefact"] },
  },
  targets: {
    job: {
      of: "entity",
      form: "job:<id>",
      source: "shell",
      statuses: {
        going: { category: "open", reads: ["running"] },
        finished: { category: "closed", reads: ["completed"], unblocks: true },
        crashed: { category: "closed", reads: ["failed", "killed"], unblocks: true, warns: true },
      },
    },
    ticket: {
      of: "artefact",
      form: "ticket:<owner>/<repo>#<number>",
      source: "pull-request",
      statuses: {
        live: { category: "open", reads: ["OPEN"] },
        landed: {
          category: "closed",
          reads: ["MERGED"],
          resolves: { rel: "concerns", outcome: "completed", preset: "check" },
        },
        shut: {
          category: "closed",
          reads: ["CLOSED"],
          resolves: { rel: "concerns", outcome: "abandoned", preset: "check" },
        },
      },
    },
    peer: { of: "entity", form: "peer:<id>", source: "session" },
    note: { of: "record", form: "note:<id>", source: "task" },
  },
  derived: {
    blocked: { category: "open", "any-link": "waits-on", target: "open" },
    ready: { state: "todo", blocked: false },
    new: { "raised-in": "latest-turn" },
    stale: { owner: "outsider", watch: "silent" },
    watched: { watch: "any" },
    queued: { "pending-event": "accepted" },
    reassessing: { category: "open", "covered-by": "rethink", turn: "running", unless: "keep" },
    "blocks-agent": {
      category: "open",
      "linked-from": { rel: "waits-on", owner: "bot", category: "open" },
    },
  },
  invariants: {
    unwatched: { of: { category: "open", owner: "outsider" }, needs: { watch: "linked" } },
  },
  facets: {
    owner: { of: "owner", by: "class", values: ["human", "bot", "outsider"] },
    state: { of: "state" },
    kind: { of: "kind" },
    template: { of: "template" },
    turn: { of: "raised-in", order: "newest-first" },
    urgency: { of: "urgency" },
    blocked: { of: "blocked" },
    queued: { of: "queued" },
  },
  controls: {
    complete: { event: "settle", args: { outcome: "completed" }, word: "complete" },
    drop: { event: "settle", args: { outcome: "abandoned" }, word: "drop" },
    ring: { event: "settle", args: { outcome: "rung" }, word: "ring" },
    begin: { event: "begin", word: "begin" },
    retract: { event: "retract", word: "retract" },
    "hand-off": { event: "hand", args: { owner: "bot" }, word: "to bot" },
    revive: { event: "revive", word: "revive" },
    remark: { event: "remark", form: "words", when: { kind: ["chore", "alarm"] } },
    rethink: { event: "rethink", command: "reassess" },
  },
  special: {
    options: { field: "response", reason: "each option is a target of its own" },
    "blocks-agent": { reason: "an item that blocks the agent costs the most to leave" },
    reassessing: { reason: "an item being reassessed needs nothing until the reassess is done" },
  },
} as const;

/** The item tool's actor for the model with other names: the main loop, of its agent's class. */
export const RENAMED_ACTOR = "bot:main";

/**
 * The whole spec with `item` in place of its own section, and the item
 * tool's events by `actor`, an actor of its classes, as the JSON text the
 * build step reads as YAML.
 */
export const specTextWith = (item: unknown, actor: string = SPEC["item-tool"].actor): string =>
  JSON.stringify({ ...SPEC, item, "item-tool": { ...SPEC["item-tool"], actor } });
