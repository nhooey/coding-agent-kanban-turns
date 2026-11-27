// Every golden case through the CLI's commands, its turns given both ways,
// as neutral turns on stdin and as a Claude Code transcript, and each reply
// as a draft: each command gives what the case expects. kanban.test.ts runs a case through
// cli/kanban.ts itself, and test/built/ through what the flake builds.

import { describe, test } from "node:test";
import { expect } from "expect";
import { readFileSync } from "node:fs";

import { answer, requestOf } from "../../../cli/run.ts";
import { DEFAULTS_FILE, loaded } from "../../../src/config/config.ts";
import { turnsOfJson } from "../../../cli/neutral.ts";
import { foldFailures, turnsOfCase } from "../../../tools/spec/cases.ts";
import type { GoldenCase } from "../../../tools/spec/cases.ts";
import { ROUTES, cliFailures, draftFailures, goldenCases, pluginFile } from "../../fixtures/cli.ts";
import type { Runner } from "../../fixtures/cli.ts";

/** A case with no turn's `kanban_options` call, as a session where only the derived skill loads writes it. */
const withoutCalls = (golden: GoldenCase): GoldenCase => ({
  ...golden,
  turns: golden.turns.map(({ decide: _decide, ...turn }) => turn),
});

const settings = loaded(
  { path: DEFAULTS_FILE, text: readFileSync(pluginFile(DEFAULTS_FILE), "utf8") },
  undefined,
);

/** The CLI's commands with no process: the arguments read, and the input handed over as the edge would, stdin's text as a `--draft -`'s. */
const run: Runner = (args, input) => {
  const request = requestOf("transcript" in input ? [...args, "--transcript", "session.jsonl"] : args);
  const text = "stdin" in input ? input.stdin : input.transcript;

  return "problems" in request
    ? { out: "", err: request.problems.join("\n"), code: 2 }
    : answer(request.value, {
        turns: text,
        draft: !request.value.help && request.value.draft === "-" ? text : undefined,
        settings,
        now: Date.now(),
      });
};

describe("the golden cases through the CLI", () => {
  for (const { name, golden } of goldenCases()) {
    for (const route of ROUTES) {
      test(`${name}, through ${route.name}, gives what it expects`, () => {
        expect(cliFailures(golden, run, route)).toEqual([]);
      });
    }
    test(`${name}: each reply, as a draft, gives the findings it expects`, () => {
      expect(draftFailures(golden, run)).toEqual([]);
    });
  }

  // The derived skill teaches no call to the plugin's buttons, so where it
  // stands in for the hooks no turn holds a `kanban_options` call, and
  // every answer is typed by reference. Each case gives the same count
  // line and roll-up with its turns' Decide calls left out.
  for (const { name, golden } of goldenCases()) {
    for (const route of ROUTES) {
      test(`${name} gives what it expects through ${route.name} with no Decide call, as the skill's turns have none`, () => {
        expect(cliFailures(withoutCalls(golden), run, route, false)).toEqual([]);
      });
    }
  }

  // The CLI reads a harness's own events from stdin, in each neutral turn's
  // `events`, and the fold reads them as it reads the case's.
  for (const { name, golden } of goldenCases()) {
    test(`${name}: its events, read as the CLI reads stdin, fold to the items it expects`, () => {
      const read = turnsOfJson(JSON.stringify(turnsOfCase(golden)));

      expect("value" in read ? foldFailures(golden, read.value) : read.problems).toEqual([]);
    });
  }

  test("some case carries events, so the fold is run on some", () => {
    expect(goldenCases().filter(({ golden }) => golden.turns.some((turn) => (turn.events ?? []).length > 0))).not.toEqual([]);
  });

  test("some case carries a Decide call, so leaving the calls out changes it", () => {
    expect(
      goldenCases().filter(({ golden }) => golden.turns.some((turn) => (turn.decide ?? []).length > 0)),
    ).not.toEqual([]);
  });

  test("a reply whose findings are changed by hand fails as a draft", () => {
    const found = goldenCases().find(({ name }) => name === "lint-layout-findings.yaml");
    const golden = found?.golden;
    const [first, ...rest] = golden?.turns ?? [];

    expect(first).toBeDefined();
    if (golden !== undefined && first !== undefined) {
      const changed = {
        ...golden,
        turns: [{ ...first, replies: first.replies.map((reply) => ({ ...reply, lint: [] })) }, ...rest],
      };

      expect(draftFailures(changed, run)).toEqual([
        "lint --draft - turns[0].replies[0]: exited 1, not 0: ",
        'lint --draft - turns[0].replies[0]: expected [], got [{"line":2,"rule":"underline-width"}]',
      ]);
    }
  });

  test("a case whose expectation is changed by hand fails", () => {
    const found = goldenCases().find(({ name }) => name === "decide-answered-by-reference.yaml");
    const golden = found?.golden;

    expect(golden).toBeDefined();
    if (golden !== undefined) {
      const changed = { ...golden, expect: { ...golden.expect, counts: "📌 Outstanding: 🧠 2" } };

      expect(cliFailures(changed, run, ROUTES[0]!, false)).toEqual([
        `stdin: count: expected "📌 Outstanding: 🧠 2", got "📌 Outstanding: 🧠 1"`,
      ]);
    }
  });
});
