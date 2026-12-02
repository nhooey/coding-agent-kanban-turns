// The shape the shipped defaults file, defaults/config.yaml, must give: every
// setting the plugin reads, in the file's order, by the type its value must
// have. A setting added to the defaults file is added here too.

import type { Shape } from "../../src/config/config.ts";

/** Every setting the plugin reads, by the type its value must have. */
export const SETTINGS_SHAPE: Shape = {
  counts: { turns: "number", "gh-timeout-ms": "number" },
  watch: { "stale-after-minutes": "number" },
  keys: {
    next: "key",
    previous: "key",
    submit: "key",
    reassess: "key",
    help: "key",
  },
  pane: { "close-when-all-submitted": "boolean", facets: "names", folded: "filters" },
  notes: { rows: "number" },
  actions: {
    note: { emoji: "string", label: "string" },
    todo: {
      done: { label: "string", settled: "string" },
      skip: { label: "string", settled: "string" },
    },
    done: { emoji: "string", label: "string" },
    skip: { emoji: "string", label: "string" },
    start: { emoji: "string", label: "string" },
    withdraw: { emoji: "string", label: "string" },
    "hand-over": { emoji: "string", label: "string" },
    reopen: { emoji: "string", label: "string" },
    answer: { emoji: "string", label: "string" },
  },
  labels: {
    actors: { user: "string", agent: "string" },
    relations: { "blocked-by": "string", frees: "string", supersedes: "string", about: "string", after: "string" },
    special: { "blocks-agent": "string", reassessing: "string" },
    queued: "string",
    refused: "string",
    refusals: {
      verb: "string",
      item: "string",
      state: "string",
      role: "string",
      condition: "string",
      outcome: "string",
      payload: "string",
      option: "string",
      edited: "string",
      picks: "string",
      cycle: "string",
      superseded: "string",
      unwatched: "string",
    },
    separators: { label: "string", list: "string", word: "string" },
  },
  marks: {
    sent: "mark",
    chosen: "mark",
    note: "mark",
    "settled-bar": "mark",
    collapsed: "mark",
    expanded: "mark",
    "tool-summary": "mark",
    warns: "mark",
    buttons: {
      next: "mark",
      previous: "mark",
      submit: "mark",
      reassess: "mark",
      help: "mark",
      kanban: "mark",
    },
  },
  colors: {
    border: "string",
    "title-label": "string",
    "title-background": "string",
    code: "string",
    hover: "string",
    settled: "string",
    kanban: "string",
  },
  "roll-up": { "summary-width": "number" },
  lint: { "turn-end": "boolean" },
  "item-tool": { "no-turn": "string" },
};
