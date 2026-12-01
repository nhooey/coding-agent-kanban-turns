// The types vendor/ declares for its bundled libraries, held to the
// packages' own: each function the core calls is the package's, so `npm run
// typecheck` fails where the two drift apart. Types only; nothing runs.

import type * as EntitiesPackage from "entities/decode";
import type * as HtmlParserPackage from "htmlparser2";
import type * as ImmutablePackage from "immutable";
import type * as YamlPackage from "yaml";

import type * as HtmlParser from "../../vendor/htmlparser2/htmlparser2.js";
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

/** The options a tokenizer's constructor takes. */
type OptionsOf<Made extends abstract new (...args: never) => unknown> = ConstructorParameters<Made>[0];

// The callbacks the core hands the tokenizer go the other way: the
// declared ones fit where the package asks for its own. The tokenizer's
// options are all optional, and so is a callback, `isInForeignContext`, so
// a set fits the other whatever optional names it holds or lacks. The
// declared callbacks and options are each the package's whole set, so
// their names are held one and the same, each way.
export type HtmlParserFits = [
  Fits<typeof HtmlParserPackage.Tokenizer, typeof HtmlParser.Tokenizer>,
  Fits<HtmlParser.Callbacks, HtmlParserPackage.TokenizerCallbacks>,
  Fits<keyof HtmlParser.Callbacks, keyof HtmlParserPackage.TokenizerCallbacks>,
  Fits<keyof HtmlParserPackage.TokenizerCallbacks, keyof HtmlParser.Callbacks>,
  Fits<keyof OptionsOf<typeof HtmlParserPackage.Tokenizer>, keyof HtmlParser.TokenizerOptions>,
  Fits<keyof HtmlParser.TokenizerOptions, keyof OptionsOf<typeof HtmlParserPackage.Tokenizer>>,
  Fits<typeof EntitiesPackage.decodeXML, typeof HtmlParser.decodeXML>,
];
