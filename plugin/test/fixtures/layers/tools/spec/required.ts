// A module of the spec's compiler that loads the generated spec module by a require made with `createRequire`, called at once and bound to a name.
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

export const once = (): unknown => createRequire(import.meta.url)("../../src/protocol/spec.ts");
export const bound = (): unknown => require("../../src/protocol/spec.ts");
