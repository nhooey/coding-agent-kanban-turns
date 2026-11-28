// The spec's loader, importing the generated spec module's types alone, and a module that doesn't load it.
import type { Spec } from "../../src/protocol/spec.ts";

export { leaf } from "../../src/protocol/leaf.ts";
export type Loaded = Spec;
