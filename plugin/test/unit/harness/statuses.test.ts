// The harness's status readers: a running agent's, from the list the
// engine gives, and a running shell's, which the engine's API gives none
// of, behind the same shape as the github target's reader; and a reading
// of every target type, from a record or a read.

import { describe, test } from "node:test";
import { expect } from "expect";

import { ciStatusesOf, pullStatusesOf } from "../../../src/artefacts/pull-requests.ts";
import { turnsOf } from "../../../src/harness/claude-code.ts";
import { agentStatusesOf, shellStatusesOf } from "../../../src/harness/statuses.ts";
import { SPEC } from "../../../src/protocol/spec.ts";
import { typeOf } from "../../../src/protocol/targets.ts";
import type { ItemShape } from "../../../types/index.d.ts";
import { RENAMED_ITEM } from "../../fixtures/item-spec.ts";
import { assistant, human, notification, peer, stoppedFor, toolCall } from "../../fixtures/records.ts";

const MODEL = SPEC.item;
const BY = "external:claude-code";
const AT = "2026-11-28T10:00:00.000Z";

describe("the agent target's status reader", () => {
  test("reads each agent's status from the engine's list, by its id", () => {
    const agents = [
      { id: "a48bb", status: "running" },
      { id: "a77cc", status: "completed" },
      { id: "a99dd", status: "exploded" },
    ];

    expect(
      agentStatusesOf(MODEL, ["agent:a48bb", "agent:a77cc", "agent:a99dd", "agent:a00ee", "shell:b1", "agent:a48bb"], agents, AT),
    ).toEqual([
      { target: "agent:a00ee", by: BY, unreadable: "the engine lists no agent a00ee" },
      { target: "agent:a48bb", by: BY, status: "running", word: "running", at: AT, evidence: "agent.list" },
      { target: "agent:a77cc", by: BY, status: "completed", word: "completed", at: AT, evidence: "agent.list" },
      { target: "agent:a99dd", by: BY, unreadable: "the engine gave its status as exploded, which no status of agent reads" },
    ]);
  });

  test("reads an agent the engine says stopped or cancelled as killed, by the spec's words", () => {
    expect(
      agentStatusesOf(MODEL, ["agent:a1", "agent:a2"], [{ id: "a1", status: "stopped" }, { id: "a2", status: "cancelled" }], AT).map(
        (read) => ("status" in read ? read.status : read.unreadable),
      ),
    ).toEqual(["killed", "killed"]);
  });

  test("says why where the engine couldn't list its agents", () => {
    expect(agentStatusesOf(MODEL, ["agent:a48bb"], { failed: "agent.list: no such method" }, AT)).toEqual([
      { target: "agent:a48bb", by: BY, unreadable: "the engine couldn't list its agents: agent.list: no such method" },
    ]);
  });
});

describe("the shell target's status reader", () => {
  test("reads none, and says why: the engine's API gives no running shell's status", () => {
    expect(shellStatusesOf(MODEL, ["shell:b1", "agent:a1"], undefined, AT)).toEqual([
      { target: "shell:b1", by: BY, unreadable: "the engine's API gives no running shell's status, only the notification its end sends" },
    ]);
  });

  test("reads the shell targets of another model's type, by that model's observer", () => {
    expect(shellStatusesOf(RENAMED_ITEM as unknown as ItemShape, ["job:b1", "shell:b1"], undefined, AT)).toEqual([
      { target: "job:b1", by: "outsider:claude-code", unreadable: "the engine's API gives no running shell's status, only the notification its end sends" },
    ]);
  });
});

describe("the target types' readings", () => {
  test("every target type the spec names has a reading the adapter makes of a record, or a read a status reader makes", () => {
    const notice = (id: string, call: string, status: string) =>
      notification(`${id}000000`, `<task-notification>\n<task-id>${id}</task-id>\n<tool-use-id>${call}</tool-use-id>\n<status>${status}</status>\n</task-notification>`);
    const records = [
      human("aaaa1111", "go"),
      toolCall("Bash", "toolu_bash", { command: "x", run_in_background: true }),
      toolCall("Workflow", "toolu_flow", { name: "release" }),
      toolCall("Monitor", "toolu_monitor", { command: "x" }),
      toolCall("ScheduleWakeup", "toolu_wake", { delaySeconds: 60 }),
      toolCall("TaskUpdate", "toolu_task", { taskId: "1", status: "completed" }),
      stoppedFor("end_turn", assistant("Started.")),
      notice("b1", "toolu_bash", "completed"),
      notice("w1", "toolu_flow", "completed"),
      notice("m1", "toolu_monitor", "stopped"),
      peer("cccc3333", '<agent-message from="a1">\nPushed `harness-observations-as-events`.\n</agent-message>'),
      peer("dddd4444", "<cross-session-message>x</cross-session-message>"),
    ];
    const observed = turnsOf(records).flatMap((turn) => turn.events ?? []).flatMap((entry) => {
      const target = "args" in entry ? entry.args?.["target"] : undefined;

      return typeof target === "string" ? [target] : [];
    });
    const gh = JSON.stringify({ data: { pr0: { pullRequest: { state: "OPEN" } } } });
    const read = [
      ...pullStatusesOf(MODEL, ["github:o/r#1"], { stdout: gh }, AT),
      ...ciStatusesOf(MODEL, ["ci:o/r/7"], { "ci:o/r/7": { stdout: JSON.stringify({ status: "in_progress" }) } }, AT),
      ...agentStatusesOf(MODEL, ["agent:a1"], [{ id: "a1", status: "running" }], AT),
    ].flatMap((each) => ("status" in each ? [each.target] : []));
    const typed = (targets: readonly string[]) => [...new Set(targets.map((target) => typeOf(MODEL, target) ?? ""))].toSorted();

    expect(typed([...observed, ...read])).toEqual(Object.keys(MODEL.targets).toSorted());
    expect(typed(read)).toEqual(["agent", "ci", "github"]);
  });
});
