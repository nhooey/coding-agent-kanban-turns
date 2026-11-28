// A module of the spec's compiler that imports the generated spec module with an inline type import, which still loads the module at run time under `verbatimModuleSyntax`.
import { type Spec } from "../../src/protocol/spec.ts";

export type Inline = Spec;
