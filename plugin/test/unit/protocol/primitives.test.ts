import { describe, test } from "node:test";
import { expect } from "expect";

import { fieldOfType } from "../../../src/protocol/primitives.ts";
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
