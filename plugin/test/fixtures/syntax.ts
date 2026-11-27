// A module's syntax tree as swc parses it, for the tests that read the
// plugin's own source: the dependency check's and the hooks' shape.

import { parseSync } from "@swc/core";

/** A node of a parsed module: its `type`, and its fields. */
export type SyntaxNode = Readonly<Record<string, unknown>>;

/** A TypeScript module's text parsed, as TSX where `isTsx` says. */
export const parsedModule = (text: string, isTsx = false): SyntaxNode =>
  parseSync(text, { syntax: "typescript", tsx: isTsx, target: "es2022" }) as unknown as SyntaxNode;

/** A parsed module's nodes, the module's own among them, depth first. */
export const nodesIn = (value: unknown): readonly SyntaxNode[] =>
  Array.isArray(value)
    ? value.flatMap(nodesIn)
    : typeof value === "object" && value !== null
      ? [...("type" in value ? [value as SyntaxNode] : []), ...Object.values(value).flatMap(nodesIn)]
      : [];
