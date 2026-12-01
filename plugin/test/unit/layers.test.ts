import { describe, test } from "node:test";
import { expect } from "expect";
import { readFileSync, readdirSync } from "node:fs";
import { join, posix } from "node:path";

import { cruise } from "dependency-cruiser";
import type { ICruiseResult } from "dependency-cruiser";
import extractDepcruiseOptions from "dependency-cruiser/config-utl/extract-depcruise-options";

import { nodesIn, parsedModule } from "../fixtures/syntax.ts";
import type { SyntaxNode } from "../fixtures/syntax.ts";

// The plugin's folder, the dependency check's rules in it, and the fixture
// core and hooks the rules are tried on.
const PLUGIN = join(import.meta.dirname, "..", "..");
const RULES = join(PLUGIN, ".dependency-cruiser.json");
const FIXTURES = join(PLUGIN, "test", "fixtures", "layers");

// The core's layers and support folders, as the rules name them.
const LAYERS = ["artefacts", "config", "harness", "items", "json", "protocol", "text", "views"];

// The bundled libraries' folders in vendor/.
const VENDOR = ["vendor/htmlparser2", "vendor/immutable", "vendor/yaml"];

// What each of the core's folders may import of the others, as the node's
// layer table says; of the bundled libraries in vendor/, config/ alone
// imports the YAML parser, harness/ alone the HTML tokenizer, and items/
// and harness/ the persistent collections.
const SUPPORT = ["config", "text", "json"];
const ALLOWED: Readonly<Record<string, readonly string[]>> = {
  protocol: ["protocol", ...SUPPORT],
  harness: ["harness", "protocol", ...SUPPORT, "vendor/htmlparser2", "vendor/immutable"],
  artefacts: ["artefacts", "protocol", ...SUPPORT],
  items: ["items", "harness", "artefacts", "protocol", ...SUPPORT, "vendor/immutable"],
  views: LAYERS,
  config: [...SUPPORT, "vendor/yaml"],
  text: SUPPORT,
  json: SUPPORT,
};

// The edges, which nothing in the core imports.
const EDGES = ["hooks", "cli", "tools"];

/** The folders directly under `folder`, sorted. */
const foldersIn = (folder: string): readonly string[] =>
  readdirSync(folder, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();

/** A violation as a line: its rule's name, the importing module and the imported one. */
type Violation = readonly string[];

const sorted = (violations: readonly Violation[]): readonly Violation[] =>
  [...violations].sort((a, b) => a.join(" ").localeCompare(b.join(" ")));

/** Each violation the rules find in the fixture core and the fixture hooks. */
const fixtureViolations = async (): Promise<readonly Violation[]> => {
  const options = await extractDepcruiseOptions(RULES);
  const { output } = await cruise(["src", "hooks"], { ...options, baseDir: FIXTURES });

  return sorted(
    (output as ICruiseResult).summary.violations.map((violation) => [
      violation.rule.name,
      violation.from,
      violation.to,
    ]),
  );
};

/** Where the fixture core's module that imports nothing lies in `folder`. */
const leafOf = (folder: string): string =>
  VENDOR.includes(folder)
    ? `${folder}/leaf.js`
    : EDGES.includes(folder)
      ? `${folder}/leaf.ts`
      : `src/${folder}/leaf.ts`;

/** The violations each folder's `wrong.ts` holds: an import of every folder the table forbids it, and of each edge, refused by name. */
const wrongWays = (): readonly Violation[] =>
  LAYERS.flatMap((from) => {
    const module = `src/${from}/wrong.ts`;
    const forbidden = [...LAYERS, ...VENDOR].filter(
      (to) => !(ALLOWED[from] ?? []).includes(to),
    );

    return [
      ...forbidden.map((to) => ["not-in-allowed", module, leafOf(to)]),
      ...EDGES.flatMap((to) => [
        ["not-in-allowed", module, leafOf(to)],
        ["no-edge-in-core", module, leafOf(to)],
      ]),
    ];
  });

/** What a node is of the imports the dependency check doesn't see: an import type, `import("x").T`, or a dynamic import; undefined for any other node. */
const inlineImportOf = (node: SyntaxNode): string | undefined =>
  node.type === "TsImportType"
    ? "import type"
    : node.type === "CallExpression" &&
        typeof node.callee === "object" &&
        node.callee !== null &&
        "type" in node.callee &&
        node.callee.type === "Import"
      ? "dynamic import"
      : undefined;

/** The inline imports a module's text holds, as swc parses it, in its order. */
const inlineImportsIn = (text: string): readonly string[] =>
  nodesIn(parsedModule(text)).flatMap(
    (node) => inlineImportOf(node) ?? [],
  );

/** Each TypeScript module under `folder`, by its path from there. */
const modulesIn = (folder: string): readonly string[] =>
  readdirSync(folder, { recursive: true, encoding: "utf8" })
    .filter((path) => path.endsWith(".ts"))
    .sort();

describe("the dependency check's rules", () => {
  test("refuse every import the layer table forbids, an effect in the core and a cycle, in the core or among the hooks, and nothing else", async () => {
    expect(await fixtureViolations()).toEqual(
      sorted([
        ...wrongWays(),
        ["no-cycle", "hooks/first.ts", "hooks/second.ts"],
        ["no-cycle", "hooks/fourth.tsx", "hooks/third.tsx"],
        ["no-cycle", "src/json/first.ts", "src/json/second.ts"],
        ["no-engine-in-core", "src/text/engine.ts", "claude-code"],
        ["no-node-built-in-in-core", "src/text/clock.ts", "timers"],
        ["not-in-allowed", "src/text/clock.ts", "timers"],
        ["not-in-allowed", "src/text/engine.ts", "claude-code"],
      ]),
    );
  });

  test("refuse an import the wrong way from each layer to the one above it", async () => {
    const found = await fixtureViolations();

    for (const [from, to] of [
      ["items", "views"],
      ["harness", "items"],
      ["artefacts", "harness"],
      ["harness", "artefacts"],
      ["protocol", "harness"],
      ["text", "protocol"],
    ] as const) {
      expect(found).toContainEqual(["not-in-allowed", `src/${from}/wrong.ts`, `src/${to}/leaf.ts`]);
    }
  });

  test("refuse items/ the YAML parser and config/ the persistent collections, each the bundled library the other alone may import", async () => {
    const found = await fixtureViolations();

    expect(found).toContainEqual(["not-in-allowed", "src/items/wrong.ts", "vendor/yaml/leaf.js"]);
    expect(found).toContainEqual(["not-in-allowed", "src/config/wrong.ts", "vendor/immutable/leaf.js"]);
    expect(found).not.toContainEqual(["not-in-allowed", "src/items/right.ts", "vendor/immutable/leaf.js"]);
    expect(found).not.toContainEqual(["not-in-allowed", "src/config/right.ts", "vendor/yaml/leaf.js"]);
  });

  test("refuse the HTML tokenizer to every folder but harness/, and let harness/ the persistent collections", async () => {
    const found = await fixtureViolations();

    expect(LAYERS.filter((layer) => !found.some(([, from, to]) => from === `src/${layer}/wrong.ts` && to === "vendor/htmlparser2/leaf.js"))).toEqual(["harness"]);
    expect(found).not.toContainEqual(["not-in-allowed", "src/harness/right.ts", "vendor/htmlparser2/leaf.js"]);
    expect(found).not.toContainEqual(["not-in-allowed", "src/harness/right.ts", "vendor/immutable/leaf.js"]);
  });
});

describe("the dependency check's script", () => {
  test("cruises the core and every edge, the hooks among them, under the rules and nothing else", () => {
    const manifest = JSON.parse(readFileSync(join(PLUGIN, "package.json"), "utf8")) as {
      scripts: Readonly<Record<string, string>>;
    };
    const words = (manifest.scripts.layers ?? "").split(" ").filter((word) => word !== "");

    expect(words).toEqual(["depcruise", "src", ...EDGES, "--config", ".dependency-cruiser.json"]);
  });
});

describe("the imports the dependency check doesn't see", () => {
  test("are found by a parser: an import type inside another type, and a dynamic import", () => {
    expect(
      inlineImportsIn(readFileSync(join(PLUGIN, "test", "fixtures", "inline-imports.ts"), "utf8")),
    ).toEqual(["import type", "import type", "import type", "dynamic import"]);
  });

  test("are none in the core", () => {
    const src = join(PLUGIN, "src");

    expect(
      modulesIn(src).flatMap((path) =>
        inlineImportsIn(readFileSync(join(src, path), "utf8")).map((kind) => `${path}: ${kind}`),
      ),
    ).toEqual([]);
  });
});

// The generated spec module, and the spec's compiler and loader, which
// never load it at run time, so a spec is compiled against itself alone.
// A rule of the dependency check can't say this, as its `reachable`
// follows a type-only import too, and the compiler may import the
// module's types. The dependency check tags an inline type import,
// `import { type X }`, type-only as well, which under
// `verbatimModuleSyntax` still loads its module, so which imports are
// erased is read from each module's own syntax.
const GENERATED_SPEC = "src/protocol/spec.ts";
const COMPILER = ["tools/spec/compile.ts", "tools/spec/load.ts"];

/** Each module a cruise reads, with the modules it imports at run time: every import but a type-only one. */
type Graph = ReadonlyMap<string, readonly string[]>;

/** The declarations that import or re-export a module. */
const MODULE_DECLARATIONS = ["ImportDeclaration", "ExportNamedDeclaration", "ExportAllDeclaration"];

/** A value as a syntax node, where it is one. */
const nodeOf = (value: unknown): SyntaxNode | undefined =>
  typeof value === "object" && value !== null && "type" in value ? (value as SyntaxNode) : undefined;

/** The modules `createRequire` is imported from. */
const NODE_MODULE = ["node:module", "module"];

/** An identifier's name, where a node is one. */
const nameOf = (value: unknown): string | undefined =>
  ((node) => (node?.["type"] === "Identifier" && typeof node["value"] === "string" ? node["value"] : undefined))(nodeOf(value));

/** The names a module binds `createRequire` to, and those it binds the module that exports it to, by its imports of that module. */
type Makers = Readonly<{ makers: ReadonlySet<string>; namespaces: ReadonlySet<string> }>;

const makersIn = (nodes: readonly SyntaxNode[]): Makers => {
  const specifiers = nodes
    .filter((node) => node["type"] === "ImportDeclaration" && NODE_MODULE.includes(String(nodeOf(node["source"])?.["value"])))
    .flatMap((node) => (node["specifiers"] as readonly SyntaxNode[] | undefined) ?? []);
  const locals = (keep: (specifier: SyntaxNode) => boolean): ReadonlySet<string> =>
    new Set(specifiers.filter(keep).flatMap((specifier) => nameOf(specifier["local"]) ?? []));

  return {
    makers: locals((specifier) => specifier["type"] === "ImportSpecifier" && (nameOf(specifier["imported"]) ?? nameOf(specifier["local"])) === "createRequire"),
    namespaces: locals((specifier) => specifier["type"] === "ImportNamespaceSpecifier" || specifier["type"] === "ImportDefaultSpecifier"),
  };
};

/** Whether a node is a call of `createRequire`, which makes a require: by a name its import binds, or as a member of the module imported whole. */
const makesRequire = ({ makers, namespaces }: Makers, value: unknown): boolean =>
  ((node) =>
    node?.["type"] === "CallExpression" &&
    ((callee) =>
      makers.has(nameOf(callee) ?? "") ||
      (callee?.["type"] === "MemberExpression" && namespaces.has(nameOf(callee["object"]) ?? "") && nameOf(callee["property"]) === "createRequire"))(
      nodeOf(node["callee"]),
    ))(nodeOf(value));

/** The names a module binds to a require made by `createRequire`, declared with one or assigned one. */
const requiresIn = (makers: Makers, nodes: readonly SyntaxNode[]): ReadonlySet<string> =>
  new Set(
    nodes.flatMap((node) =>
      node["type"] === "VariableDeclarator" && makesRequire(makers, node["init"])
        ? (nameOf(node["id"]) ?? [])
        : node["type"] === "AssignmentExpression" && makesRequire(makers, node["right"])
          ? (nameOf(node["left"]) ?? [])
          : [],
    ),
  );

/** Whether a call loads the module its first argument names: a dynamic import, or a require made by `createRequire`, called at once or by a name `requires` binds. */
const loadsByCall = (makers: Makers, requires: ReadonlySet<string>, node: SyntaxNode): boolean =>
  node["type"] === "CallExpression" &&
  ((callee) => callee?.["type"] === "Import" || makesRequire(makers, callee) || requires.has(nameOf(callee) ?? ""))(nodeOf(node["callee"]));

/** A call's first argument as a string, where it's one: a string literal, or a template literal with no expression in it. */
const firstString = (node: SyntaxNode): string | undefined =>
  ((first) =>
    first?.["type"] === "StringLiteral" && typeof first["value"] === "string"
      ? first["value"]
      : first?.["type"] === "TemplateLiteral" && (first["expressions"] as readonly unknown[]).length === 0
        ? ((quasi) => (typeof quasi?.["cooked"] === "string" ? quasi["cooked"] : undefined))(nodeOf((first["quasis"] as readonly unknown[])[0]))
        : undefined)(nodeOf((node["arguments"] as readonly SyntaxNode[] | undefined)?.[0]?.["expression"]));

/** The names that make a require or get a built-in module by a call, which a module may load another by. */
const LOADER_NAMES = ["createRequire", "getBuiltinModule"];

/** The identifiers of a module the test follows the loading by: its imports of `createRequire`, the calls that make a require and their callees, the names bound to one and the calls of them. */
const followedIn = (makers: Makers, requires: ReadonlySet<string>, nodes: readonly SyntaxNode[]): ReadonlySet<unknown> =>
  new Set(
    nodes.flatMap((node): readonly unknown[] =>
      node["type"] === "ImportDeclaration" && NODE_MODULE.includes(String(nodeOf(node["source"])?.["value"]))
        ? ((node["specifiers"] as readonly SyntaxNode[] | undefined) ?? []).flatMap((specifier) => [specifier["local"], specifier["imported"]])
        : node["type"] === "CallExpression" && makesRequire(makers, node)
          ? ((callee) => [callee, callee?.["object"], callee?.["property"]])(nodeOf(node["callee"]))
          : node["type"] === "CallExpression" && requires.has(nameOf(node["callee"]) ?? "")
            ? [node["callee"]]
            : node["type"] === "VariableDeclarator" && (makesRequire(makers, node["init"]) || (node["init"] == null && requires.has(nameOf(node["id"]) ?? "")))
              ? [node["id"]]
              : node["type"] === "AssignmentExpression" && makesRequire(makers, node["right"])
                ? [node["left"]]
                : [],
    ),
  );

/**
 * How many uses of a loader a module makes that the test can't follow: an
 * identifier naming `createRequire` or `getBuiltinModule`, a name bound to
 * `createRequire` or to a require made by it, anywhere but where the test
 * reads it, as a value passed on, aliased, re-exported, or reached through
 * a module imported by a dynamic import.
 */
const unfollowedIn = (makers: Makers, requires: ReadonlySet<string>, nodes: readonly SyntaxNode[]): number =>
  ((followed) =>
    nodes.filter(
      (node) =>
        ((name) => name !== undefined && (LOADER_NAMES.includes(name) || makers.makers.has(name) || requires.has(name)))(nameOf(node)) &&
        !followed.has(node),
    ).length)(followedIn(makers, requires, nodes));

/** What a module's text loads at run time by name, and how many of its loading calls, and uses of a loader, the test can't read. */
type Loads = Readonly<{ specifiers: ReadonlySet<string>; unread: number }>;

/**
 * What a module's text loads at run time: each of its imports and
 * re-exports from a module but one declared type-only whole, `import type`
 * or `export type`, which alone `verbatimModuleSyntax` erases; and each
 * module a dynamic import, or a require made by `createRequire`, names by
 * a string. A name bound to a require is read module-wide, its scope
 * aside; a loading call whose specifier is computed is counted unread, and
 * so is each use of a loader the test can't follow, as `unfollowedIn`
 * counts them.
 */
const loadsOf = (text: string): Loads => {
  const nodes = nodesIn(parsedModule(text));
  const makers = makersIn(nodes);
  const requires = requiresIn(makers, nodes);
  const calls = nodes.filter((node) => loadsByCall(makers, requires, node)).map(firstString);

  return {
    specifiers: new Set([
      ...nodes
        .filter((node) => MODULE_DECLARATIONS.includes(String(node["type"])) && node["typeOnly"] !== true)
        .flatMap((node) => ((source) => (typeof source?.["value"] === "string" ? [source["value"]] : []))(nodeOf(node["source"]))),
      ...calls.flatMap((specifier) => specifier ?? []),
    ]),
    unread: calls.filter((specifier) => specifier === undefined).length + unfollowedIn(makers, requires, nodes),
  };
};

/** The specifiers a module's text loads at run time, as `loadsOf` reads them. */
const loadedSpecifiers = (text: string): ReadonlySet<string> => loadsOf(text).specifiers;

/** The module a specifier of `source` loads: the one the cruise resolved it to, or else, for a relative one, its path from `source`'s folder; undefined for neither. */
const resolvedOf = (source: string, dependencies: ICruiseResult["modules"][number]["dependencies"], specifier: string): string | undefined =>
  dependencies.find((dependency) => dependency.module === specifier)?.resolved ??
  (specifier.startsWith(".") ? posix.normalize(posix.join(posix.dirname(source), specifier)) : undefined);

const runtimeGraph = (result: ICruiseResult, baseDir: string): Graph =>
  new Map(
    result.modules.map((module) => {
      const specifiers = module.coreModule === true || module.couldNotResolve === true ? new Set<string>() : loadedSpecifiers(readFileSync(join(baseDir, module.source), "utf8"));

      return [module.source, [...specifiers].flatMap((specifier) => resolvedOf(module.source, module.dependencies, specifier) ?? [])];
    }),
  );

/** Every module `from` loads at run time, `from` among them: the imports' closure. */
const loaded = (graph: Graph, from: readonly string[]): ReadonlySet<string> => {
  const next = [...new Set([...from, ...from.flatMap((module) => graph.get(module) ?? [])])];

  return next.length === from.length ? new Set(next) : loaded(graph, next);
};

/** The run-time imports of the modules a cruise of `paths` from `baseDir` reads, under the dependency check's options. */
const runtimeGraphOf = async (paths: readonly string[], baseDir: string): Promise<Graph> => {
  const options = await extractDepcruiseOptions(RULES);
  const { output } = await cruise([...paths], { ...options, baseDir });

  return runtimeGraph(output as ICruiseResult, baseDir);
};

describe("loadedSpecifiers", () => {
  test("names each import and re-export but one declared type-only whole, an inline type import among those it names", () => {
    const text = [
      'import type { A } from "./a.ts";',
      'import { type B } from "./b.ts";',
      'import { c } from "./c.ts";',
      'import "./d.ts";',
      'export type { E } from "./e.ts";',
      'export { f } from "./f.ts";',
      'export * from "./g.ts";',
      'export type * from "./h.ts";',
    ].join("\n");

    expect([...loadedSpecifiers(text)].toSorted()).toEqual(["./b.ts", "./c.ts", "./d.ts", "./f.ts", "./g.ts"]);
  });

  test("names a dynamic import's module and a require's made by createRequire, called at once or bound to a name, and no other call's", () => {
    const text = [
      'import { createRequire } from "node:module";',
      "const load = createRequire(import.meta.url);",
      'await import("./a.ts");',
      'createRequire(import.meta.url)("./b.ts");',
      'load("./c.ts");',
      'other("./d.ts");',
      "await import(name);",
    ].join("\n");

    expect([...loadedSpecifiers(text)].toSorted()).toEqual(["./a.ts", "./b.ts", "./c.ts", "node:module"]);
  });

  test("names a require's made by createRequire imported under another name, or as a member of the module imported whole, and one bound by assignment", () => {
    const text = [
      'import { createRequire as make } from "node:module";',
      'import * as whole from "node:module";',
      'import byDefault from "module";',
      "let later;",
      "later = make(import.meta.url);",
      'make(import.meta.url)("./a.ts");',
      'whole.createRequire(import.meta.url)("./b.ts");',
      'byDefault.createRequire(import.meta.url)("./c.ts");',
      'later("./d.ts");',
      'other.createRequire(import.meta.url)("./e.ts");',
    ].join("\n");

    expect([...loadedSpecifiers(text)].toSorted()).toEqual(["./a.ts", "./b.ts", "./c.ts", "./d.ts", "module", "node:module"]);
  });

  test("reads a template literal with no expression as a specifier, and counts a loading call whose specifier is computed as unread", () => {
    const text = ["await import(`./a.ts`);", "await import(`./${name}.ts`);", "await import(name);", 'await import("./b.ts");'].join("\n");

    expect(loadsOf(text)).toEqual({ specifiers: new Set(["./a.ts", "./b.ts"]), unread: 2 });
  });

  test("counts no use of a loader it follows as unread", () => {
    const text = [
      'import { createRequire } from "node:module";',
      'import { createRequire as make } from "module";',
      'import * as whole from "node:module";',
      "const load = createRequire(import.meta.url);",
      "let later;",
      "later = make(import.meta.url);",
      'load("./a.ts");',
      'later("./b.ts");',
      'whole.createRequire(import.meta.url)("./c.ts");',
    ].join("\n");

    expect(loadsOf(text).unread).toBe(0);
  });

  test("counts each use of a loader it can't follow as unread: one got by a dynamic import, a built-in module got by name, one passed on or re-exported, and a require aliased", () => {
    const uses = [
      'const { createRequire } = await import("node:module");',
      'const mod = await import("node:module"); mod.createRequire(import.meta.url)("./a.ts");',
      'process.getBuiltinModule("module").createRequire(import.meta.url)("./a.ts");',
      'import { createRequire } from "node:module"; export const make = createRequire;',
      'import { createRequire } from "node:module"; export { createRequire };',
      'import { createRequire } from "node:module"; const load = createRequire(import.meta.url); const other = load; other("./a.ts");',
    ];

    expect(uses.filter((text) => loadsOf(text).unread === 0)).toEqual([]);
  });
});

describe("the spec's compiler", () => {
  test("is told apart from a module that loads the generated spec module, through another, by an inline type import, a dynamic import or a require", async () => {
    const graph = await runtimeGraphOf(["tools"], FIXTURES);
    const loading = ["tools/spec/reaches-spec.ts", "tools/spec/inline.ts", "tools/spec/dynamic.ts", "tools/spec/required.ts"];
    const modules = ["tools/spec/compile.ts", "tools/spec/load.ts", ...loading, GENERATED_SPEC];

    expect(modules.filter((module) => !graph.has(module))).toEqual([]);
    expect(loaded(graph, ["tools/spec/compile.ts"]).has(GENERATED_SPEC)).toBe(false);
    expect(loaded(graph, ["tools/spec/load.ts"]).has(GENERATED_SPEC)).toBe(false);
    expect(loading.filter((module) => !loaded(graph, [module]).has(GENERATED_SPEC))).toEqual([]);
  });

  test("and all it loads name each module they load by a string the test reads, so no computed specifier hides one", async () => {
    const graph = await runtimeGraphOf(COMPILER, PLUGIN);
    const modules = [...loaded(graph, COMPILER)].filter((module) => graph.has(module) && /\.(?:[cm]?ts|tsx|[cm]?js|jsx)$/u.test(module));

    expect(modules.length).toBeGreaterThan(COMPILER.length);
    expect(modules.filter((module) => loadsOf(readFileSync(join(PLUGIN, module), "utf8")).unread > 0)).toEqual([]);
  });

  test("and all it imports never load the generated spec module at run time", async () => {
    const graph = await runtimeGraphOf(COMPILER, PLUGIN);

    expect(COMPILER.every((module) => graph.has(module))).toBe(true);
    expect([...loaded(graph, COMPILER)].filter((module) => module === GENERATED_SPEC)).toEqual([]);
  });
});

describe("the core's folders", () => {
  test("are its layers and support folders, and no other", () => {
    expect(foldersIn(join(PLUGIN, "src"))).toEqual(LAYERS);
  });

  test("are mirrored by the unit tests', beside the CLI's", () => {
    expect(foldersIn(join(PLUGIN, "test", "unit"))).toEqual([...LAYERS, "cli"].sort());
  });
});
