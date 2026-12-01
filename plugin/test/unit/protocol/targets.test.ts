// The link targets that are no item, as the spec types them: a target's
// type and parts by its form, a target built from parts, the status a
// source's word reads as, each status's watch rule, and the observation
// an adapter or a reader writes.

import { describe, test } from "node:test";
import { expect } from "expect";
import fc from "fast-check";

import { SPEC } from "../../../src/protocol/spec.ts";
import {
  PARTS,
  SOURCE,
  actsThrough,
  answeredQuestion,
  recordRuleOf,
  formParts,
  formTokens,
  isFinal,
  isReport,
  keeps,
  observation,
  observerOf,
  partsOf,
  resolveRuleOf,
  sourceTarget,
  sourcedBy,
  statusOfWord,
  statusRank,
  statusRule,
  targetOf,
  targetType,
  typeOf,
  typesOf,
  unblockedThrough,
  undoes,
  watchRuleOf,
} from "../../../src/protocol/targets.ts";
import type { ItemShape } from "../../../types/index.d.ts";
import { RENAMED_ITEM } from "../../fixtures/item-spec.ts";

const MODEL: ItemShape = SPEC.item;
const RENAMED: ItemShape = RENAMED_ITEM;
const PULL = "github:<owner>/<repo>#<number>";

describe("a target's form", () => {
  test("reads as its literal runs and its parts, in order", () => {
    expect(formTokens(PULL)).toEqual([
      { literal: "github:" },
      { part: "owner" },
      { literal: "/" },
      { part: "repo" },
      { literal: "#" },
      { part: "number" },
    ]);
    expect(formParts(PULL)).toEqual(["owner", "repo", "number"]);
    expect(formTokens("shell:<id>")).toEqual([{ literal: "shell:" }, { part: "id" }]);
  });

  test("reads a target's parts, each up to the literal after it, the last to the end", () => {
    expect(partsOf(PULL, "github:nhooey/kanban#21")).toEqual({ owner: "nhooey", repo: "kanban", number: "21" });
    expect(partsOf("branch:<id>", "branch:feature/x#2")).toEqual({ id: "feature/x#2" });
  });

  test("reads no parts from a target that isn't of the form: a literal missing, a part empty, or more after its end", () => {
    expect(partsOf(PULL, "github:nhooey/kanban")).toBeUndefined();
    expect(partsOf(PULL, "github:/kanban#21")).toBeUndefined();
    expect(partsOf(PULL, "github:nhooey/kanban#")).toBeUndefined();
    expect(partsOf("shell:<id>", "shell:")).toBeUndefined();
    expect(partsOf("shell:<id>", "agent:b1")).toBeUndefined();
    expect(partsOf("x:<a><b>", "x:ab")).toBeUndefined();
  });

  test("builds the target its parts name, which reads back as them", () => {
    const part = fc.stringMatching(/^[a-z0-9_.-]{1,8}$/);

    fc.assert(
      fc.property(part, part, fc.nat(), (owner, repo, number) => {
        const parts = { owner, repo, number: String(number) };

        expect(partsOf(PULL, targetOf(PULL, parts))).toEqual(parts);
      }),
    );
  });

  test("never throws, whatever the text", () => {
    fc.assert(
      fc.property(fc.string(), fc.string(), (form, target) => {
        expect(() => partsOf(form, target)).not.toThrow();
        expect(() => formTokens(form)).not.toThrow();
      }),
    );
  });
});

describe("a target's type", () => {
  test("is the type its name before the colon names, where it fits that type's form", () => {
    expect(typeOf(MODEL, "github:o/r#1")).toBe("github");
    expect(typeOf(MODEL, "shell:b3f1")).toBe("shell");
    expect(typeOf(MODEL, "github:o/r")).toBeUndefined();
    expect(typeOf(MODEL, "item:1")).toBeUndefined();
    expect(typeOf(MODEL, "constructor:x")).toBeUndefined();
    expect(typeOf(MODEL, "nothing")).toBeUndefined();
    expect(typeOf(RENAMED, "ticket:o/r#1")).toBe("ticket");
    expect(typeOf(RENAMED, "github:o/r#1")).toBeUndefined();
    expect(targetType(MODEL, "agent:a1")?.source).toBe(SOURCE.agent);
  });

  test("is reported by its source, whose parts its form names", () => {
    expect(typesOf(MODEL, SOURCE.pullRequest)).toEqual(["github"]);
    expect(typesOf(RENAMED, SOURCE.shell)).toEqual(["job"]);
    expect(
      Object.values(MODEL.targets).every((type) => formParts(type.form).join() === (PARTS[type.source] ?? []).join()),
    ).toBe(true);
  });

  test("gives the target the first type a source reports names with its parts, and none for a source none reports", () => {
    expect(sourceTarget(MODEL, SOURCE.pullRequest, { owner: "o", repo: "r", number: "2" })).toBe("github:o/r#2");
    expect(sourceTarget(RENAMED, SOURCE.shell, { id: "b1" })).toBe("job:b1");
    expect(sourceTarget(RENAMED, SOURCE.agent, { id: "a1" })).toBeUndefined();
  });

  test("picks the targets a source reports, once each, sorted", () => {
    expect(sourcedBy(MODEL, SOURCE.pullRequest, ["github:o/r#2", "shell:b", "github:o/r#1", "github:o/r#2", "github:o"])).toEqual([
      "github:o/r#1",
      "github:o/r#2",
    ]);
  });
});

describe("a target's statuses", () => {
  const github = MODEL.targets["github"]!;

  test("read a source's word by their reads, or by their own name where they give none", () => {
    expect([statusOfWord(github, "MERGED"), statusOfWord(github, "OPEN"), statusOfWord(github, "merged")]).toEqual([
      "merged",
      "open",
      undefined,
    ]);
    expect(statusOfWord(MODEL.targets["shell"]!, "completed")).toBe("completed");
    expect(statusOfWord(MODEL.targets["session"]!, "completed")).toBeUndefined();
  });

  test("carry their watch rules, a closed status final", () => {
    expect(statusRule(MODEL, "github:o/r#1", "merged")?.resolves).toEqual({ rel: "about", outcome: "done", preset: "review" });
    expect(statusRule(MODEL, "github:o/r#1", "closed")?.resolves).toEqual({ rel: "about", outcome: "dropped", preset: "review" });
    expect(statusRule(MODEL, "shell:b", "failed")).toMatchObject({ unblocks: true, warns: true });
    expect(statusRule(MODEL, "github:o/r#1", "constructor")).toBeUndefined();
    expect([isFinal(MODEL, "shell:b", "completed"), isFinal(MODEL, "shell:b", "running"), isFinal(MODEL, "x", "y")]).toEqual([
      true,
      false,
      false,
    ]);
    expect([statusRank(MODEL, "github:o/r#1", "open"), statusRank(MODEL, "github:o/r#1", "closed"), statusRank(MODEL, "github:o/r#1", "x")]).toEqual([
      0, 2, 3,
    ]);
  });

  test("a closed pull request is undone by an open or a merged one, which it gives way to; a merge and a finished shell by nothing", () => {
    const PR = "github:o/r#1";
    const pairs = [
      ["open", "closed"],
      ["merged", "closed"],
      ["closed", "closed"],
      ["running", "closed"],
      ["open", "merged"],
      ["closed", "merged"],
      ["closed", "open"],
    ] as const;

    expect(pairs.map(([status, undone]) => undoes(MODEL, PR, status, undone))).toEqual([true, true, false, false, false, false, false]);
    expect(undoes(MODEL, "shell:b", "running", "completed")).toBe(false);
    expect(pairs.map(([status, now]) => keeps(MODEL, PR, now, status))).toEqual([false, false, true, true, true, true, false]);
    expect([keeps(MODEL, "shell:b", "completed", "running"), keeps(MODEL, "shell:b", "running", "completed")]).toEqual([true, false]);
  });

  test("of the spec are the node's table: a merged pull request resolves a review as done, a closed one as dropped, a finished shell unblocks", () => {
    const watched = Object.fromEntries(
      Object.entries(MODEL.targets).map(([name, type]) => [
        name,
        Object.entries(type.statuses ?? {})
          .filter(([, status]) => status.unblocks === true || status.resolves !== undefined)
          .map(([status]) => status),
      ]),
    );

    expect(watched).toEqual({
      shell: ["completed", "failed", "killed"],
      workflow: ["completed", "failed", "killed"],
      agent: ["completed", "failed", "killed"],
      monitor: ["fired", "expired"],
      wakeup: ["fired"],
      session: [],
      branch: [],
      github: ["merged", "closed"],
      ci: ["passed", "failed"],
      task: [],
    });
    expect(MODEL.targets["session"]?.statuses).toBeUndefined();
    expect(MODEL.targets["task"]?.of).toBe("record");
    expect(statusRule(MODEL, "github:o/r#1", "closed")?.unblocks).toBeUndefined();
  });

  test("of the spec warn of an end that went wrong: a failed or killed task, a failed run, a closed pull request", () => {
    const warning = Object.entries(MODEL.targets).flatMap(([name, type]) =>
      Object.entries(type.statuses ?? {}).flatMap(([status, rule]) => (rule.warns === true ? [`${name}.${status}`] : [])),
    );

    expect(warning).toEqual([
      "shell.failed",
      "shell.killed",
      "workflow.failed",
      "workflow.killed",
      "agent.failed",
      "agent.killed",
      "github.closed",
      "ci.failed",
    ]);
  });

  test("act on an item only through a relation their watch rules act through, for the item's preset", () => {
    expect(actsThrough(MODEL, "github:o/r#1", "about", "review")).toBe(true);
    expect(actsThrough(MODEL, "github:o/r#1", "about", "approval")).toBe(false);
    expect(actsThrough(MODEL, "github:o/r#1", "about", undefined)).toBe(false);
    expect(actsThrough(MODEL, "github:o/r#1", "blocked-by", undefined)).toBe(true);
    expect(actsThrough(MODEL, "shell:b", "about", undefined)).toBe(false);
    expect(actsThrough(MODEL, "shell:b", "blocked-by", undefined)).toBe(true);
    expect(actsThrough(MODEL, "session:x", "blocked-by", undefined)).toBe(false);
    expect(actsThrough(RENAMED, "ticket:o/r#1", "concerns", "check")).toBe(true);
  });

  test("unblock through the relations the derived fields read a target's category through, and no other", () => {
    expect(unblockedThrough(MODEL)).toEqual(["blocked-by"]);
    expect(unblockedThrough({ ...MODEL, derived: {} })).toEqual([]);
  });
});

describe("a question already answered", () => {
  test("is recorded by the model's event that creates it closed, which only the observer's class may fire", () => {
    expect(recordRuleOf(MODEL)).toEqual({ verb: "record", kind: "question", payload: "payload", cites: "cites", summary: "summary", response: "response" });
    expect(recordRuleOf(RENAMED)).toBeUndefined();
  });

  test("is an event raising the question, owned by the user, its options lettered by the grammar's letters, its answer the words given", () => {
    const answered = { question: "Which?", options: ["One", "Two"], picks: "one", answer: "One", by: "external:claude-code", in: "a0000001" };
    const LETTERS = SPEC.reference.letters;

    expect(answeredQuestion(MODEL, answered, LETTERS)).toEqual({
      verb: "record",
      by: "external:claude-code",
      in: "a0000001",
      args: {
        kind: "question",
        owner: "user",
        summary: "Which?",
        response: { picks: "one", options: [{ letter: "A", name: "One" }, { letter: "B", name: "Two" }] },
        payload: { words: "One" },
      },
    });
    expect(answeredQuestion(RENAMED, answered, LETTERS)).toBeUndefined();
    expect(answeredQuestion(MODEL, { ...answered, options: Array.from({ length: 27 }, (_, n) => `o${n}`) }, LETTERS)).toBeUndefined();
    expect(answeredQuestion(MODEL, { ...answered, options: ["One", "Two", "Three"] }, { first: "P", last: "Q" })).toBeUndefined();
    expect(answeredQuestion(MODEL, answered, { first: "P", last: "Q" })?.args?.["response"]).toEqual({
      picks: "one",
      options: [{ letter: "P", name: "One" }, { letter: "Q", name: "Two" }],
    });
  });
});

describe("an observation", () => {
  test("is the model's watching event, by its verb and its arguments' names", () => {
    expect(watchRuleOf(MODEL)).toEqual({ verb: "observe", target: "target", status: "status" });
    expect(watchRuleOf(RENAMED)).toEqual({ verb: "spot", target: "aim", status: "reading" });
  });

  test("is a report on a target: every event that watches a target argument, creating no item and taking no session, whatever its verb", () => {
    const reports = (model: ItemShape) =>
      Object.entries(model.events)
        .filter(([, rule]) => isReport(rule))
        .map(([verb]) => verb);

    expect(reports(MODEL)).toEqual(["observe"]);
    expect(reports(RENAMED)).toEqual(["spot"]);
    expect(reports({ ...MODEL, events: { ...MODEL.events, witness: MODEL.events["observe"] } } as ItemShape)).toEqual(["observe", "witness"]);
  });

  test("names its target and its status, its observer, turn, time and record", () => {
    const by = observerOf(MODEL, "claude-code");

    expect(by).toBe("external:claude-code");
    expect(observation(MODEL, { target: "shell:b1", status: "completed", by, in: "a0000001", at: "2026-11-28T00:00:00Z", evidence: "r-1" })).toEqual({
      verb: "observe",
      by,
      in: "a0000001",
      at: "2026-11-28T00:00:00Z",
      args: { target: "shell:b1", status: "completed" },
      evidence: "r-1",
    });
    expect(observation(RENAMED, { target: "peer:x", by: "outsider:peer", in: "a0000001" })).toEqual({
      verb: "spot",
      by: "outsider:peer",
      in: "a0000001",
      args: { aim: "peer:x" },
    });
  });

  test("resolves an item of a preset by the event the observer may close it with that outcome, and by none where no event lets it", () => {
    expect(resolveRuleOf(MODEL, "done", "review")).toEqual({ verb: "resolve", outcome: "outcome" });
    expect(resolveRuleOf(MODEL, "dropped", "review")).toEqual({ verb: "resolve", outcome: "outcome" });
    expect(resolveRuleOf(MODEL, "superseded", "review")).toBeUndefined();
    // Only a task's observer may resolve it, and a question's answer is the user's alone.
    expect(resolveRuleOf(MODEL, "answered", "decision")).toBeUndefined();
    expect(resolveRuleOf(MODEL, "withdrawn", "approval")).toBeUndefined();
    expect(resolveRuleOf(MODEL, "done", "no-such-preset")).toBeUndefined();
    expect(resolveRuleOf(RENAMED, "completed", "check")).toEqual({ verb: "settle", outcome: "outcome" });
    expect(resolveRuleOf(RENAMED, "retracted", "choice")).toBeUndefined();
    expect(resolveRuleOf(RENAMED, "rung", "check")).toBeUndefined();
  });

  test("is none where the model has no event that watches a target", () => {
    const { observe: _observe, ...events } = SPEC.item.events;

    expect(observation({ ...MODEL, events }, { target: "shell:b", by: "external:x", in: "a" })).toBeUndefined();
  });
});
