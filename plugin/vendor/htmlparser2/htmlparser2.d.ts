// The part of vendor/htmlparser2/htmlparser2.js that the core calls:
// htmlparser2's tokenizer, a lenient HTML tokenizer, and the XML entity
// decoder of the `entities` package it is built on, bundled into one ES
// module by the flake (nix/scripts/vendor/bundle.sh), which the dev shell
// lays here. The bundle holds the tokenizer alone, without htmlparser2's
// parser or DOM handler. Self-contained, as the built plugin carries no
// node_modules to resolve the packages' own types from;
// test/types/vendor-types.ts holds these to the packages' own.

/**
 * What the tokenizer calls as it reads: each with where its piece starts
 * and ends in the text written, as offsets from 0, the end one past the
 * piece's last character unless said otherwise.
 */
export interface Callbacks {
  /** A run of an attribute's value. */
  onattribdata(start: number, endIndex: number): void;
  /** A character reference in an attribute's value, decoded. */
  onattribentity(codepoint: number): void;
  /** An attribute's end: how its value was quoted, 0 for none, and where the attribute ends. */
  onattribend(quote: number, endIndex: number): void;
  /** An attribute's name. */
  onattribname(start: number, endIndex: number): void;
  /** A CDATA section's text; `endOffset` characters of its end sequence lie before `endIndex`. */
  oncdata(start: number, endIndex: number, endOffset: number): void;
  /** An end tag's name; the tag runs on to the next `>`. */
  onclosetag(start: number, endIndex: number): void;
  /** A comment's text; `endOffset` characters of its end sequence lie before `endIndex`. */
  oncomment(start: number, endIndex: number, endOffset: number): void;
  /** A declaration, `<!x>`'s text. */
  ondeclaration(start: number, endIndex: number): void;
  /** The text's end. */
  onend(): void;
  /** A start tag's end, at its `>`. */
  onopentagend(endIndex: number): void;
  /** A start tag's name. */
  onopentagname(start: number, endIndex: number): void;
  /** A processing instruction, `<?x?>`'s text, in XML mode. */
  onprocessinginstruction(start: number, endIndex: number): void;
  /** An empty tag's end, at the `>` of its `/>`. */
  onselfclosingtag(endIndex: number): void;
  /** A run of text. */
  ontext(start: number, endIndex: number): void;
  /** A character reference in text, decoded, and where it ends. */
  ontextentity(codepoint: number, endIndex: number): void;
  /** Whether the tokenizer is inside foreign content, where HTML reads `<script>`, `<style>`, `<title>` and the like as any other tag. */
  isInForeignContext?(): boolean;
}

/** How the tokenizer reads: as XML or as HTML, whether it decodes character references, and whether `/>` ends an empty tag. */
export type TokenizerOptions = {
  xmlMode?: boolean;
  decodeEntities?: boolean;
  recognizeSelfClosing?: boolean;
};

/** A tokenizer that reads the text written to it and calls `cbs` for each piece it reads. */
export declare class Tokenizer {
  constructor(options: TokenizerOptions, cbs: Callbacks);
  /** Reads `chunk`, after any written before it. */
  write(chunk: string): void;
  /** Ends the text, reading what is left of it. */
  end(): void;
}

/** The text with its XML character references decoded: `&amp;`, `&lt;`, `&gt;`, `&quot;`, `&apos;` and numeric ones, each ended by `;`. */
export declare function decodeXML(xmlString: string): string;
