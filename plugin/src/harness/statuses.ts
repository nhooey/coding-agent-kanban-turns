// The harness's status readers: what the engine says live of a running
// agent, and of a running shell, each read into the statuses of the link
// targets of its source's type in the model it's given, behind the same
// shape as the github target's reader in artefacts/pull-requests.ts: the
// model, the targets, what the source answered, and the time, to the
// reads. The engine lists its agents, each with its status; its API gives
// no running shell's status, only the task notification its end sends,
// which the adapter reads. No `$`, no I/O: the hooks ask the engine and
// hand its answer here.

import { ID_PART, SOURCE, observerOf, partsOf, sourcedBy, statusOfWord, targetType, typeOf } from "../protocol/targets.ts";
import type { ItemShape, StatusRead } from "../../types/index.d.ts";
import { HARNESS } from "./observations.ts";

/** What the reads cite: the engine's call. */
const AGENT_LIST = "agent.list";

/** An agent as the engine lists it: its id and its status. */
export type AgentListed = Readonly<{ id: string; status: string }>;

/** What the engine answered a list of its agents with, or why it couldn't. */
export type AgentAnswer = readonly AgentListed[] | Readonly<{ failed: string }>;

/** A target's id, by its form's `<id>`; empty where it has none. */
const idOf = (model: ItemShape, target: string): string => {
  const type = targetType(model, target);

  return (type === undefined ? undefined : partsOf(type.form, target)?.[ID_PART]) ?? "";
};

/**
 * The status of each agent among `targets`, as the engine's list of its
 * agents gives it, by the agent's id, read at `at`; or why it can't be
 * read: the engine couldn't list its agents, lists no agent of that id,
 * or gives a status no status of the agent type reads. A target of
 * another type is no agent's, and is left out.
 */
export const agentStatusesOf = (
  model: ItemShape,
  targets: readonly string[],
  answer: AgentAnswer,
  at?: string,
): readonly StatusRead[] => {
  const listed = new Map("failed" in answer ? [] : answer.map((agent) => [agent.id, agent] as const));
  const by = observerOf(model, HARNESS);

  return sourcedBy(model, SOURCE.agent, targets).map((target): StatusRead => {
    const type = targetType(model, target);
    const id = idOf(model, target);
    const agent = listed.get(id);
    const status = type === undefined || agent === undefined ? undefined : statusOfWord(type, agent.status);

    return "failed" in answer
      ? { target, by, unreadable: `the engine couldn't list its agents: ${answer.failed}` }
      : agent === undefined
        ? { target, by, unreadable: `the engine lists no agent ${id}` }
        : status === undefined
          ? {
              target,
              by,
              unreadable: `the engine gave its status as ${agent.status}, which no status of ${typeOf(model, target) ?? ""} reads`,
            }
          : { target, by, status, word: agent.status, ...(at === undefined ? {} : { at }), evidence: AGENT_LIST };
  });
};

/**
 * The status of each shell among `targets`: none can be read, as the
 * engine's API gives no running shell's status, so each says why and
 * closes nothing; a shell's end reaches the fold from its notification.
 * A target of another type is left out.
 */
export const shellStatusesOf = (
  model: ItemShape,
  targets: readonly string[],
  _answer: undefined,
  _at?: string,
): readonly StatusRead[] =>
  sourcedBy(model, SOURCE.shell, targets).map((target) => ({
    target,
    by: observerOf(model, HARNESS),
    unreadable: "the engine's API gives no running shell's status, only the notification its end sends",
  }));
