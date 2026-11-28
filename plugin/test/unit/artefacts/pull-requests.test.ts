import { describe, test } from "node:test";
import { expect } from "expect";
import fc from "fast-check";

import {
  ciStatusQuery,
  ciStatusesOf,
  ghSaid,
  mergedRefs,
  pullRefOf,
  pullRequestsOf,
  pullStatusQuery,
  pullStatusesOf,
  pullTargetOf,
} from "../../../src/artefacts/pull-requests.ts";
import { pullRequestsToAsk } from "../../../src/items/outstanding.ts";
import { SPEC } from "../../../src/protocol/spec.ts";
import type { ItemShape, StatusRead, Turn } from "../../../types/index.d.ts";
import { RENAMED_ITEM } from "../../fixtures/item-spec.ts";
import { REVIEW_REPLY } from "../../fixtures/review.ts";
import { turnOf } from "../../fixtures/turns.ts";

const MODEL = SPEC.item;
const FIRST = "9efb08a1";
const SECOND = "b2c3d4e5";
const WINDOW = 20;
const GITHUB = "external:github";
const AT = "2026-11-28T10:00:00.000Z";

/** One turn of the user's: its id, its prompt, and its replies. */
const turn = (id: string, text: string, ...replies: readonly string[]): Turn =>
  turnOf(id, text, { replies });

/** `gh`'s answer to the GraphQL call, its `data` as given. */
const answered = (data: unknown) => ({ stdout: JSON.stringify({ data }) });

describe("a Review item's pull requests", () => {
  test("the pull requests an item names", () => {
    expect(pullRequestsOf(REVIEW_REPLY)).toEqual(["nhooey/kanban#21", "nhooey/kanban#22"]);
  });

  test("are the github link targets, each read back as the reference it was", () => {
    expect(pullTargetOf(MODEL, "nhooey/kanban#21")).toBe("github:nhooey/kanban#21");
    expect(pullRefOf(MODEL, "github:nhooey/kanban#21")).toBe("nhooey/kanban#21");
    expect(pullTargetOf(MODEL, "kanban#21")).toBeUndefined();
    expect(pullRefOf(MODEL, "shell:b1")).toBeUndefined();
    expect(pullRefOf(MODEL, "github:nhooey/kanban#x")).toBeUndefined();
  });

  test("never name a repository `.` or `..`, nor a number GraphQL can't hold or writes with a leading zero", () => {
    for (const ref of ["./kanban#1", "nhooey/..#1", "../..#1", "o/r#007", "o/r#2147483648", "o/r#99999999999999999999"]) {
      expect(pullTargetOf(MODEL, ref)).toBeUndefined();
    }
    expect(pullTargetOf(MODEL, "o.k/r..x#2147483647")).toBe("github:o.k/r..x#2147483647");
    expect(pullRefOf(MODEL, "github:../r#1")).toBeUndefined();
    expect(pullRefOf(MODEL, "github:o/r#01")).toBeUndefined();
  });
});

describe("the github target's status reader", () => {
  const targets = ["github:nhooey/kanban#21", "github:nhooey/kanban#22", "github:nhooey/kanban#24"];

  test("asks GitHub about every pull request in one gh call", () => {
    const refs = pullRequestsToAsk([turn(FIRST, "go", REVIEW_REPLY), turn(SECOND, "more", "Prose.")], WINDOW);
    const { ordered, argv } = pullStatusQuery(MODEL, refs.flatMap((ref) => pullTargetOf(MODEL, ref) ?? []));

    expect(ordered).toEqual(["github:nhooey/kanban#21", "github:nhooey/kanban#22"]);
    expect(argv.slice(0, 4)).toEqual(["gh", "api", "graphql", "-f"]);
    expect(argv[4]).toContain('pr0: repository(owner: "nhooey", name: "kanban") { pullRequest(number: 21)');
    expect(argv[4]).toContain('pr1: repository(owner: "nhooey", name: "kanban") { pullRequest(number: 22) { state } }');
    expect(argv.slice(5)).toEqual(["--hostname", "github.com"]);
  });

  test("asks nothing of a target that names no pull request gh can be asked about, or another type's", () => {
    expect(pullStatusQuery(MODEL, ['github:o"){x}/r#1', "github:o/r#1", "shell:b1", "github:o/r#1"]).ordered).toEqual([
      "github:o/r#1",
    ]);
    expect(pullStatusQuery(MODEL, []).argv).toEqual([]);
  });

  test("refuses a target whose number GraphQL can't hold alone, asking about the rest", () => {
    const big = "github:o/r#2147483648";
    const { ordered, argv } = pullStatusQuery(MODEL, [big, "github:o/r#1", "github:./r#2"]);

    expect(ordered).toEqual(["github:o/r#1"]);
    expect(argv[4]).not.toContain("2147483648");
    expect(pullStatusesOf(MODEL, [big, "github:o/r#1"], answered({ pr0: { pullRequest: { state: "OPEN" } } }), AT)).toEqual([
      { target: "github:o/r#1", by: GITHUB, status: "open", word: "OPEN", at: AT, evidence: "gh api graphql" },
      { target: big, by: GITHUB, unreadable: "it names no pull request gh can be asked about" },
    ]);
  });

  test("reads each pull request's state as its status, by the observer, at the time it was read", () => {
    const reads = pullStatusesOf(
      MODEL,
      targets,
      answered({ pr0: { pullRequest: { state: "MERGED" } }, pr1: { pullRequest: { state: "OPEN" } }, pr2: { pullRequest: { state: "CLOSED" } } }),
      AT,
    );

    expect(reads).toEqual([
      { target: targets[0], by: GITHUB, status: "merged", word: "MERGED", at: AT, evidence: "gh api graphql" },
      { target: targets[1], by: GITHUB, status: "open", word: "OPEN", at: AT, evidence: "gh api graphql" },
      { target: targets[2], by: GITHUB, status: "closed", word: "CLOSED", at: AT, evidence: "gh api graphql" },
    ]);
  });

  test("says why a status can't be read: gh that failed, no state for one, or a state no status reads", () => {
    const unreadable = (answer: Parameters<typeof pullStatusesOf>[2]) =>
      pullStatusesOf(MODEL, targets.slice(0, 2), answer, AT).map((read) => ("unreadable" in read ? read.unreadable : read.status));

    expect(unreadable({ failed: "gh: not found" })).toEqual([
      "gh couldn't be asked: gh: not found",
      "gh couldn't be asked: gh: not found",
    ]);
    expect(unreadable(answered({ pr0: { pullRequest: { state: "DRAFTED" } }, pr1: null }))).toEqual([
      "gh gave its state as DRAFTED, which no status of github reads",
      "gh gave no state for it",
    ]);
    for (const broken of ["", "not json", "[]", '{"data": null}', '{"errors": [{"message": "Bad credentials"}]}']) {
      expect(pullStatusesOf(MODEL, targets.slice(0, 1), { stdout: broken }, AT)).toEqual([
        { target: targets[0], by: GITHUB, unreadable: "gh gave no state for it" },
      ]);
    }
    expect(pullStatusesOf(MODEL, ['github:o"/r#1'], answered({}), AT)).toEqual([
      { target: 'github:o"/r#1', by: GITHUB, unreadable: "it names no pull request gh can be asked about" },
    ]);
  });

  test("says gh's exit code of each target it gave no state, and the first line of its error output once of the call, with any token hidden", () => {
    const token = `ghp_${"a1".repeat(18)}`;
    const answer = {
      stdout: JSON.stringify({ data: { pr0: { pullRequest: { state: "OPEN" } }, pr1: null, pr2: null } }),
      exit: 1,
      stderr: `\n  GraphQL: Could not resolve to a PullRequest with the number of 22, token ${token}\nmore\n`,
    };
    const reads = pullStatusesOf(MODEL, targets, answer, AT);

    expect(reads.map((read) => ("unreadable" in read ? read.unreadable : read.status))).toEqual([
      "open",
      "gh exited with 1 and gave no state for it",
      "gh exited with 1 and gave no state for it",
    ]);
    expect(ghSaid(answer)).toBe("gh exited with 1: GraphQL: Could not resolve to a PullRequest with the number of 22, token [token hidden].");
    expect([ghSaid({ ...answer, exit: 0 }), ghSaid({ ...answer, stderr: "\n \n" }), ghSaid({ failed: "x" }), ghSaid({ stdout: "" })]).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
    expect(JSON.stringify(reads)).not.toContain(token);
    expect(
      pullStatusesOf(MODEL, targets.slice(0, 1), { failed: `Error: github_pat_${"x".repeat(30)} refused` }, AT),
    ).toEqual([{ target: targets[0], by: GITHUB, unreadable: "gh couldn't be asked: Error: [token hidden] refused" }]);
    expect(pullStatusesOf(MODEL, targets.slice(0, 1), { stdout: "", exit: 0, stderr: "" }, AT)).toEqual([
      { target: targets[0], by: GITHUB, unreadable: "gh gave no state for it" },
    ]);
  });

  test("never throws, whatever gh answers", () => {
    fc.assert(
      fc.property(fc.string(), fc.option(fc.integer()), fc.option(fc.string()), (stdout, exit, stderr) => {
        expect(() =>
          pullStatusesOf(MODEL, targets, { stdout, ...(exit === null ? {} : { exit }), ...(stderr === null ? {} : { stderr }) }, AT),
        ).not.toThrow();
      }),
    );
  });

  test("gives the references the reads found merged, by gh's word, and no closed, open or unread one's", () => {
    const reads: readonly StatusRead[] = [
      { target: targets[0] ?? "", by: GITHUB, status: "merged", word: "MERGED" },
      { target: targets[1] ?? "", by: GITHUB, status: "open", word: "OPEN" },
      { target: targets[2] ?? "", by: GITHUB, status: "closed", word: "CLOSED" },
      { target: "github:o/r#9", by: GITHUB, unreadable: "gh gave no state for it" },
    ];

    expect(mergedRefs(MODEL, reads)).toEqual(["nhooey/kanban#21"]);
  });

  test("reads the targets of another model's type that its source reports, by that model's words", () => {
    const model = RENAMED_ITEM as unknown as ItemShape;

    expect(pullTargetOf(model, "o/r#1")).toBe("ticket:o/r#1");
    expect(
      pullStatusesOf(model, ["ticket:o/r#1", "ticket:o/r#2", "github:o/r#3"], answered({ pr0: { pullRequest: { state: "MERGED" } }, pr1: { pullRequest: { state: "CLOSED" } } }), AT),
    ).toEqual([
      { target: "ticket:o/r#1", by: "outsider:github", status: "landed", word: "MERGED", at: AT, evidence: "gh api graphql" },
      { target: "ticket:o/r#2", by: "outsider:github", status: "shut", word: "CLOSED", at: AT, evidence: "gh api graphql" },
    ]);
  });
});

describe("the ci target's status reader", () => {
  test("asks gh about one run, in its repository", () => {
    expect(ciStatusQuery(MODEL, "ci:nhooey/kanban/123")).toEqual([
      "gh",
      "run",
      "view",
      "123",
      "--repo",
      "nhooey/kanban",
      "--json",
      "status,conclusion",
    ]);
    expect(ciStatusQuery(MODEL, "ci:nhooey/kanban/x1")).toBeUndefined();
    expect(ciStatusQuery(MODEL, "ci:../kanban/1")).toBeUndefined();
    expect(ciStatusQuery(MODEL, "github:o/r#1")).toBeUndefined();
  });

  test("reads a finished run by its conclusion, and a running one by its status", () => {
    const reads = ciStatusesOf(
      MODEL,
      ["ci:o/r/1", "ci:o/r/2", "ci:o/r/3", "ci:o/r/4", "ci:o/r/5"],
      {
        "ci:o/r/1": { stdout: JSON.stringify({ status: "completed", conclusion: "success" }) },
        "ci:o/r/2": { stdout: JSON.stringify({ status: "in_progress", conclusion: "" }) },
        "ci:o/r/3": { stdout: JSON.stringify({ status: "completed", conclusion: "timed_out" }) },
        "ci:o/r/4": { failed: "exit 1" },
        "ci:o/r/5": { stdout: "", exit: 4, stderr: "HTTP 404: Not Found\n" },
      },
      AT,
    );

    expect(reads.map((read) => ("unreadable" in read ? read.unreadable : read.status))).toEqual([
      "passed",
      "running",
      "failed",
      "gh couldn't be asked: exit 1",
      "gh exited with 4 and gave no state for it: HTTP 404: Not Found",
    ]);
  });
});
