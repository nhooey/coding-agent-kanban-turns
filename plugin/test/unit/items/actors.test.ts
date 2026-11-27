import { describe, test } from "node:test";
import { expect } from "expect";

import { classOf, isActor, isNamed, rolesOf, sessionRolesOf } from "../../../src/items/actors.ts";
import { SPEC } from "../../../src/protocol/spec.ts";
import { RENAMED_ITEM } from "../../fixtures/item-spec.ts";

const MODEL = SPEC.item;

describe("classOf", () => {
  test("gives the part before the colon, or the whole of a bare class", () => {
    expect([classOf("agent:main"), classOf("user")]).toEqual(["agent", "user"]);
  });
});

describe("isActor", () => {
  test("takes a class the model names, alone or with an id", () => {
    expect(["user", "agent", "agent:main", "external:ci"].every((actor) => isActor(MODEL, actor))).toBe(true);
  });

  test("refuses another class, an empty part, a second colon or no string", () => {
    expect(["robot:main", "agent:", ":main", "agent:a:b", "", 7, undefined].some((actor) => isActor(MODEL, actor))).toBe(
      false,
    );
  });

  test("reads the classes from the model it's given", () => {
    expect([isActor(RENAMED_ITEM, "bot:main"), isActor(RENAMED_ITEM, "agent:main")]).toEqual([true, false]);
  });
});

describe("isNamed", () => {
  test("names the same actor, and any actor of a bare class", () => {
    expect([isNamed("agent:main", "agent:main"), isNamed("agent", "agent:other"), isNamed("agent:main", "agent:other")]).toEqual([
      true,
      true,
      false,
    ]);
  });
});

describe("rolesOf", () => {
  const item = { owner: "user", "raised-by": "agent:main" };

  test("gives any actor's role, and the owner's, the raiser's and the user's where they apply", () => {
    expect([rolesOf(MODEL, item, "user"), rolesOf(MODEL, item, "agent:main"), rolesOf(MODEL, item, "agent:other")]).toEqual([
      ["any", "owner", "user"],
      ["any", "raiser"],
      ["any"],
    ]);
  });

  test("gives no actor the observer's role, which no event's field names", () => {
    expect(["user", "agent:main", "external:ci"].some((actor) => rolesOf(MODEL, item, actor).includes("observer"))).toBe(
      false,
    );
  });
});

describe("sessionRolesOf", () => {
  test("gives any actor's role, and the person the user's", () => {
    expect([sessionRolesOf(MODEL, "user"), sessionRolesOf(MODEL, "agent:main")]).toEqual([["any", "user"], ["any"]]);
  });
});
