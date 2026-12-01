import { describe, test } from "node:test";
import { expect } from "expect";

import { fieldOfType, presetOf } from "../../../src/protocol/primitives.ts";
import { RENAMED_ITEM } from "../../fixtures/item-spec.ts";
import { SPEC } from "../../../src/protocol/spec.ts";

describe("fieldOfType", () => {
  test("names the model's field of a type, by its own name", () => {
    expect([fieldOfType(SPEC.item, "preset"), fieldOfType(RENAMED_ITEM, "preset"), fieldOfType(SPEC.item, "nothing")]).toEqual([
      "preset",
      "template",
      undefined,
    ]);
  });
});

describe("presetOf", () => {
  test("reads the preset by the model's field of the preset type, a string, its own and no inherited one", () => {
    expect(
      [
        presetOf(SPEC.item, { preset: "decision" }),
        presetOf(RENAMED_ITEM, { template: "choice" }),
        presetOf(RENAMED_ITEM, { preset: "choice" }),
        presetOf(SPEC.item, { preset: 3 }),
        presetOf(SPEC.item, Object.create({ preset: "decision" }) as Readonly<Record<string, unknown>>),
      ],
    ).toEqual(["decision", "choice", undefined, undefined, undefined]);
  });
});
