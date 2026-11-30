// The command markers as the tests compare text with them: each marker's
// glyph and the prompt sign, read from the spec, and text with its emoji
// selectors taken out, so a bare ✴ matches the agent marker's ✴️.

import { SPEC } from "../../src/protocol/spec.ts";

/** Text with every variation selector, U+FE0E and U+FE0F, taken out. */
export const unselected = (text: string): string => text.replace(/[\u{FE0E}\u{FE0F}]/gu, "");

/** Every command marker's glyph, then the prompt sign they end on, as the spec holds them. */
export const COMMAND_MARKERS: readonly string[] = [
  ...Object.values(SPEC["command-markers"].glyphs),
  SPEC["command-markers"].prompt,
];
