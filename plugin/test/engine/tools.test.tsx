import { expect, test } from "claude-code/testing";
import type { Engine } from "claude-code/testing";
import type { On } from "claude-code";

// The tools that do what the kanban skill's scripts did, kanban_outstanding
// and kanban_lint, and the reply lint the turn's end runs, driven through
// the engine. The test kit loads this file alone, so it builds its own
// transcript and engine, as pane.test.tsx does for the pane.

type TranscriptRecord = Readonly<Record<string, unknown>>;

const PLUGIN = "coding-agent-kanban-turns";
const OPTIONS = `mcp__${PLUGIN}__kanban_options`;
const OUTSTANDING = `mcp__${PLUGIN}__kanban_outstanding`;
const LINT = `mcp__${PLUGIN}__kanban_lint`;
const TRANSCRIPT = "/home/neil/.claude/projects/-work/session-1.jsonl";
const USER_FOLDER = "/home/neil/coding-agent-kanban-turns/";
const BR = "  ";

/** A prompt the user typed, its turn's id `id`. */
const human = (id: string, text: string): TranscriptRecord => ({
  isSidechain: false,
  type: "user",
  promptId: `${id}-0000-4000-8000-000000000000`,
  turnOrigin: "human",
  origin: { kind: "human" },
  message: { role: "user", content: text },
});

/** A reply: its text, and a `kanban_options` call for each of `calls`. */
const assistant = (text: string, calls: readonly unknown[] = []): TranscriptRecord => ({
  isSidechain: false,
  type: "assistant",
  message: {
    role: "assistant",
    content: [
      { type: "text", text },
      ...calls.map((input) => ({
        type: "tool_use",
        id: "toolu_1",
        name: OPTIONS,
        input,
      })),
    ],
  },
});

const ITEM = {
  turn: "9efb08a1",
  list: "Decide",
  number: 1,
  summary: "Which cache to keep",
  kind: "radio",
  ref: "9efb08a1.Decide.1",
  options: [
    { letter: "A", name: "Disk" },
    { letter: "B", name: "Memory" },
  ],
} as const;

// A reply in the protocol's shape: a Pending item, a Review item naming a
// pull request with its repository, and a Decide item with its options.
const REPLY = [
  "Some work.",
  "",
  `🚧 **Pending:**${BR}`,
  "▔▔▔▔▔▔▔▔▔▔▔",
  "1. **Rework the loader**",
  "",
  `🔍 **Review:**${BR}`,
  "▔▔▔▔▔▔▔▔▔▔",
  "1. **nhooey/kanban#21 The loader's rework**",
  "",
  `🧠 **Decide:**${BR}`,
  "▔▔▔▔▔▔▔▔▔▔",
  `1. **Which cache to keep**${BR}`,
  "   🔘 A. **Disk**: it survives restarts.",
  "   🔘 B. **Memory**: simpler.",
  "",
].join("\n");

// The same reply with a header's underline one column short, on line 4.
const SHORT_UNDERLINE = REPLY.replace("▔▔▔▔▔▔▔▔▔▔▔\n1. **Rework", "▔▔▔▔▔▔▔▔▔▔\n1. **Rework");

const DEFAULTS = JSON.stringify({
  counts: { turns: 20, "gh-timeout-ms": 20000 },
  watch: { "stale-after-minutes": 60 },
  keys: { next: "j", previous: "k", submit: "s", reassess: "r", help: "h" },
  pane: {
    "close-when-all-submitted": true,
    facets: ["owner", "state", "turn"],
    folded: [
      { owner: "agent" },
      { owner: "external" },
      { owner: "user", state: "closed" },
      { owner: "agent", state: "closed" },
      { owner: "external", state: "closed" },
    ],
  },
  notes: { rows: 3 },
  actions: {
    note: { emoji: "💬", label: "Add a note" },
    todo: {
      done: { label: "Done", settled: "done" },
      skip: { label: "Skip", settled: "skipped" },
    },
    done: { emoji: "✅", label: "Done" },
    skip: { emoji: "🚫", label: "Skip" },
    start: { emoji: "🚀", label: "Start" },
    withdraw: { emoji: "🧹", label: "Withdraw" },
    "hand-over": { emoji: "🔀", label: "To agent" },
    reopen: { emoji: "🔁", label: "Reopen" },
    answer: { emoji: "💬", label: "Answer in words" },
  },
  labels: {
    actors: { user: "you", agent: "agent" },
    relations: { "blocked-by": "blocked by", frees: "frees", supersedes: "supersedes", about: "about", after: "after" },
    special: { "blocks-agent": "blocks the agent", reassessing: "being reassessed" },
    queued: "queued",
    refused: "refused",
    refusals: {
      verb: "no such action",
      item: "no such item",
      state: "not in this state",
      role: "not yours to do",
      condition: "a condition is unmet",
      outcome: "no such outcome",
      payload: "not in the right shape",
      option: "no such option",
      edited: "edited since",
      picks: "too many picks",
      cycle: "would close a cycle",
      superseded: "replaced by a question that takes other answers",
      unwatched: "owned outside the session, with no link a report watches",
    },
    separators: { label: ": ", list: ", ", word: " " },
  },
  marks: {
    sent: "✅",
    chosen: "✅",
    note: "💬",
    "settled-bar": "▌",
    collapsed: "▸",
    expanded: "▾",
    "tool-summary": "·",
    warns: "❗",
    buttons: {
      next: "↓",
      previous: "↑",
      submit: "📤",
      reassess: "🔄",
      help: "?",
      kanban: "📋",
    },
  },
  colors: {
    border: "promptBorder",
    "title-label": "inverseText",
    "title-background": "claude",
    code: "permission",
    hover: "suggestion",
    settled: "ide",
    kanban: "claude",
  },
  "roll-up": { "summary-width": 100 },
  lint: { "turn-end": true },
});

const base64Of = (bytes: Uint8Array): string =>
  btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(""));

/** What the engine beneath the plugin does otherwise than by default. */
type Options = Readonly<{
  /** What `gh` prints; it fails, as a `gh` not installed does, where this is undefined. */
  gh?: () => string | undefined;
  /** The defaults file's text, in place of `DEFAULTS`. */
  defaults?: string;
  /** The user's own settings file, where there is one. */
  user?: string;
}>;

/**
 * The engine beneath the plugin: the defaults file's text in `defaults`,
 * which a test may change, a transcript whose one turn writes `REPLY` and
 * raises `ITEM`, its records in `records`, which a test may add to, or
 * gone where `isTranscriptGone`; the tools the plugin registers in `tools`,
 * each sent prompt's context in `contexts`, each `gh` call in `runs`, what
 * the engine answers the next prompt with in `submitAnswer`, a `drop` to
 * refuse it, and the session's ids in `sessions`, each asked for taking the
 * first off until one is left, as a `/clear` moves the session on.
 */
const engine = (on: On, options: Options = {}) => {
  const { gh = () => "{}", defaults = DEFAULTS, user } = options;
  const state = {
    defaults,
    records: [human("9efb08a1", "go"), assistant(REPLY, [{ items: [ITEM] }])] as TranscriptRecord[],
    isTranscriptGone: false,
    tools: [] as Readonly<{ name: string; description: string }>[],
    contexts: [] as (readonly string[])[],
    runs: [] as (readonly string[])[],
    submitAnswer: undefined as { drop: string } | undefined,
    sessions: ["session-1"],
    answers: [] as string[],
  };
  const transcript = () =>
    new TextEncoder().encode(
      state.records.map((record) => `${JSON.stringify(record)}\n`).join(""),
    );
  on("tool.register", (_, e) => {
    state.tools.push({ name: e.name, description: e.description ?? "" });

    return { value: { tool: `mcp__${PLUGIN}__${e.name}` } };
  });
  on("command.register", (_, e) => ({ value: { command: e.name } }));
  on("process.run", (_, e) => {
    state.runs.push(e.argv);
    const stdout = gh();

    if (stdout === undefined) {
      throw new Error("gh: not found");
    }

    return {
      value: {
        exitCode: 0,
        stdout,
        stderr: "",
        isStdoutTruncated: false,
        isStderrTruncated: false,
      },
    };
  });
  on("ui.open", () => ({ value: { isPlaced: true } }));
  on("ui.panes", () => ({ value: [] }));
  on("session.id", () => ({
    value: (state.sessions.length > 1 ? state.sessions.shift() : state.sessions[0]) ?? "",
  }));
  on("session.cwd", () => ({ value: "/work" }));
  on("session.start", (_, e) => ({ cwd: e.cwd }));
  on("session.end", (_, e) => ({ sessionId: e.sessionId }));
  on("session.info", () => ({ value: { transcriptPath: TRANSCRIPT } }));
  on("env.get", () => ({ value: "/home/neil" }));
  on("fs.exists", (_, e) => ({
    value: !e.path.startsWith(USER_FOLDER) || user !== undefined,
  }));
  on("fs.read", (_, e) => {
    if (e.path.startsWith(USER_FOLDER)) {
      return { value: user ?? "" };
    }
    if (e.path !== TRANSCRIPT) {
      return { value: state.defaults };
    }
    const offset = e.offset ?? 0;

    return {
      value: {
        base64: base64Of(transcript().slice(offset, offset + (e.length ?? Infinity))),
      },
    };
  });
  on("fs.stat", (_, e) => {
    if (e.path === TRANSCRIPT && state.isTranscriptGone) {
      throw new Error(`no such file: ${TRANSCRIPT}`);
    }

    return {
      value: { kind: "file", size: transcript().length, mtimeMs: 0, isLink: false },
    };
  });
  on("prompt.submit", (_, e) => {
    state.contexts.push(e.context ?? []);
    const answer = state.submitAnswer;
    state.submitAnswer = undefined;

    return answer ?? { text: e.text };
  });
  on("turn.start", (_, e) => ({ turnId: e.turnId }));
  on("turn.complete", (_, e) => {
    state.answers.push(e.answer);

    return { text: e.answer };
  });

  return state;
};

/** A main-loop answer ending its turn. */
const answered = (turnId: string, answer: string) =>
  ({
    turnId,
    reason: "answer",
    answer,
    durationMs: 1000,
    isAborted: false,
  }) as const;

const GO = { text: "go", wait: false, origin: { kind: "composer" } } as const;

/** What a tool call answered, as text. */
const resultOf = (answer: Readonly<{ result?: unknown }>): string =>
  typeof answer.result === "string" ? answer.result : "";

test("the session's start registers kanban_outstanding and kanban_lint beside kanban_options", async ($, on) => {
  const state = engine(on);
  await $.session.start({ cwd: "/work", surface: "terminal", isInteractive: true });

  expect(state.tools.map((tool) => tool.name)).toEqual([
    "kanban_options",
    "kanban_outstanding",
    "kanban_lint",
    "kanban_item",
  ]);
  expect(state.tools[0]?.description).toContain("`kanban_outstanding`");
  expect(state.tools[0]?.description).not.toContain("outstanding.py");
});

test("kanban_outstanding gives the count line, the roll-up's draft and the open Decide items", async ($, on) => {
  engine(on);
  const text = resultOf(await $.tool.call({ tool: OUTSTANDING } as never));

  expect(text).toContain("📌 Outstanding: 🚧 1 · 🔍 1 · 🧠 1");
  expect(text).toContain(
    [
      `📌 **Outstanding from previous turns:**${BR}`,
      "━".repeat(35),
      `🚧 **Pending:**${BR}`,
      "- **Rework the loader** 🔖 9efb08a1₀",
    ].join("\n"),
  );
  expect(text).toContain(`"ref":"9efb08a1.Decide.1"`);
});

test("kanban_outstanding asks gh which pull requests merged, and leaves a merged one's Review item out", async ($, on) => {
  const state = engine(on, {
    gh: () => JSON.stringify({ data: { pr0: { pullRequest: { state: "MERGED" } } } }),
  });
  const text = resultOf(await $.tool.call({ tool: OUTSTANDING } as never));

  expect(state.runs.map((argv) => argv.slice(0, 3))).toEqual([["gh", "api", "graphql"]]);
  expect(text).toContain("📌 Outstanding: 🚧 1 · 🧠 1");
  expect(text).not.toContain("🔍 **Review:**");
  expect(text).not.toContain("merged is unknown");
});

test("kanban_outstanding keeps a closed pull request's Review item, which only a merge settles", async ($, on) => {
  engine(on, {
    gh: () => JSON.stringify({ data: { pr0: { pullRequest: { state: "CLOSED" } } } }),
  });
  const text = resultOf(await $.tool.call({ tool: OUTSTANDING } as never));

  expect(text).toContain("📌 Outstanding: 🚧 1 · 🔍 1 · 🧠 1");
  expect(text).not.toContain("merged is unknown");
});

test("kanban_outstanding says the merges are unknown where gh fails, and keeps the Review item", async ($, on) => {
  engine(on, { gh: () => undefined });
  const text = resultOf(await $.tool.call({ tool: OUTSTANDING } as never));

  expect(text).toMatch(/^Which pull requests merged is unknown: `gh` didn't answer/);
  expect(text).toContain("📌 Outstanding: 🚧 1 · 🔍 1 · 🧠 1");
});

test("kanban_outstanding says why, where the transcript can't be read", async ($, on) => {
  const state = engine(on);
  state.isTranscriptGone = true;
  const text = resultOf(await $.tool.call({ tool: OUTSTANDING } as never));

  // The engine reports the failed read in its own words.
  expect(text).toMatch(/^What earlier turns leave open could not be read: .*fs\.stat/);
  expect(text).not.toContain("Count line");
});

test("kanban_outstanding says why, where the settings can't be used", async ($, on) => {
  engine(on, { defaults: "counts: [" });
  const text = resultOf(await $.tool.call({ tool: OUTSTANDING } as never));

  expect(text).toMatch(/^What earlier turns leave open could not be read: /);
  expect(text).toContain("config.yaml");
});

test("kanban_lint gives each finding in a draft, by its line and rule", async ($, on) => {
  engine(on);
  const text = resultOf(await $.tool.call({ tool: LINT, text: SHORT_UNDERLINE } as never));

  expect(text).toContain("The lint finds 1 finding");
  expect(text).toContain("4: [underline-width]");
});

test("kanban_lint says a draft that keeps every rule does", async ($, on) => {
  engine(on);

  expect(resultOf(await $.tool.call({ tool: LINT, text: REPLY } as never))).toBe(
    "The lint finds nothing: the draft keeps every rule it checks.",
  );
});

test("kanban_lint says no draft was given, where its call holds none", async ($, on) => {
  engine(on);

  expect(resultOf(await $.tool.call({ tool: LINT } as never))).toContain("No draft was given");
});

// REPLY with its Decide item's option B written as C, its option's name
// kept: the turn's kanban_options call gives the item A and B.
const RELETTERED = REPLY.replace("🔘 B. **Memory**", "🔘 C. **Memory**");

test("kanban_lint names each letter the draft's Decide list and the turn's kanban_options call don't share", async ($, on) => {
  engine(on);
  const text = resultOf(await $.tool.call({ tool: LINT, text: RELETTERED } as never));

  expect(text).toContain("The lint finds 2 findings");
  expect(text).toContain("13: [letter-not-in-list]");
  expect(text).toContain("option B of item Decide.1 is in the call and not in the list");
  expect(text).toContain("15: [letter-not-in-call]");
  expect(text).toContain("option C of item Decide.1 is in the list and not in the call");
});

test("kanban_lint leaves the Decide list unchecked against the calls where the transcript can't be read", async ($, on) => {
  const state = engine(on);
  state.isTranscriptGone = true;

  expect(resultOf(await $.tool.call({ tool: LINT, text: RELETTERED } as never))).toBe(
    "The lint finds nothing: the draft keeps every rule it checks.",
  );
});

/** A reply whose response answers, ending its turn with a final response, as the engine writes its stop reason. */
const answering = (text: string, calls: readonly unknown[] = []): TranscriptRecord => {
  const record = assistant(text, calls);

  return { ...record, message: { ...(record.message as Readonly<Record<string, unknown>>), stop_reason: "end_turn" } };
};

test("the turn's end names a Decide list its response made no kanban_options call for", async ($, on) => {
  const state = engine(on);
  state.records.push(human("b2c3d4e5", "go on"), answering(REPLY));
  const done = await $.turn.complete(answered("t2", REPLY));

  expect(done.text).toContain("11: [list-without-call]");
});

// The attachment the engine records for a Stop hook's run, between two
// answers; and the second answer, which prints only the count line.
const STOP_HOOK_RAN: TranscriptRecord = {
  isSidechain: false,
  type: "attachment",
  attachment: { type: "hook_success", hookName: "Stop", hookEvent: "Stop", content: "" },
};
const COUNT_ONLY = "📌 Outstanding: 🧠 1";

test("the turn's end holds each answer against the calls of the response that answered with it, a Stop hook's run parting two", async ($, on) => {
  const state = engine(on);
  state.records.push(answering(REPLY), STOP_HOOK_RAN, answering(COUNT_ONLY));
  const first = await $.turn.complete(answered("t1", REPLY));

  expect(first.text).not.toContain("[list-without-call]");
  expect(first.text).not.toContain("[item-not-in-list]");
  const second = await $.turn.complete(answered("t1", COUNT_ONLY));
  expect(second.text).not.toContain("[call-without-list]");
});

test("the turn's end takes no earlier turn's answer in the same words for its own", async ($, on) => {
  const state = engine(on);
  // The earlier turn's answer, in place of its seeded call, made no call,
  // so taken for the last turn's it would give list-without-call.
  state.records.splice(1, 1, answering(REPLY), human("b2c3d4e5", "go on"));
  const done = await $.turn.complete(answered("t2", REPLY));

  expect(done.text).not.toContain("[list-without-call]");
});

test("the turn's end leaves the list unchecked against the calls where no response answered with its text", async ($, on) => {
  const state = engine(on);
  state.records.push(human("b2c3d4e5", "go on"), assistant(REPLY));
  const done = await $.turn.complete(answered("t2", REPLY));

  expect(done.text).not.toContain("[list-without-call]");
});

/** The engine with a second turn, `b2c3d4e5`, its prompt `prompt`, running after the seeded one, which raised `ITEM`. */
const secondTurn = (on: On, prompt = "go on") => {
  const state = engine(on);
  state.records.push(human("b2c3d4e5", prompt));

  return state;
};

// A draft whose Decide list writes the running turn's own item 1 and then,
// as item 2, the seeded turn's item 1, which the response's call raises
// again beside it.
const MIXED = [
  `🧠 **Decide:**${BR}`,
  "▔▔▔▔▔▔▔▔▔▔",
  `1. **Ship tonight?**${BR}`,
  "   🔘 Y. **Ship**",
  "   🔘 N. **Hold**",
  "   ⠀",
  `2. **Which cache to keep**${BR}`,
  "   🔘 A. **Disk**",
  "   🔘 B. **Memory**",
  "",
].join("\n");

test("kanban_lint holds the turn's own items by number and an earlier turn's item raised again by its wording", async ($, on) => {
  const state = secondTurn(on);
  const ship = {
    turn: "b2c3d4e5",
    number: 1,
    summary: "Ship tonight?",
    kind: "radio",
    options: [
      { letter: "Y", name: "Ship" },
      { letter: "N", name: "Hold" },
    ],
  };
  state.records.push(assistant("", [{ items: [ship, ITEM] }]));

  expect(resultOf(await $.tool.call({ tool: LINT, text: MIXED } as never))).toBe(
    "The lint finds nothing: the draft keeps every rule it checks.",
  );
  expect(resultOf(await $.tool.call({ tool: LINT, text: MIXED.replace("Which cache to keep", "Which queue to keep") } as never))).toContain(
    "7: [item-not-in-call]",
  );
});

test("the turn's end lints its answer, shows the findings beneath it and hands them to the agent with the next prompt, once", async ($, on) => {
  const state = engine(on);
  on("prompt.context", (_, e) => ({ blocks: e.blocks }));
  // The instructions reach the conversation's context, so the prompts'
  // contexts carry the lint's findings alone.
  await $.prompt.context({ blocks: [] });
  const done = await $.turn.complete(answered("t1", SHORT_UNDERLINE));

  expect(done.text).toContain("The reply lint finds 1 finding in the last final response");
  expect(done.text).toContain("4: [underline-width]");

  await $.prompt.submit(GO);
  await $.prompt.submit(GO);
  expect(state.contexts).toHaveLength(2);
  expect(state.contexts[0]).toEqual([done.text]);
  expect(state.contexts[1]).toEqual([]);
});

test("the turn's end passes the answer down as written, its lists and Decide items whole, so the stored reply keeps them", async ($, on) => {
  const state = engine(on);
  on("prompt.context", (_, e) => ({ blocks: e.blocks }));
  await $.prompt.context({ blocks: [] });

  // A clean answer and one the lint finds something in: neither is rewritten,
  // the findings going beneath the answer, never into it.
  await $.turn.complete(answered("t1", REPLY));
  const found = await $.turn.complete(answered("t2", SHORT_UNDERLINE));
  expect(state.answers).toEqual([REPLY, SHORT_UNDERLINE]);
  expect(found.text).not.toContain("🧠 **Decide:**");
});

test("a clean answer, or one in no list's shape, shows nothing beneath it and clears what waits", async ($, on) => {
  const state = engine(on);
  on("prompt.context", (_, e) => ({ blocks: e.blocks }));
  await $.prompt.context({ blocks: [] });

  await $.turn.complete(answered("t1", SHORT_UNDERLINE));
  expect((await $.turn.complete(answered("t2", REPLY))).text).toBe(REPLY);
  const prose = "The build took 9 minutes:\n| Step |\n| ---- |\n";
  expect((await $.turn.complete(answered("t3", prose))).text).toBe(prose);

  await $.prompt.submit(GO);
  expect(state.contexts).toEqual([[]]);
});

test("an agent's answer is not linted", async ($, on) => {
  engine(on);
  const done = await $.turn.complete({
    ...answered("t1", SHORT_UNDERLINE),
    agentId: "agent-1",
  } as never);

  expect(done.text).toBe(SHORT_UNDERLINE);
});

/** The engine, its instructions already in the conversation's context, so the prompts' contexts carry the lint's findings alone. */
const instructedEngine = async (
  $: Engine,
  on: On,
  options: Options = {},
) => {
  const state = engine(on, options);
  on("prompt.context", (_, e) => ({ blocks: e.blocks }));
  await $.prompt.context({ blocks: [] });

  return state;
};

test("a subagent's answer leaves the findings waiting", async ($, on) => {
  const state = await instructedEngine($, on);
  const done = await $.turn.complete(answered("t1", SHORT_UNDERLINE));
  await $.turn.complete({ ...answered("t2", REPLY), agentId: "agent-1" } as never);

  await $.prompt.submit(GO);
  expect(state.contexts).toEqual([[done.text]]);
});

test("a prompt the engine refuses leaves the findings for the next one", async ($, on) => {
  const state = await instructedEngine($, on);
  const done = await $.turn.complete(answered("t1", SHORT_UNDERLINE));
  state.submitAnswer = { drop: "a hook refused it" };

  await $.prompt.submit(GO);
  await $.prompt.submit(GO);
  await $.prompt.submit(GO);
  expect(state.contexts).toEqual([[done.text], [done.text], []]);
});

test("the session starting again in the same conversation, as at a /reload-plugins, keeps the findings", async ($, on) => {
  const state = await instructedEngine($, on);
  const done = await $.turn.complete(answered("t1", SHORT_UNDERLINE));
  await $.session.start({ cwd: "/work", surface: "terminal", isInteractive: true });

  await $.prompt.submit(GO);
  expect(state.contexts).toEqual([[done.text]]);
});

test("a /clear landing while the turn's end runs keeps the old conversation's findings from the next prompt", async ($, on) => {
  const state = await instructedEngine($, on);
  state.sessions = ["session-1", "session-2"];
  const done = await $.turn.complete(answered("t1", SHORT_UNDERLINE));

  expect(done.text).toContain("The reply lint finds");
  await $.prompt.submit(GO);
  expect(state.contexts).toEqual([[]]);
});

test("a /clear ends the conversation, and the next prompt carries none of its findings", async ($, on) => {
  const state = await instructedEngine($, on);
  await $.turn.complete(answered("t1", SHORT_UNDERLINE));
  await $.session.end({ reason: "clear", sessionId: "session-1", resume: { id: "session-1" } });

  await $.prompt.submit(GO);
  expect(state.contexts).toEqual([[]]);
});

test("a prompt in another conversation, after a compaction, carries none of the findings", async ($, on) => {
  const state = await instructedEngine($, on);
  const done = await $.turn.complete(answered("t1", SHORT_UNDERLINE));
  state.records.push({ isSidechain: false, type: "system", subtype: "compact_boundary" });

  await $.prompt.submit(GO);
  expect(done.text).toContain("The reply lint finds");
  expect(state.contexts).toHaveLength(1);
  expect(state.contexts[0]?.includes(done.text ?? "")).toBe(false);
});

test("with lint.turn-end off, the turn's end lints nothing", async ($, on) => {
  const state = await instructedEngine($, on, { user: "lint:\n  turn-end: false\n" });
  const done = await $.turn.complete(answered("t1", SHORT_UNDERLINE));

  expect(done.text).toBe(SHORT_UNDERLINE);
  await $.prompt.submit(GO);
  expect(state.contexts).toEqual([[]]);
  expect(resultOf(await $.tool.call({ tool: LINT, text: SHORT_UNDERLINE } as never))).toContain(
    "4: [underline-width]",
  );
});

/** A tool's input for each of the plugin's tools, by name: what a call of it in these tests hands over. */
const INPUTS: Readonly<Record<string, Readonly<Record<string, unknown>>>> = {
  kanban_options: { items: [ITEM] },
  kanban_outstanding: {},
  kanban_lint: { text: SHORT_UNDERLINE },
  kanban_item: { events: [{ verb: "raise", args: { kind: "task", owner: "agent:main", summary: "Rotate the signing key" } }] },
};

/** Every line of text a value holds, at any depth, longer than a word: what a row holding none of a call's input must not show. */
const textsIn = (value: unknown): readonly string[] =>
  typeof value === "string"
    ? value
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => line.length > 8)
    : typeof value === "object" && value !== null
      ? Object.values(value).flatMap(textsIn)
      : [];

/** A call's row as the transcript draws it, compact and resolved. */
const rowOf = (tool: string, input: unknown, output: unknown) => ({
  tool_use_id: "toolu_9",
  tool,
  input,
  isRunning: false,
  isErrored: false,
  isInterrupted: false,
  output,
});

/** The engine beneath the plugin drawing its own row, and its own result line, as one Text each. */
const engineRows = (on: On) =>
  on("ui.render", ($, e) => {
    const { Text } = $.ui.resolve(e);

    return <Text>engine row</Text>;
  });

/** The settings read, as a `kanban_outstanding` call reads them before it answers. */
const settingsRead = async ($: Engine) => {
  await $.tool.call({ tool: OUTSTANDING } as never);
};

test("each tool the session registers draws its compact row as one line, its name and its result's summary, holding none of its input", async ($, on) => {
  // gh answers that the Review item's pull request is open, so the merges are known.
  const state = engine(on, {
    gh: () => JSON.stringify({ data: { pr0: { pullRequest: { state: "OPEN" } } } }),
  });
  engineRows(on);
  await $.session.start({ cwd: "/work", surface: "terminal", isInteractive: true });
  await settingsRead($);
  const rows = [];

  for (const { name } of state.tools) {
    const tool = `mcp__${PLUGIN}__${name}`;
    const input = INPUTS[name] ?? {};
    // The row's output is what the call resolved with, as the engine stores it.
    const { result: output } = await $.tool.call({ tool, ...input } as never);
    const row = await $.ui.mount({
      plugin: PLUGIN,
      surface: "terminal",
      component: "ToolUse",
      requestId: "toolu_9",
      props: rowOf(tool, input, output),
    });
    const texts = await row.findAll({ type: "Text" });
    rows.push(texts.map((found) => found.text).join("\n"));

    expect(texts).toHaveLength(1);
    expect(texts[0]?.props["wrap"]).toBe("truncate-end");
    expect(await row.findAll({ type: "Button" })).toEqual([]);
    expect(textsIn(input).filter((line) => texts[0]?.text.includes(line))).toEqual([]);
    await row.unmount();
  }

  expect(rows).toEqual([
    "kanban_options · 1 Decide item",
    "kanban_outstanding · 3 open",
    "kanban_lint · 1 finding",
    "kanban_item · 1 item",
  ]);
});

/** A `kanban_lint` call's row, compact, resolved with what the call itself gives for SHORT_UNDERLINE. */
const lintRow = async ($: Engine) => {
  const { result } = await $.tool.call({ tool: LINT, ...INPUTS["kanban_lint"] } as never);

  return rowOf(LINT, INPUTS["kanban_lint"], result);
};

/** A row mounted on the terminal, as the transcript draws it, with the texts it draws. */
const mountedRow = async ($: Engine, props: ReturnType<typeof rowOf>) => {
  const row = await $.ui.mount({
    plugin: PLUGIN,
    surface: "terminal",
    component: "ToolUse",
    requestId: "toolu_9",
    props,
  });

  return {
    row,
    drawn: async () => (await row.findAll({ type: "Text" })).map((found) => found.text),
  };
};

test("a running call's row is the tool's name alone", async ($, on) => {
  engine(on);
  engineRows(on);
  await settingsRead($);
  const { row, drawn } = await mountedRow($, { ...rowOf(LINT, INPUTS["kanban_lint"], undefined), isRunning: true });

  expect(await drawn()).toEqual(["kanban_lint"]);
  await row.unmount();
});

test("a row drawn before the settings are read is the tool's name alone, its summary joining once they are", async ($, on) => {
  engine(on);
  engineRows(on);
  const { row, drawn } = await mountedRow($, rowOf(LINT, INPUTS["kanban_lint"], "The lint finds nothing: the draft keeps every rule it checks."));

  expect(await drawn()).toEqual(["kanban_lint"]);
  await settingsRead($);
  expect(await drawn()).toEqual(["kanban_lint · no findings"]);
  await row.unmount();
});

test("a row drawn while the settings can't be used is the tool's name alone, never its input", async ($, on) => {
  engine(on, { defaults: "counts: [" });
  engineRows(on);
  await settingsRead($);
  const { row, drawn } = await mountedRow($, await lintRow($));

  expect(await drawn()).toEqual(["kanban_lint"]);
  await row.unmount();
});

test("a tool's row draws the engine's full row after an error, for an interrupted call and in ctrl+o", async ($, on) => {
  engine(on);
  engineRows(on);
  await settingsRead($);
  const props = await lintRow($);
  const row = await $.ui.mount({
    plugin: PLUGIN,
    surface: "terminal",
    component: "ToolUse",
    requestId: "toolu_9",
    props,
  });
  const drawn = async () => (await row.findAll({ type: "Text" })).map((found) => found.text);

  expect(await drawn()).toEqual(["kanban_lint · 1 finding"]);
  await row.redraw({ ...props, isErrored: true });
  expect(await drawn()).toEqual(["engine row"]);
  await row.redraw({ ...props, isInterrupted: true });
  expect(await drawn()).toEqual(["engine row"]);
  await row.redraw({ ...props, isExpanded: true });
  expect(await drawn()).toEqual(["engine row"]);
  await row.unmount();
});

test("a tool registered with no row of its own draws the one line, its result's first line its summary", async ($, on) => {
  // The fixture's tool, under the plugin's name, called through the engine
  // and answered beneath the plugin, which has no hook of its own for it.
  // The test kit's `$` raises no `tool.register`, so the fixture can't
  // register it as the plugin under test does its own.
  const tool = `mcp__${PLUGIN}__fixture_tool`;
  engine(on);
  engineRows(on);
  on("tool.call", { tool } as never, () => ({ result: "Did\tit.\u001b[0m\r\nThe rest." }));
  await settingsRead($);
  const input = { text: "an input of its own" };
  const { result } = await $.tool.call({ tool, ...input } as never);
  const { row, drawn } = await mountedRow($, rowOf(tool, input, result));

  expect(await drawn()).toEqual(["fixture_tool · Did it. [0m"]);
  await row.unmount();
});

test("another plugin's tool, or a built-in one, draws the engine's row", async ($, on) => {
  engine(on);
  engineRows(on);
  await settingsRead($);

  for (const tool of ["Bash", "mcp__another-plugin__kanban_lint"]) {
    const row = await $.ui.mount({
      plugin: PLUGIN,
      surface: "terminal",
      component: "ToolUse",
      requestId: "toolu_9",
      props: rowOf(tool, {}, "ok"),
    });

    expect((await row.findAll({ type: "Text" })).map((found) => found.text)).toEqual(["engine row"]);
    await row.unmount();
  }
});

test("a tool's result line, drawn apart from its row, draws nothing but in ctrl+o or after an error", async ($, on) => {
  engine(on);
  engineRows(on);
  await settingsRead($);
  const props = { tool_use_id: "toolu_9", tool: LINT, output: "The lint finds nothing.", isErrored: false };
  const result = await $.ui.mount({
    plugin: PLUGIN,
    surface: "terminal",
    component: "ToolResult",
    requestId: "toolu_9",
    props,
  });
  const drawn = async () => (await result.findAll({ type: "Text" })).map((found) => found.text);

  expect(await drawn()).toEqual([]);
  await result.redraw({ ...props, isExpanded: true });
  expect(await drawn()).toEqual(["engine row"]);
  await result.redraw({ ...props, isErrored: true });
  expect(await drawn()).toEqual(["engine row"]);
  await result.unmount();
});

const ITEM_TOOL = `mcp__${PLUGIN}__kanban_item`;

/** The item tool's raise of the agent's task. */
const RAISE = { verb: "raise", args: { kind: "task", owner: "agent:main", summary: "Rotate the key" } } as const;

/** The item tool's call, its id `id`, as the transcript holds it once the call is made, and its result once it's answered. */
const itemCallRecords = (id: string, events: readonly unknown[], result: string): readonly TranscriptRecord[] => [
  {
    isSidechain: false,
    type: "assistant",
    message: { role: "assistant", stop_reason: "tool_use", content: [{ type: "tool_use", id, name: ITEM_TOOL, input: { events } }] },
  },
  {
    isSidechain: false,
    type: "user",
    promptId: "9efb08a1-0000-4000-8000-000000000000",
    message: { role: "user", content: [{ tool_use_id: id, type: "tool_result", content: result }] },
  },
];

test("the item tool raises an item and gives it with its id, and moves it by that id", async ($, on) => {
  engine(on);
  const raised = resultOf(await $.tool.call({ tool: ITEM_TOOL, tool_use_id: "toolu_i1", events: [RAISE] } as never));
  const started = resultOf(await $.tool.call({ tool: ITEM_TOOL, tool_use_id: "toolu_i2", events: [{ verb: "start", item: 1 }] } as never));

  expect(raised).toBe("1 item\n○ ☐ #1 Rotate the key · agent");
  expect(started).toBe("1 item\n◐ ☐ #1 Rotate the key · agent");
});

test("the item tool refuses an event the item model doesn't allow, says why, and keeps the events around it, the call no error", async ($, on) => {
  engine(on);
  const answer = await $.tool.call({ tool: ITEM_TOOL, tool_use_id: "toolu_i1", events: [{ verb: "start", item: 5 }, RAISE] } as never);

  expect((answer as { deny?: unknown }).deny).toBeUndefined();
  expect(resultOf(answer).split("\n")).toEqual(["1 item, 1 refused", "○ ☐ #1 Rotate the key · agent", "refused 1: start #5 (no such item)"]);
});

test("the item tool edits an item's words, and gives its line with the same id", async ($, on) => {
  engine(on);
  await $.tool.call({ tool: ITEM_TOOL, tool_use_id: "toolu_i1", events: [RAISE] } as never);
  const edited = resultOf(
    await $.tool.call({
      tool: ITEM_TOOL,
      tool_use_id: "toolu_i2",
      events: [{ verb: "edit", item: 1, args: { summary: "Rotate the signing key" } }],
    } as never),
  );

  expect(edited).toBe("1 item\n○ ☐ #1 Rotate the signing key · agent");
});

test("the item tool refuses an edit that gives a letter the question has had to other words, and says which", async ($, on) => {
  engine(on);
  const loader = {
    verb: "raise",
    args: {
      preset: "decision",
      summary: "Which loader to keep",
      response: { picks: "one", options: [{ letter: "A", name: "Fast" }, { letter: "B", name: "Safe" }] },
    },
  };
  await $.tool.call({ tool: ITEM_TOOL, tool_use_id: "toolu_i1", events: [loader] } as never);
  const answer = await $.tool.call({
    tool: ITEM_TOOL,
    tool_use_id: "toolu_i2",
    events: [{ verb: "edit", item: 1, args: { options: [{ letter: "A", name: "Fast" }, { letter: "B", name: "Safe, with a fallback" }] } }],
  } as never);

  expect((answer as { deny?: unknown }).deny).toBeUndefined();
  expect(resultOf(answer).split("\n")).toEqual([
    "1 refused",
    "refused 1: edit #1 (not in the right shape: B names another option on #1, so other words take a letter #1 never had)",
  ]);
});

test("the item tool's calls answered at once each see the others', so no two raise one id", async ($, on) => {
  engine(on);
  const answers = await Promise.all(
    ["toolu_i1", "toolu_i2", "toolu_i3"].map((id) => $.tool.call({ tool: ITEM_TOOL, tool_use_id: id, events: [RAISE] } as never)),
  );

  expect(answers.map(resultOf).toSorted()).toEqual([
    "1 item\n○ ☐ #1 Rotate the key · agent",
    "1 item\n○ ☐ #2 Rotate the key · agent",
    "1 item\n○ ☐ #3 Rotate the key · agent",
  ]);
});

test("the item tool says why, where the settings can't be used, and declares nothing", async ($, on) => {
  engine(on, { defaults: "counts: [" });
  const answer = await $.tool.call({ tool: ITEM_TOOL, tool_use_id: "toolu_i1", events: [RAISE] } as never);

  expect(answer.result).toBeUndefined();
  expect(String((answer as { deny?: unknown }).deny)).toContain("config.yaml");
});

test("the item tool says why, where the transcript can't be read, and declares nothing", async ($, on) => {
  const state = engine(on);
  state.isTranscriptGone = true;
  const answer = await $.tool.call({ tool: ITEM_TOOL, tool_use_id: "toolu_i1", events: [RAISE] } as never);

  expect(answer.result).toBeUndefined();
  expect(String((answer as { deny?: unknown }).deny)).toMatch(/^The item tool failed before it answered \(.+\), so nothing was declared/);
});

test("the item tool steps a call whose result is an error no more, so the next call's ids are the log's", async ($, on) => {
  const state = engine(on);
  await $.tool.call({ tool: ITEM_TOOL, tool_use_id: "toolu_i1", events: [RAISE] } as never);
  const [call] = itemCallRecords("toolu_i1", [RAISE], "");
  state.records.push(call as TranscriptRecord, {
    isSidechain: false,
    type: "user",
    promptId: "9efb08a1-0000-4000-8000-000000000000",
    message: { role: "user", content: [{ tool_use_id: "toolu_i1", type: "tool_result", content: "interrupted", is_error: true }] },
  });

  expect(resultOf(await $.tool.call({ tool: ITEM_TOOL, tool_use_id: "toolu_i2", events: [RAISE] } as never))).toBe(
    "1 item\n○ ☐ #1 Rotate the key · agent",
  );
});

test("the item tool refuses a raise owned outside the session with no link a report watches", async ($, on) => {
  engine(on);
  const text = resultOf(
    await $.tool.call({
      tool: ITEM_TOOL,
      tool_use_id: "toolu_i1",
      events: [{ verb: "raise", args: { kind: "task", owner: "external:ci", summary: "The nightly build" } }],
    } as never),
  );

  expect(text).toBe("1 refused\nrefused 1: raise (owned outside the session, with no link a report watches)");
});

test("the item tool with no events gives the board, each call's items once, before and after the transcript holds its result", async ($, on) => {
  const state = engine(on);
  const raised = resultOf(await $.tool.call({ tool: ITEM_TOOL, tool_use_id: "toolu_i1", events: [RAISE] } as never));
  const board = ["1 open", "agent", "  ○ ☐ #1 Rotate the key · agent"].join("\n");

  expect(resultOf(await $.tool.call({ tool: ITEM_TOOL, tool_use_id: "toolu_i2" } as never))).toBe(board);
  state.records.push(...itemCallRecords("toolu_i1", [RAISE], raised));
  expect(resultOf(await $.tool.call({ tool: ITEM_TOOL, tool_use_id: "toolu_i3", events: [] } as never))).toBe(board);
});

test("a subagent's call of the item tool is denied, saying it declared nothing", async ($, on) => {
  engine(on);
  const answer = await $.tool.call({ tool: ITEM_TOOL, tool_use_id: "toolu_i1", agentId: "agent-1", events: [RAISE] } as never);

  expect(answer.result).toBeUndefined();
  expect(String((answer as { deny?: unknown }).deny)).toContain("a subagent's call declares nothing");
  expect(resultOf(await $.tool.call({ tool: ITEM_TOOL, tool_use_id: "toolu_i2" } as never))).toBe("No item is open.");
});

/** The board a prompt's context holds after a compaction, with the agent's task #1 open. */
const BOARD_AFTER_COMPACTION = [
  "The session's items not closed, as `mcp__coding-agent-kanban-turns__kanban_item` with no events gives them: a compaction left them out of this conversation.",
  "1 open",
  "agent",
  "  ○ ☐ #1 Rotate the key · agent",
].join("\n");

/** A compaction's boundary, as the transcript holds it. */
const COMPACTION: TranscriptRecord = { isSidechain: false, type: "system", subtype: "compact_boundary" };

test("after a compaction, the next prompt's context holds the board, once in that conversation", async ($, on) => {
  const state = await instructedEngine($, on);
  const raised = resultOf(await $.tool.call({ tool: ITEM_TOOL, tool_use_id: "toolu_i1", events: [RAISE] } as never));
  state.records.push(...itemCallRecords("toolu_i1", [RAISE], raised));

  await $.prompt.submit(GO);
  state.records.push(COMPACTION);
  await $.prompt.submit(GO);
  await $.prompt.submit(GO);

  expect(state.contexts[0]?.includes(BOARD_AFTER_COMPACTION)).toBe(false);
  expect(state.contexts[1]?.filter((text) => text === BOARD_AFTER_COMPACTION)).toHaveLength(1);
  expect(state.contexts[2]?.includes(BOARD_AFTER_COMPACTION)).toBe(false);
});

test("after a compaction, a prompt the engine refuses leaves the board for the next one, and a /clear's conversation owes none", async ($, on) => {
  const state = await instructedEngine($, on);
  const raised = resultOf(await $.tool.call({ tool: ITEM_TOOL, tool_use_id: "toolu_i1", events: [RAISE] } as never));
  state.records.push(...itemCallRecords("toolu_i1", [RAISE], raised), COMPACTION);
  state.submitAnswer = { drop: "a hook refused it" };

  await $.prompt.submit(GO);
  state.submitAnswer = undefined;
  await $.prompt.submit(GO);
  state.records.push(COMPACTION, human("5c2d77e0", "<command-name>/clear</command-name>"));
  await $.prompt.submit(GO);

  expect(state.contexts[0]?.includes(BOARD_AFTER_COMPACTION)).toBe(true);
  expect(state.contexts[1]?.includes(BOARD_AFTER_COMPACTION)).toBe(true);
  expect(state.contexts[2]?.includes(BOARD_AFTER_COMPACTION)).toBe(false);
});

test("after a compaction with no item open, the next prompt's context holds no board, and one after a later compaction with one open does", async ($, on) => {
  const state = await instructedEngine($, on);
  state.records.push(COMPACTION);

  await $.prompt.submit(GO);
  const raised = resultOf(await $.tool.call({ tool: ITEM_TOOL, tool_use_id: "toolu_i1", events: [RAISE] } as never));
  state.records.push(...itemCallRecords("toolu_i1", [RAISE], raised), COMPACTION);
  await $.prompt.submit(GO);

  expect(state.contexts[0]?.some((text) => text.includes("a compaction left them out"))).toBe(false);
  expect(state.contexts[1]?.filter((text) => text === BOARD_AFTER_COMPACTION)).toHaveLength(1);
});

test("after a compaction, a prompt submitted while a turn runs leaves the board for the next one submitted between turns", async ($, on) => {
  const state = await instructedEngine($, on);
  const raised = resultOf(await $.tool.call({ tool: ITEM_TOOL, tool_use_id: "toolu_i1", events: [RAISE] } as never));
  state.records.push(...itemCallRecords("toolu_i1", [RAISE], raised), COMPACTION);

  await $.prompt.submit({ ...GO, turnId: "t2" });
  await $.prompt.submit(GO);

  expect(state.contexts[0]?.includes(BOARD_AFTER_COMPACTION)).toBe(false);
  expect(state.contexts[1]?.filter((text) => text === BOARD_AFTER_COMPACTION)).toHaveLength(1);
});

test("after a compaction, a prompt submitted between turns gets a board that steps no call kept, though the pane's Submit still says a turn runs", async ($, on) => {
  const state = await instructedEngine($, on);
  await $.turn.start({ text: "go", turnId: "t1" });
  await $.tool.call({ tool: ITEM_TOOL, tool_use_id: "toolu_i1", events: [RAISE] } as never);
  state.records.push(COMPACTION);

  await $.prompt.submit(GO);

  expect(state.contexts[0]?.some((text) => text.includes("a compaction left them out"))).toBe(false);
});

test("after a compaction, where the settings can't be used, the prompt still takes the instructions, and the board waits for a prompt once they can", async ($, on) => {
  const state = engine(on, { defaults: "counts: [" });
  state.records.push(...itemCallRecords("toolu_i1", [RAISE], "1 item\n○ ☐ #1 Rotate the key · agent"), COMPACTION);

  await $.prompt.submit(GO);
  state.defaults = DEFAULTS;
  await settingsRead($);
  await $.prompt.submit(GO);

  expect(state.contexts[0]).toHaveLength(1);
  expect(state.contexts[0]?.[0]?.startsWith("This block is the")).toBe(true);
  expect(state.contexts[1]).toEqual([BOARD_AFTER_COMPACTION]);
});

test("the instructions name the tools, as the agent calls them", async ($, on) => {
  engine(on);
  on("prompt.context", (_, e) => ({ blocks: e.blocks }));
  const { blocks } = await $.prompt.context({ blocks: [] });
  const text = blocks.at(-1)?.text ?? "";

  expect(text).toContain(`\`${OUTSTANDING}\``);
  expect(text).toContain(`\`${LINT}\``);
});
