// The types vendor/ declares for its bundled libraries, held to the
// packages' own: each function the core calls is the package's, so `npm run
// typecheck` fails where the two drift apart. Types only; nothing runs.

import type * as ImmutablePackage from "immutable";
import type * as YamlPackage from "yaml";

import type * as Immutable from "../../vendor/immutable/immutable.js";
import type * as Yaml from "../../vendor/yaml/yaml.js";

/** `Package`, which only type-checks where it fits where `Declared` is asked for. */
type Fits<Package extends Declared, Declared> = Package;

export type YamlFits = Fits<
  typeof YamlPackage.parseAllDocuments,
  typeof Yaml.parseAllDocuments
>;

export type ImmutableFits = [
  Fits<typeof ImmutablePackage.List, typeof Immutable.List>,
  Fits<typeof ImmutablePackage.Map, typeof Immutable.Map>,
  Fits<typeof ImmutablePackage.Set, typeof Immutable.Set>,
  Fits<typeof ImmutablePackage.Stack, typeof Immutable.Stack>,
];
