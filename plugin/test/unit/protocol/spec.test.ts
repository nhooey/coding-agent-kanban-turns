import { describe, test } from "node:test";
import { expect } from "expect";
import { readFileSync, readdirSync } from "node:fs";

import { SPEC } from "../../../src/protocol/spec.ts";
import { FRAGMENTS } from "../../../src/protocol/fragments.ts";
import {
  FRAGMENTS_DIR,
  FRAGMENTS_MODULE_FILE,
  JSON_FILE,
  MODULE_FILE,
  SCHEMA_FILE,
  SPEC_FILE,
  commandsProblems,
  compiled,
  itemProblems,
  itemToolProblems,
  listsProblems,
  optionsProblems,
  referenceProblems,
  specProblems,
  staleOf,
  subjectProblems,
} from "../../../tools/spec/load.ts";
import type { SpecShape } from "../../../tools/spec/load.ts";
import type { DecideKind } from "../../../types/index.d.ts";
import { COMMAND_MARKERS, unselected } from "../../fixtures/command-markers.ts";
import { RENAMED_ITEM } from "../../fixtures/item-spec.ts";

const read = (path: string): string =>
  readFileSync(new URL(`../../../${path}`, import.meta.url), "utf8");

const specText = read(SPEC_FILE);
const schemaText = read(SCHEMA_FILE);

/** The committed fragments' text, by name, as the build step reads them. */
const fragments: Readonly<Record<string, string>> = Object.fromEntries(
  readdirSync(new URL(`../../../${FRAGMENTS_DIR}`, import.meta.url))
    .filter((file) => file.endsWith(".md"))
    .toSorted()
    .map((file) => [file.slice(0, -".md".length), read(`${FRAGMENTS_DIR}/${file}`)]),
);

/** The spec's text with `from` replaced by `to`, which must be in it. */
const edited = (from: string, to: string): string => {
  expect(specText).toContain(from);

  return specText.replace(from, to);
};

/** The problems the build step refuses `text` with; none when it compiles. */
const problemsOf = (text: string): readonly string[] => {
  const result = compiled(text, schemaText, fragments);

  return "problems" in result ? result.problems : [];
};

/** Whether two types are the same type. */
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;

// The kinds the spec names are the kinds an item's type allows.
const kindsMatch: Same<keyof typeof SPEC.options.kinds, DecideKind> = true;

const spec: SpecShape = SPEC;

describe("the spec", () => {
  test("is consistent", () => {
    expect(specProblems(SPEC)).toEqual([]);
  });

  test("holds 9 lists, each with its own glyph and header", () => {
    const lists = Object.values(SPEC.lists);
    const names = lists.map((list) => list.header);

    expect(lists).toHaveLength(9);
    expect(new Set(lists.map((list) => list.glyph)).size).toBe(9);
    expect(new Set(names).size).toBe(names.length);
  });

  test("lists in the order a final response prints them", () => {
    expect(Object.values(SPEC.lists).map((list) => list.header)).toEqual([
      "Done",
      "Pending",
      "Logged",
      "Waiting",
      "Answers",
      "Authorizations",
      "Review",
      "Todo",
      "Decide",
    ]);
  });

  test("names the kinds an item's type allows", () => {
    expect(kindsMatch).toBe(true);
  });

  test("holds the markers a reply puts before a command for the user to run, by where it runs", () => {
    expect(SPEC["command-markers"]).toEqual({
      glyphs: { terminal: "💻", agent: "✴️" },
      prompt: "❯",
    });
  });

  test("is where the fragments take the command markers from, by placeholder, writing none of them, with or without a selector", () => {
    expect(
      Object.entries(fragments).flatMap(([name, text]) =>
        COMMAND_MARKERS.filter((marker) => unselected(text).includes(unselected(marker))).map(
          (marker) => `${name}: ${marker}`,
        ),
      ),
    ).toEqual([]);
  });
});

describe("specProblems", () => {
  test("is each section's problems, in the spec's order", () => {
    const broken: SpecShape = {
      ...spec,
      lists: { ...spec.lists, decide: { ...SPEC.lists.decide, glyph: "✅" } },
      item: { ...spec.item, person: "human" },
      reference: { ...spec.reference, letters: { ...spec.reference.letters, first: "Z", last: "A" } },
    };

    expect(specProblems(broken)).toEqual([
      ...listsProblems(broken),
      ...itemProblems(broken),
      ...itemToolProblems(broken),
      ...optionsProblems(broken),
      ...commandsProblems(broken),
      ...referenceProblems(broken),
      ...subjectProblems(broken),
    ]);
    expect(specProblems(broken)).toEqual([
      "the glyph ✅ heads more than one list",
      "the person, human, isn't one of the actors",
      "the letters run backwards, Z to A",
    ]);
  });
});

describe("itemToolProblems", () => {
  test("takes an actor of a class the item model names, the person's and the observer's apart", () => {
    expect(itemToolProblems(spec)).toEqual([]);
    expect(SPEC["item-tool"]).toEqual({ name: "kanban_item", actor: "agent:main" });
  });

  test("refuses an actor of no class the item model names, or of the person's or the observer's", () => {
    const withActor = (actor: string): SpecShape => ({ ...spec, "item-tool": { ...spec["item-tool"], actor } });

    expect([
      ...itemToolProblems(withActor("robot:main")),
      ...itemToolProblems(withActor("user:me")),
      ...itemToolProblems(withActor("external:github")),
    ]).toEqual([
      "the item tool's actor, robot:main, is of no actor class the item model names",
      "the item tool's actor, user:me, is of the person's or the observer's class",
      "the item tool's actor, external:github, is of the person's or the observer's class",
    ]);
  });

  test("refuses a name another of the plugin's tools takes, and an actor that may fire no event", () => {
    const userOnly: SpecShape["item"] = {
      ...spec.item,
      events: Object.fromEntries(Object.entries(spec.item.events).map(([verb, rule]) => [verb, { ...rule, by: ["user"] }])),
    };

    expect([
      ...itemToolProblems({ ...spec, "item-tool": { ...spec["item-tool"], name: "kanban_options" } }),
      ...itemToolProblems({ ...spec, item: userOnly }),
    ]).toEqual([
      "the item tool's name, kanban_options, is another of the plugin's tools'",
      "the item tool's actor, agent:main, may fire no event of the item model's",
    ]);
  });

  test("is checked as the spec compiles, and the schema refuses an actor with no id or a name the engine can't take", () => {
    expect(problemsOf(edited("  actor: agent:main\n", "  actor: robot:main\n"))).toEqual([
      `${SPEC_FILE}: the item tool's actor, robot:main, is of no actor class the item model names`,
    ]);
    expect(problemsOf(edited("  name: kanban_item\n", "  name: kanban_lint\n"))).toEqual([
      `${SPEC_FILE}: the item tool's name, kanban_lint, is another of the plugin's tools'`,
    ]);
    const actorPattern = `${SPEC_FILE}: /item-tool/actor must match pattern "^[^:\\s]+:[^:\\s]+$"`;
    const namePattern = `${SPEC_FILE}: /item-tool/name must match pattern "^[A-Za-z0-9_-]{1,64}$"`;

    expect(problemsOf(edited("  actor: agent:main\n", "  actor: agent\n"))).toEqual([actorPattern]);
    expect(problemsOf(edited("  name: kanban_item\n", "  name: Kanban Item\n"))).toEqual([namePattern]);
    expect(problemsOf(edited("  name: kanban_item\n", `  name: ${"k".repeat(65)}\n`))).toEqual([namePattern]);
    expect(problemsOf(edited("  name: kanban_item\n", `  name: Kanban-Item_${"k".repeat(52)}\n`))).toEqual([]);
  });
});

describe("listsProblems", () => {
  const withList = (key: string, list: SpecShape["lists"][string]): SpecShape => ({
    ...spec,
    lists: { ...spec.lists, [key]: list },
  });
  const decide = SPEC.lists.decide;

  test("finds nothing in the spec's lists", () => {
    expect(listsProblems(spec)).toEqual([]);
  });

  test("finds a list too many", () => {
    expect(
      listsProblems(
        withList("extra", {
          ...decide,
          header: "Extra",
          glyph: "🧩",
          "settled-by": "none",
          feedback: "none",
        }),
      ),
    ).toEqual([
      "holds 10 lists, not 9",
    ]);
  });

  test("finds a glyph two lists share", () => {
    expect(listsProblems(withList("decide", { ...decide, glyph: "✅" }))).toEqual([
      "the glyph ✅ heads more than one list",
    ]);
  });

  test("finds a header two lists share", () => {
    expect(listsProblems(withList("decide", { ...decide, header: "Todo" }))).toEqual([
      'the name "Todo" names more than one list',
    ]);
  });

  test("finds a list that doesn't roll up yet something settles", () => {
    expect(listsProblems(withList("done", { ...SPEC.lists.done, "settled-by": "report" }))).toEqual([
      "done doesn't roll up, so none of its items stays open to settle, yet it's settled by report",
    ]);
    expect(listsProblems(withList("done", { ...SPEC.lists.done, "rolls-up": true }))).toEqual([]);
  });

  test("finds a list other than Decide settled by an answer, which reads only Decide's items", () => {
    expect(
      listsProblems(
        withList("todo", { ...SPEC.lists.todo, "settled-by": "answer", "settling-words": {}, feedback: "options" }),
      ),
    ).toEqual(["todo is settled by answer, which reads only the decide list's items"]);
    expect(listsProblems(withList("decide", { ...SPEC.lists.decide, "settled-by": "answer" }))).toEqual([]);
  });

  test("finds a list other than Todo, or one with no settling words, settled by a settling word", () => {
    expect(
      listsProblems(
        withList("review", {
          ...SPEC.lists.review,
          "settled-by": "settling-word",
          "settling-words": { reviewed: "settles it" },
          feedback: "settling-words",
        }),
      ),
    ).toEqual(["review is settled by settling-word, which reads only the todo list's items"]);
    expect(
      listsProblems(withList("todo", { ...SPEC.lists.todo, "settling-words": {}, feedback: "none" })),
    ).toEqual([
      "todo is settled by settling-word, yet it has no settling-words",
    ]);
    expect(SPEC.lists.todo["settled-by"]).toBe("settling-word");
  });

  test("finds a list whose feedback its other keys belie", () => {
    expect(listsProblems(withList("review", { ...SPEC.lists.review, feedback: "options" }))).toEqual([
      "review's feedback is options and it's settled by merged-pull-request: a list is answered by options exactly when it's settled by answer",
    ]);
    expect(listsProblems(withList("decide", { ...decide, feedback: "none" }))).toEqual([
      "decide's feedback is none and it's settled by answer: a list is answered by options exactly when it's settled by answer",
    ]);
    expect(listsProblems(withList("todo", { ...SPEC.lists.todo, feedback: "none" }))).toEqual([
      "todo's feedback is none and it has 2 settling-words: a list is answered by settling-words exactly when it has some",
    ]);
    expect(listsProblems(withList("review", { ...SPEC.lists.review, feedback: "settling-words" }))).toEqual([
      "review's feedback is settling-words and it has 0 settling-words: a list is answered by settling-words exactly when it has some",
    ]);
    expect(
      listsProblems(
        withList("review", {
          ...SPEC.lists.review,
          "settling-words": { reviewed: "settles it" },
          feedback: "settling-words",
        }),
      ),
    ).toEqual([]);
  });

  test("finds a word that settles two lists differently", () => {
    const settling = withList("todo", {
      ...SPEC.lists.todo,
      "settling-words": { skip: "settles it" },
    });

    expect(
      listsProblems({
        ...settling,
        lists: {
          ...settling.lists,
          review: {
            ...SPEC.lists.review,
            "settling-words": { skip: "asks to merge it" },
            feedback: "settling-words",
          },
        },
      }),
    ).toEqual(['the word "skip" settles review and todo differently']);
    expect(
      listsProblems({
        ...settling,
        lists: {
          ...settling.lists,
          review: {
            ...SPEC.lists.review,
            "settling-words": { skip: "settles it" },
            feedback: "settling-words",
          },
        },
      }),
    ).toEqual([]);
  });
});

describe("itemProblems", () => {
  test("finds nothing in the spec's item section", () => {
    expect(itemProblems(spec)).toEqual([]);
  });

  test("finds nothing in the fixture with other names, a kind and a state added", () => {
    expect(itemProblems({ ...spec, item: RENAMED_ITEM })).toEqual([]);
  });

  test("finds a person who isn't one of the actors", () => {
    expect(itemProblems({ ...spec, item: { ...spec.item, person: "human" } })).toEqual([
      "the person, human, isn't one of the actors",
    ]);
  });
});

describe("commandsProblems", () => {
  test("finds nothing in the spec's commands", () => {
    expect(commandsProblems(spec)).toEqual([]);
  });

  test("finds a command name that is a prefix of another command's", () => {
    expect(
      commandsProblems({
        ...spec,
        commands: {
          names: {
            ...spec.commands.names,
            open: { synonyms: ["pending", "re"] },
          },
        },
      }),
    ).toEqual([
      'the name "re" of open starts the name "reassess" of reassess, so it doesn\'t name open alone',
    ]);
  });
});

describe("referenceProblems", () => {
  test("finds nothing in the spec's reference", () => {
    expect(referenceProblems(spec)).toEqual([]);
  });

  test("finds a turn id's shortest prefix longer than the turn id", () => {
    const turnId = { ...spec.reference["turn-id"], shortest: 9 };

    expect(referenceProblems({ ...spec, reference: { ...spec.reference, "turn-id": turnId } })).toEqual([
      "the turn id's shortest prefix, 9, is longer than the turn id, 8",
    ]);
    expect(
      referenceProblems({
        ...spec,
        reference: { ...spec.reference, "turn-id": { ...turnId, length: 9 } },
      }),
    ).toEqual([]);
  });

  test("finds letters that run backwards", () => {
    expect(
      referenceProblems({ ...spec, reference: { ...spec.reference, letters: { ...spec.reference.letters, first: "Z", last: "A" } } }),
    ).toEqual(["the letters run backwards, Z to A"]);
  });

  test("finds an ordinal's digit given twice, and digits that don't open on zero", () => {
    expect(referenceProblems({ ...spec, reference: { ...spec.reference, ordinal: { digits: "01234567899" } } })).toEqual([
      "the ordinal's digit 9 is given more than once",
    ]);
    expect(referenceProblems({ ...spec, reference: { ...spec.reference, ordinal: { digits: "1234567890" } } })).toEqual([
      "the ordinal's digits open on 1, not 0",
    ]);
  });

  test("finds a mark two pieces of the grammar share, so neither reads apart from the other", () => {
    expect(
      referenceProblems({
        ...spec,
        reference: { ...spec.reference, context: { open: "{", close: ")" } },
      }),
    ).toEqual([`the mark "{" is the letters' opening brace and the context's opening`]);
    expect(referenceProblems({ ...spec, reference: { ...spec.reference, question: ":" } })).toEqual([
      `the mark ":" is the note and the question`,
    ]);
  });

  test("finds an item's id mark the grammar uses, as a mark or a separator, so a drawn id would read as part of a reference", () => {
    expect(referenceProblems({ ...spec, item: { ...spec.item, "id-mark": ":" } })).toEqual([
      `the item's id mark ":" is the note too`,
    ]);
    expect(referenceProblems({ ...spec, item: { ...spec.item, "id-mark": ";" } })).toEqual([
      `the item's id mark ";" is a separator too`,
    ]);
    expect(referenceProblems({ ...spec, item: { ...spec.item, "id-mark": "№" } })).toEqual([]);
  });

  test("finds a separator that is a mark of the grammar, but the letters' separator, which a list outside braces shares", () => {
    expect(referenceProblems({ ...spec, reference: { ...spec.reference, separators: [",", "("] } })).toEqual([
      `the separator "(" is the context's opening too`,
    ]);
    expect(referenceProblems({ ...spec, reference: { ...spec.reference, separators: [","] } })).toEqual([]);
  });

  test("finds an inline-code character that no fence opens on", () => {
    const fences = spec.reference.fences;

    expect(referenceProblems({ ...spec, reference: { ...spec.reference, fences: { ...fences, "inline-code": "'" } } })).toEqual([
      `the fences' inline code, "'", is the character of no fence they open on, "\`\`\`", "~~~"`,
    ]);
    expect(referenceProblems({ ...spec, reference: { ...spec.reference, fences: { ...fences, opens: ["~~~"] } } })).toEqual([
      `the fences' inline code, "\`", is the character of no fence they open on, "~~~"`,
    ]);
  });
});

describe("optionsProblems", () => {
  test("finds nothing in the spec's options", () => {
    expect(optionsProblems(spec)).toEqual([]);
  });

  test("finds a glyph two option kinds share", () => {
    const kinds = spec.options.kinds;
    const withKinds = (changed: SpecShape["options"]["kinds"]): SpecShape => ({
      ...spec,
      options: { kinds: { ...kinds, ...changed } },
    });

    expect(optionsProblems(withKinds({ checkbox: { ...kinds["checkbox"]!, glyph: "🔘" } }))).toEqual([
      "the glyph 🔘 marks more than one option kind",
    ]);
    expect(optionsProblems(withKinds({ dial: { glyph: "🔲" } }))).toEqual([
      "the glyph 🔲 marks more than one option kind",
    ]);
  });
});

describe("subjectProblems", () => {
  test("finds nothing in the spec's subject", () => {
    expect(subjectProblems(spec)).toEqual([]);
  });

  test("finds a backlog entry's digits that run backwards", () => {
    const withDigits = (fewest: number, most: number): SpecShape => ({
      ...spec,
      subject: { ...spec.subject, entry: { ...spec.subject.entry, digits: { fewest, most } } },
    });

    expect(subjectProblems(withDigits(5, 4))).toEqual([
      "a backlog entry's digits run backwards, 5 to 4",
    ]);
    expect(subjectProblems(withDigits(4, 4))).toEqual([]);
  });

  test("finds one label for a backlog entry's key and a branch's, which keeps the kinds of key apart no more", () => {
    const withBranchLabel = (label: string): SpecShape => ({
      ...spec,
      subject: { ...spec.subject, branch: { label } },
    });

    expect(subjectProblems(withBranchLabel("entry"))).toEqual([
      `a backlog entry's key and a branch's both open with "entry", so the kinds of key aren't kept apart`,
    ]);
    expect(subjectProblems(withBranchLabel("span"))).toEqual([]);
  });

  test("finds a stop word with a character outside the subject's alphabet, which stops nothing", () => {
    expect(
      subjectProblems({ ...spec, subject: { ...spec.subject, alphabet: "0123456789abcdefghijklmnopqrsuvwxyz" } }),
    ).toEqual([
      'the stop word "at" holds a character outside the subject\'s alphabet, so it stops nothing',
      'the stop word "its" holds a character outside the subject\'s alphabet, so it stops nothing',
      'the stop word "the" holds a character outside the subject\'s alphabet, so it stops nothing',
      'the stop word "to" holds a character outside the subject\'s alphabet, so it stops nothing',
      'the stop word "with" holds a character outside the subject\'s alphabet, so it stops nothing',
    ]);
  });
});

describe("the build step", () => {
  test("compiles the spec and the fragments to the committed modules and JSON copy", () => {
    const result = compiled(specText, schemaText, fragments);

    expect(result).toEqual({
      files: {
        module: read(MODULE_FILE),
        json: read(JSON_FILE),
        fragments: read(FRAGMENTS_MODULE_FILE),
      },
    });
  });

  test("writes each fragment into its module by its file's name, without its trailing blank lines", () => {
    expect(Object.keys(FRAGMENTS)).toEqual(Object.keys(fragments));
    Object.entries(fragments).forEach(([name, text]) =>
      expect(FRAGMENTS[name as keyof typeof FRAGMENTS]).toBe(text.trimEnd()),
    );
  });

  test("refuses a fragment with a placeholder the spec has no value for", () => {
    expect(
      compiled(specText, schemaText, { ...fragments, extra: "a {{header.nothing}}\n" }),
    ).toEqual({
      problems: [`${FRAGMENTS_DIR}/extra.md: no value in the spec for {{header.nothing}}`],
    });
  });

  test("refuses a fragment whose placeholder a spec change takes the value of", () => {
    expect(
      compiled(edited("    glyph: 🧠\n", "    glyph: 🧩\n"), schemaText, {
        extra: "{{lists.decide.glyph}} {{header.decide}} {{lists.decide.colour}}",
      }),
    ).toEqual({
      problems: [`${FRAGMENTS_DIR}/extra.md: no value in the spec for {{lists.decide.colour}}`],
    });
    expect(
      compiled(edited("  pending:\n", "  chores:\n"), schemaText, { extra: "{{header.pending}}" }),
    ).toEqual({
      problems: [`${FRAGMENTS_DIR}/extra.md: no value in the spec for {{header.pending}}`],
    });
  });

  test("refuses a fragment named other than an id", () => {
    expect(compiled(specText, schemaText, { "Extra Rules": "plain" })).toEqual({
      problems: [`${FRAGMENTS_DIR}/Extra Rules.md: isn't named in lower-case words and dashes`],
    });
  });

  test("writes the JSON copy with the spec's values and a header naming its source", () => {
    const result = compiled(specText, schemaText, fragments);
    const json: unknown = "files" in result ? JSON.parse(result.files.json) : {};

    expect(json).toEqual({
      $comment: expect.stringContaining(SPEC_FILE),
      ...SPEC,
    });
  });

  test("refuses an implicitly typed scalar where the schema wants a string", () => {
    expect(
      problemsOf(edited("synonyms: [pending, restate]", "synonyms: [pending, 1.10]")),
    ).toEqual([`${SPEC_FILE}: /commands/names/open/synonyms/1 must be string`]);
    expect(problemsOf(edited("header: Todo", "header: true"))).toEqual([
      `${SPEC_FILE}: /lists/todo/header must be string`,
    ]);
  });

  test("refuses a key written twice", () => {
    const problems = problemsOf(edited("    glyph: 🧠\n", "    glyph: 🧠\n    glyph: 🧩\n"));

    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(new RegExp(`^${SPEC_FILE}: .*[Mm]ap keys must be unique`));
  });

  test("refuses a spec the schema doesn't allow", () => {
    expect(problemsOf(edited("    glyph: 🧠\n", ""))).toEqual([
      `${SPEC_FILE}: /lists/decide must have required property 'glyph'`,
    ]);
    expect(problemsOf(edited("  minus: ₋\n", "  minus: ₋\n  plus: ₊\n"))).toEqual([
      `${SPEC_FILE}: /tag must NOT have additional properties: plus`,
    ]);
  });

  test("refuses a list with no feedback, or one the schema doesn't name", () => {
    expect(problemsOf(edited("    feedback: options\n", ""))).toEqual([
      `${SPEC_FILE}: /lists/decide must have required property 'feedback'`,
    ]);
    expect(problemsOf(edited("    feedback: options\n", "    feedback: letters\n"))).toEqual([
      `${SPEC_FILE}: /lists/decide/feedback must be equal to one of the allowed values`,
    ]);
  });

  test("refuses a branch name of one word, and a separator a sentence or a path holds", () => {
    expect(problemsOf(edited("    fewest-words: 2\n", "    fewest-words: 1\n"))).toEqual([
      `${SPEC_FILE}: /subject/branch/fewest-words must be >= 2`,
    ]);
    expect(problemsOf(edited('    separator: "-"\n', '    separator: "."\n'))).toEqual([
      `${SPEC_FILE}: /subject/branch/separator must match pattern "^[-_]$"`,
    ]);
    expect(problemsOf(edited('    separator: "-"\n', '    separator: "/"\n'))).toEqual([
      `${SPEC_FILE}: /subject/branch/separator must match pattern "^[-_]$"`,
    ]);
    expect(problemsOf(edited('    separator: "-"\n', '    separator: "_"\n'))).toEqual([]);
  });

  test("refuses a spec that isn't consistent", () => {
    expect(problemsOf(edited("    glyph: 🧠\n", "    glyph: ✅\n"))).toEqual([
      `${SPEC_FILE}: the glyph ✅ heads more than one list`,
    ]);
  });

  test("keeps its own header in the JSON copy, whatever `$comment` the spec holds", () => {
    const result = compiled(`$comment: mine\n${specText}`, schemaText, fragments);
    const json: unknown = "files" in result ? JSON.parse(result.files.json) : {};

    expect(json).toMatchObject({ $comment: expect.stringContaining(SPEC_FILE) });
  });

  test("refuses an empty schema, which checks nothing", () => {
    expect(compiled(specText, "", fragments)).toEqual({
      problems: [`${SCHEMA_FILE}: is empty, so it checks nothing`],
    });
  });

  test("reports, rather than throws, a schema too loose to shape the spec", () => {
    const result = compiled("lists: {}\n", "type: object\n", fragments);

    expect("problems" in result && result.problems).toEqual([
      expect.stringMatching(new RegExp(`^${SCHEMA_FILE}: lets through a spec the build step can't read: `)),
    ]);
  });

  test("reports, rather than throws, a spec the prose can't be filled from", () => {
    const result = compiled(`plugin: its own\n${specText}`, "type: object\n", fragments);

    expect("problems" in result && result.problems).toEqual([
      `${FRAGMENTS_DIR}/: can't be filled from ${SPEC_FILE}: more than one value for {{plugin}}`,
    ]);
  });

  test("refuses a schema it can't read", () => {
    const result = compiled(specText, "type: [", fragments);

    expect("problems" in result && result.problems[0]).toMatch(
      new RegExp(`^${SCHEMA_FILE}: `),
    );
  });
});

describe("staleOf", () => {
  test("names each file whose committed text isn't what the spec compiles to", () => {
    expect(
      staleOf(
        { "src/protocol/spec.ts": "new", "spec/kanban.json": "same" },
        { "src/protocol/spec.ts": "old", "spec/kanban.json": "same" },
      ),
    ).toEqual(["src/protocol/spec.ts"]);
  });

  test("names a file that isn't committed", () => {
    expect(staleOf({ "src/protocol/spec.ts": "new" }, {})).toEqual([
      "src/protocol/spec.ts",
    ]);
  });
});
