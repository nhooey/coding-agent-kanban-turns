// The settings the renderer's tests draw with: the shipped defaults' for
// the spec's item model, and, for the fixture model with other names,
// settings keyed by its own names, as a user's file for that model would
// give them.

import { renderSettingsOf } from "../../src/views/render.ts";
import type { RenderSettings } from "../../src/views/render.ts";
import { SETTINGS } from "./settings.ts";

/** The shipped defaults' settings, as the renderer reads them. */
export const SPEC_SETTINGS: RenderSettings = renderSettingsOf(SETTINGS);

/** Settings for the fixture model with other names: a row for each of its controls, and its actors' and relations' labels. */
export const RENAMED_SETTINGS: RenderSettings = {
  controls: {
    complete: { emoji: "✔️", label: "Complete" },
    drop: { emoji: "✖️", label: "Drop" },
    ring: { emoji: "🔔", label: "Ring" },
    begin: { emoji: "🏁", label: "Begin" },
    retract: { emoji: "↩️", label: "Retract" },
    "hand-off": { emoji: "🤖", label: "To bot" },
    revive: { emoji: "♻️", label: "Revive" },
    remark: { emoji: "💬", label: "Remark" },
  },
  answer: { emoji: "💭", label: "Reply in words" },
  marks: { chosen: "👉", warns: "🚨" },
  labels: {
    actors: { human: "me", bot: "bot" },
    relations: { "waits-on": "waits on", unblocks: "unblocks", replaces: "replaces", concerns: "concerns", cleared: "past" },
    special: { "blocks-agent": "holds the bot up", reassessing: "being rethought" },
    queued: "on hold",
    refused: "turned down",
    refusals: { option: "no option by that letter", picks: "one pick only", superseded: "replaced, other answers taken" },
    separators: { label: " — ", list: " & ", word: " " },
  },
};
