// The shapes the plugin works on, and its `$.state` contract. Self-contained,
// as `claude plugin validate` asks: the core in src/ imports its types from
// here, and Node's type-check reads the `claude-code` module from the stub
// in test/types/claude-code.d.ts. An item and its events are typed by the
// item model they're given; src/protocol/item-model.ts types them by the
// spec's own.

/**
 * One option of a Decide item: its capital letter and bold name, and, as the
 * skill writes it, its glyph, the consequence after the name, and the ➕, ➖
 * and note lines under it. A tool call may leave out all but letter and name.
 */
export type DecideOption = Readonly<{
  letter: string;
  name: string;
  glyph?: string;
  consequence?: string;
  pros?: readonly string[];
  cons?: readonly string[];
  notes?: readonly string[];
}>;

/** radio: exactly one letter; checkbox: any number. */
export type DecideKind = "radio" | "checkbox";

/**
 * One open Decide item, as the `kanban_options` tool takes it, in the shape
 * the kanban skill's `outstanding.py decide --json` prints.
 */
export type DecideItem = Readonly<{
  turn: string;
  list: "Decide";
  number: number;
  summary: string;
  kind: DecideKind;
  ref: string;
  /** The lines under the summary, before the options. */
  note?: readonly string[];
  options: readonly DecideOption[];
  /** The items it frees, by reference, `0f311c94.Todo.1`: those its `Frees:` line names. */
  frees?: readonly string[];
  /**
   * The earlier Decide items it replaces, by reference, `682e71fb.Decide.1`.
   * Left out, a later item on an item's subject replaces it; given, even
   * empty, it replaces those it names alone.
   */
  supersedes?: readonly string[];
}>;

/**
 * One Todo item, as a reply's own Todo list prints it: its turn, number,
 * bold summary and the lines under it, and its reference.
 */
export type TodoItem = Readonly<{
  turn: string;
  list: "Todo";
  number: number;
  summary: string;
  ref: string;
  /** The lines under the summary, its body; the `Frees:` line apart. */
  note?: readonly string[];
  /** The items it frees, by reference: those its `Frees:` line names. */
  frees?: readonly string[];
}>;

/**
 * An item of a list the pane draws, which carries its list: a Decide item,
 * the case with options, or a Todo item, which a settling word answers.
 */
export type ListedItem = DecideItem | TodoItem;

/**
 * How a Decide item stopped being open, which the UI calls Done: the user's
 * answer to it, the letters and note it gave and the id of the turn it was
 * sent in; a later `reassess` turn; a later item that replaced it, by that
 * item's ref, one naming it in `supersedes` or else one on its subject; or,
 * until the turn's end reads the transcript, the answer the pane's Submit
 * sent. `HowSettled` is that alone, apart from which item it settled;
 * `Settlement` names the item by its ref.
 */
export type HowSettled = Readonly<
  | {
      how: "answered";
      turn: string;
      letters: readonly string[];
      note: string;
    }
  | { how: "reassessed" }
  | { how: "superseded"; by: string }
  | { how: "sent"; letters: readonly string[]; note: string }
  | WordSettled
>;

/**
 * How an item of a list with settling words, a Todo item, stopped being
 * open by one: the word and note of the user's answer and the id of the
 * turn it was sent in; or, until the turn's end reads the transcript, the
 * word and note the pane's Submit sent.
 */
export type WordSettled = Readonly<
  | { how: "worded"; turn: string; word: string; note: string }
  | { how: "sent-word"; word: string; note: string }
>;

/** How a listed item stopped being open, and the item, by its ref. */
export type Settlement = Readonly<{ ref: string } & HowSettled>;

/**
 * Who wrote a turn's prompt, or a message sent while it ran: the user;
 * this plugin, sending the user's draft or Reassess for them; another
 * plugin; a peer, an agent's report or another session's message; a
 * task's notification; or a schedule, whose stored prompt a wakeup or a
 * scheduled task sends. The user's and this plugin's are the user's own
 * text, which answers items and runs commands; the others answer nothing.
 */
export type Owner =
  | "user"
  | "this-plugin"
  | "other-plugin"
  | "peer"
  | "notification"
  | "scheduled";

/**
 * A turn's prompt, or a message sent while the turn ran: who wrote it, its
 * text, and, where it reports that some work ended, the names it goes by,
 * such as the sending session's name, the agent's id or the finished task's
 * id. A report naming a Waiting item settles it.
 */
export type Message = Readonly<{
  owner: Owner;
  text: string;
  /** The names a report goes by; undefined where the text is no report. */
  reportNames: readonly string[] | undefined;
}>;

/**
 * One turn of a session, whatever harness ran it: a harness's adapter
 * builds these from its own transcript, and the core reads nothing else.
 */
export type Turn = Readonly<{
  /** The turn's id, as an item reference names it. */
  id: string;
  /** The prompt that opened the turn, and who wrote it. */
  prompt: Message;
  /** The texts of the agent's responses, oldest first, the last its final one. */
  replies: readonly string[];
  /** The Decide items the `kanban_options` tool raised, in the order the agent raised them. */
  decide: readonly DecideItem[];
  /**
   * The events of the item model the turn holds, in the order they
   * happened, each `in` the turn, and the person's words about an item,
   * which the fold decides an event of: a session's log is its turns'
   * events in turn order. Left out where it holds none.
   */
  events?: readonly (EventOf | ItemWords)[];
  /** The messages sent while the turn ran, the user's and others', in order. */
  messages: readonly Message[];
  /**
   * True where the turn has no final response: it still runs, or it ended
   * without one, interrupted or cut off by an error, so its last reply is
   * text written on the way. Left out where it has one, as a harness that
   * doesn't say leaves it.
   */
  unanswered?: true;
  /**
   * When the prompt that opened the turn came, an ISO 8601 time. Left out
   * where it's unknown, as a harness that doesn't say leaves it.
   */
  promptedAt?: string;
  /**
   * When the turn's last response came, an ISO 8601 time: its final
   * response's, where it has one. Left out where it's unknown, as a
   * harness that doesn't say leaves it.
   */
  answeredAt?: string;
  /**
   * The ids of the item tool's calls whose first result the turn holds,
   * an error's included, in the order the results lie: the calls the
   * tool's answer no longer steps from what it kept, whether or not the
   * log holds their events. Left out where it holds none, as a harness
   * that doesn't say leaves it.
   */
  answeredCalls?: readonly string[];
}>;

/**
 * Where a raised Decide item stands: open, or settled, as the last refresh
 * found it or Submit sent it, with how it settled where the transcript or
 * Submit says. A settled item holds one settlement at most, and an open one
 * none; the settlement holds no ref of its own, the item's being the one.
 */
export type ItemState = Readonly<
  { tag: "open" } | { tag: "settled"; settlement?: HowSettled }
>;

/** A raised item, of any list the pane draws, and where it stands. */
export type RaisedItem = Readonly<{ item: ListedItem; state: ItemState }>;

/**
 * Every item raised in this session, Decide's and Todo's, oldest first:
 * the pane lists them all, and a reply draws its own Decide items under
 * its text. An item stays once raised; one no longer open is settled, Done
 * in the UI, drawn dimmed, its actions still live, so a click answers it
 * again.
 */
export type Raised = Readonly<{
  /** The session the items were raised in: another session starts empty. */
  session: string;
  /** The ids of the turns the last refresh read, oldest first: what a turn's index in the pane counts back from. */
  turns: readonly string[];
  /** Each item a `kanban_options` call drew or a refresh found open, a reply's Todo items among them, by ref once, oldest first, with where it stands. */
  items: readonly RaisedItem[];
  /** Refs raised by the last main-loop turn's end, so the pane opens by itself only for a new one. */
  seenRefs: readonly string[];
  /** Why the last refresh couldn't read the transcript, for the pane to say; empty when it could. */
  problem: string;
  /** What was wrong with the settings files at the last refresh, for the pane to say: a usable file's warnings, or why the defaults file is unusable. */
  settingsProblems: readonly string[];
}>;

/**
 * Where a draft Submit sends is: the box being emptied; the draft sent,
 * with the answers it moved to Done; the engine having refused it, the box
 * being read to put it back; or the box taking it back after `box`.
 */
export type SubmitStage = Readonly<
  | { at: "emptying" }
  | { at: "submitting"; moved: readonly Settlement[] }
  | { at: "reading-back"; refusal: string }
  | { at: "putting-back"; refusal: string; box: string }
>;

/**
 * One press of Submit under way, by its number: reading the box, or
 * sending the draft it read. Every prompt call it makes, and the call's
 * answer, carry the number, so an answer moves only the press that asked.
 */
export type Press = Readonly<
  | { press: number; at: "reading" }
  | { press: number; at: "sending"; draft: string; stage: SubmitStage }
>;

/**
 * The pane's Submit: idle; a main-loop turn running, by its id, which only
 * that turn's end clears; refused, with why; or a press under way. A turn
 * that started meanwhile is kept with either of the last two. `said` is
 * what the pane still says from before the press, until it ends; a turn's
 * start clears it.
 */
export type Submit = Readonly<
  | { tag: "idle" }
  | { tag: "running"; turn: string }
  | { tag: "refused"; why: string; turn?: string }
  | { tag: "pressed"; press: Press; said: string; turn?: string }
>;

/**
 * An answer Submit sent, Done until a turn's end reads the transcript it
 * went into, by the press that sent it: a press that ends without sending
 * puts back only its own, and two presses may hold an answer to one item.
 */
export type Held = Readonly<{ press: number; settled: Settlement }>;

/**
 * A refresh's read that hasn't answered, by the refresh's number: first of
 * the settings files, by the settings read's number, then of the
 * transcript. It holds the answers Submit held when it was asked, which
 * the read takes out once it has read the transcript they went into: a
 * turn's end's holds; none for any other refresh.
 */
export type Reading = Readonly<{
  refresh: number;
  releases: readonly Held[];
  on: Readonly<{ at: "settings"; read: number } | { at: "transcript" }>;
}>;

/**
 * The refresh: how many refreshes have been asked for, which numbers them;
 * the refresh whose transcript read the items and the count line show, 0
 * before any; and the refreshes' reads not answered yet, oldest first. A read no newer
 * than the one shown is dropped when it answers, so an older refresh never
 * replaces a newer one.
 */
export type Refresh = Readonly<{
  asked: number;
  shown: number;
  reads: readonly Reading[];
}>;

/**
 * What the last overtaken press to end said, apart from what the pane says
 * of the press under way, and how many presses there had been when it did:
 * a press pressed since that ends clears it, unless it ends sending nothing
 * and saying nothing new, as a box of blanks does, which leaves what the
 * pane said before it.
 */
export type Aside = Readonly<{ said: string; presses: number }>;

/**
 * The settings, as the newest read of the files to answer found them: none
 * read yet; loaded, with the settings in effect, where each came from and
 * what was wrong with a file that still left them usable; or broken, the
 * defaults file unusable, with why. `asked` counts the reads asked for,
 * which numbers them, and `read` is the one whose answer this is: a read no
 * newer than it is dropped when it answers, so an older read never
 * replaces a newer one.
 */
export type SettingsState = Readonly<
  | { tag: "unread"; asked: number }
  | {
      tag: "loaded";
      asked: number;
      read: number;
      settings: Settings;
      effective: readonly string[];
      warnings: readonly string[];
    }
  | { tag: "broken"; asked: number; read: number; problems: readonly string[] }
>;

/**
 * The pane's state, one value that `step` moves: how many presses there
 * have been, which numbers them; Submit; the presses a session's start
 * overtook, which finish as they would have, since a hook already running
 * when the plugin reloads still settles, and what the last of them to end
 * said; the refresh; the raised items; the answers Submit holds Done; the
 * reads of the pull requests the github target's reader found merged, the
 * one state the count line settles on, as a merge never reopens, so none
 * is asked about again while its read stands in the turns read, each the
 * earliest stamped of its target's merges, with its turn and stamp, so it
 * folds again as it did; the reads it found in another final status, such
 * as closed, each its target's earliest stamped of that status, which the
 * fold alone takes, let go once the target reads open again, by a read
 * stamped no earlier; the latest-stamped read it found open, which a final
 * read stamped before it and undone by it can't stand against; each of
 * these kept for each target and conversation that read it; what the pane
 * says of the pull requests whose status couldn't be read, empty when
 * every one asked was; the skill's count line, empty when nothing is open;
 * the settings; and the pane's view. A pull request found closed, or open,
 * is asked about again at each refresh.
 */
export type PaneState = Readonly<{
  presses: number;
  submit: Submit;
  overtaken: readonly Press[];
  aside: Aside;
  refresh: Refresh;
  raised: Raised;
  sent: readonly Held[];
  merged: readonly KnownRead[];
  closed: readonly KnownRead[];
  opened: readonly KnownRead[];
  unread: string;
  counts: string;
  settings: SettingsState;
  view: ViewState;
}>;

/**
 * Where the pane's focus is: whether its keys panel, which `? Keys`
 * toggles, is open, closed drawing nothing, and closed with the pane.
 */
export type ViewFocus = Readonly<{ keysOpen: boolean }>;

/**
 * The pane's view, which only the person moves: its focus. Strings,
 * numbers and booleans alone, never an item, so it outlives what it names.
 */
export type ViewState = Readonly<{ focus: ViewFocus }>;

/** A value a settings file holds, as YAML reads it. */
export type Json =
  | null
  | boolean
  | number
  | string
  | readonly Json[]
  | { readonly [key: string]: Json };

// The item model: the shape of the spec's `item` section, which names
// everything; then the item and its event, typed by the names a model gives,
// the spec's own unless another is named, so a fixture model with other
// names types its own.

/** A condition's tests: each list the fact it tests must be in, and what must be there. */
export type Condition = Readonly<{
  kind?: readonly string[];
  outcome?: readonly string[];
  actor?: readonly string[];
  evidence?: boolean;
  "has-default"?: boolean;
}>;

/** Who may fire an event: a role, or a role and a condition. */
export type RoleEntry = string | Readonly<{ role: string; when: Condition }>;

/** What an event does: a primitive alone, or one with what it acts on; a `set` the event may leave its argument out of where `optional`. */
export type Effect =
  | string
  | Readonly<{
      set?: string;
      optional?: true;
      unset?: string;
      close?: string;
      "close-with"?: string;
      "link-to"?: string;
      "link-from"?: string;
      rel?: string;
    }>;

/** A `linked-from` test: the relation, and the class and category of the item it links from, where given. */
export type LinkedFrom = Readonly<{ rel: string; owner?: string; category?: string }>;

/** A predicate's tests, by name; a test that's a derived field's name holds whether it does. */
export type Predicate = Readonly<Record<string, string | boolean | LinkedFrom>>;

/** An event of the item model's transition table, as its schema shapes it. */
export type EventRule = Readonly<{
  scope?: string;
  from?: readonly string[];
  to?: string;
  by: readonly RoleEntry[];
  when?: Condition;
  args?: Readonly<Record<string, string>>;
  effects?: readonly Effect[];
  covers?: Predicate;
}>;

/**
 * A status a link target's source may report: its category, a closed one
 * final but for the statuses `undone-by` names; the words its source says
 * it by; and its watch rule: whether it unblocks the items blocked by the
 * target, whether the status clause warns of it, and the outcome it
 * resolves the items of `preset` that link to the target by `rel` with.
 * A status `undone-by` names, reported after it, takes its place and
 * opens again the items it resolved.
 */
export type TargetStatus = Readonly<{
  category: string;
  reads?: readonly string[];
  unblocks?: boolean;
  warns?: boolean;
  resolves?: Readonly<{ rel: string; outcome: string; preset: string }>;
  "undone-by"?: readonly string[];
}>;

/** A type of link target that's no item: its class, its form, what reports it, and its statuses. */
export type TargetType = Readonly<{
  of: string;
  form: string;
  source: string;
  statuses?: Readonly<Record<string, TargetStatus>>;
}>;

/**
 * A link target's status as a reader found it outside the log: the
 * target; the observer that read it, `external:<source>`; the status, one
 * of its type's, and the word its source said it by; when it was read,
 * what it was read from, the turn it was read in, and where the log stood
 * when it was read, `stood`: the turn of the log's last entry then and how
 * many of that turn's entries the log held, which the hooks stamp and the
 * fold steps it onto the log after. Or why it couldn't be read, which
 * closes and reopens nothing.
 */
export type StatusRead = Readonly<
  | {
      target: string;
      by: Actor;
      status: string;
      word: string;
      at?: string;
      evidence?: string;
      in?: string;
      stood?: Readonly<{ in: string; held: number }>;
    }
  | { target: string; by: Actor; unreadable: string }
>;

/** A link target's status a reader read, with the word its source said it by. */
export type KnownRead = Extract<StatusRead, { status: string }>;

/** A kind of item, as its schema shapes it. */
export type ItemKind = Readonly<{
  glyph: string;
  states: readonly string[];
  outcomes: readonly string[];
  words: string;
}>;

/** The item model, the spec's `item` section, as its schema shapes it. */
export type ItemShape = Readonly<{
  kinds: Readonly<Record<string, ItemKind>>;
  presets: Readonly<
    Record<
      string,
      Readonly<{
        kind: string;
        glyph: string;
        defaults?: Readonly<Record<string, unknown>>;
        requires?: readonly string[] | Readonly<{ "any-of": readonly string[] }>;
      }>
    >
  >;
  fields: Readonly<Record<string, string | readonly string[]>>;
  /** What an item's id opens on where it's drawn, `#12`. */
  "id-mark": string;
  states: Readonly<Record<string, Readonly<{ mark: string; category: string }>>>;
  outcomes: Readonly<Record<string, Readonly<{ payload: string }>>>;
  actors: readonly string[];
  person: string;
  /** The class whose actors observe a link target, and hold the `observer` role on an item linking to it. */
  observer: string;
  events: Readonly<Record<string, EventRule>>;
  relations: Readonly<
    Record<
      string,
      Readonly<{
        to: readonly string[];
        acyclic?: boolean;
        inverse?: string;
        /** The label a link of the relation reads by once its target's status unblocks the item with a warning; one that unblocks it without is left out. */
        released?: string;
        /** Who may add a link of the relation: an actor holding one of these roles on the target item; any actor where absent. */
        by?: readonly string[];
        closes?: Readonly<{ state: string; outcome: string }>;
      }>
    >
  >;
  /** The link targets that are no item, by their type. */
  targets: Readonly<Record<string, TargetType>>;
  derived: Readonly<Record<string, Predicate>>;
  /** What holds of every item after any accepted event, by name, which is the reason an event that breaks it is refused. */
  invariants: Readonly<Record<string, Readonly<{ of: Predicate; needs: Predicate }>>>;
  facets: Readonly<
    Record<string, Readonly<{ of: string; by?: string; values?: readonly string[]; order?: string }>>
  >;
  controls: Readonly<
    Record<
      string,
      Readonly<{
        event: string;
        args?: Readonly<Record<string, string>>;
        word?: string;
        form?: string;
        command?: string;
        /** The kinds of item the card draws the control on, where it's drawn on some alone. */
        when?: Readonly<{ kind: readonly string[] }>;
      }>
    >
  >;
  special: Readonly<Record<string, Readonly<{ field?: string; reason: string }>>>;
}>;

/** The category a state is in, and a link target's status is: the schema's, no spec's name. */
export type Category = "open" | "closed";

/** A model's names, each its keys of the section that defines them. */
export type KindOf<M extends ItemShape> = keyof M["kinds"] & string;
export type PresetOf<M extends ItemShape> = keyof M["presets"] & string;
export type StateOf<M extends ItemShape> = keyof M["states"] & string;
export type OutcomeOf<M extends ItemShape> = keyof M["outcomes"] & string;
export type VerbOf<M extends ItemShape> = keyof M["events"] & string;
export type RelationOf<M extends ItemShape> = keyof M["relations"] & string;

/** A model's states in category `C`; every state, for a model whose categories aren't literal. */
export type StateIn<M extends ItemShape, C extends Category> = {
  [S in StateOf<M>]: C extends M["states"][S]["category"] ? S : never;
}[StateOf<M>];

/**
 * An actor: its class, one of the model's `actors`, alone, `user`, or with
 * the id of the one it names, `agent:main` or `external:github`.
 */
export type Actor = string;

/** A link from an item: its relation, and its target, `item:<id>` for an item or a typed id for anything else. */
export type Link<M extends ItemShape = ItemShape> = Readonly<{ rel: RelationOf<M>; to: string }>;

/** Words an accepted event kept on an item, who wrote them and in which turn, read from the event, never stored on the item. */
export type Note = Readonly<{ words: string; by: Actor; in: string }>;

/** A question's answer: the letters it picks, words, or both. */
export type Answer = Readonly<{ letters?: readonly string[]; words?: string }>;

/**
 * What a resolution carries, by its outcome's payload: an answer; text, or
 * a link's target, as a string; or an item's id. An outcome whose payload
 * is none carries none.
 */
export type Payload = Answer | string | number;

/** Why an item is closed: its outcome and payload, who closed it, in which turn, and the record it cites. */
export type Resolution<M extends ItemShape = ItemShape> = Readonly<{
  outcome: OutcomeOf<M>;
  payload?: Payload;
  by: Actor;
  in: string;
  evidence?: string;
}>;

/** One option of a question's response. */
export type ResponseOption = Readonly<{
  letter: string;
  name: string;
  consequence?: string;
  pros?: readonly string[];
  cons?: readonly string[];
}>;

/**
 * A question's response: how many options an answer picks, its options,
 * the one the raiser may assume, and the letters an edit of its options
 * retired, in the order retired, which no option takes again; the fold
 * alone sets `retired`, present where an edit retired a letter.
 */
export type Response = Readonly<{
  picks: string;
  options: readonly ResponseOption[];
  default?: string;
  retired?: readonly string[];
}>;

/** The fields the fold reads by name, or by their type, which every model's item has. */
export type CoreField =
  | "id"
  | "kind"
  | "state"
  | "resolution"
  | "links"
  | "owner"
  | "raised-by"
  | "raised-in"
  | "response";

/** A field's value, by its type in the model. */
export type FieldValue<M extends ItemShape, T> = T extends readonly (infer V)[]
  ? V
  : T extends "text" | "turn" | "actor"
    ? string
    : T extends "kind"
      ? KindOf<M>
      : T extends "preset"
        ? PresetOf<M>
        : T extends "state"
          ? StateOf<M>
          : T extends "response"
            ? Response
            : T extends "links"
              ? readonly Link<M>[]
              : T extends "id"
                ? number
                : never;

/**
 * The model's other fields, each optional, typed by its type: a preset, a
 * summary, an urgency. A model whose fields aren't literal, as the shape
 * alone gives them, types none.
 */
export type OtherFields<M extends ItemShape> = string extends keyof M["fields"]
  ? unknown
  : {
      readonly [K in Exclude<keyof M["fields"] & string, CoreField>]?: FieldValue<M, M["fields"][K]>;
    };

/** What every item has, open or closed. */
export type ItemCore<M extends ItemShape> = Readonly<{
  /** Its ordinal in the session's log, from 1. */
  id: number;
  kind: KindOf<M>;
  "raised-by": Actor;
  /** The turn it was raised in. */
  "raised-in": string;
  owner: Actor;
  /** A question's response, whose options only an event with the `options` effect changes. */
  response?: Response;
  links: readonly Link<M>[];
}> &
  OtherFields<M>;

/** An item in an open state, which has no resolution. */
export type OpenItem<M extends ItemShape = ItemShape> = ItemCore<M> &
  Readonly<{ state: StateIn<M, "open">; resolution?: never }>;

/** An item in a closed state, which has its resolution. */
export type ClosedItem<M extends ItemShape = ItemShape> = ItemCore<M> &
  Readonly<{ state: StateIn<M, "closed">; resolution: Resolution<M> }>;

/** Everything one actor owes another in a session: an item of the model, open or closed. */
export type ItemOf<M extends ItemShape = ItemShape> = OpenItem<M> | ClosedItem<M>;

/**
 * What changes an item: its verb; the item, by id, for an event on one,
 * none for one that creates it or is about the session; the actor; the turn
 * it's in; when, an ISO 8601 time, where known; its arguments, by the
 * names its verb's rule gives them and, for one that creates an item, the
 * item's fields; and the record it's read from, its provenance, such as the
 * tool call or the prompt.
 */
export type EventOf<M extends ItemShape = ItemShape> = Readonly<{
  verb: VerbOf<M>;
  item?: number;
  by: Actor;
  in: string;
  at?: string;
  args?: Readonly<Record<string, Json>>;
  evidence?: string;
}>;

/**
 * The person's words about an item, `12: words` in their own text, with
 * no verb: what they are rests on the item's kind, which the text can't
 * give, so the fold decides the event they are, an answer in words on a
 * kind whose words answer it, a note on one whose words note on it. The
 * item, by id; the actor; the turn they're in; when, where known; the
 * words; and the record they're read from.
 */
export type ItemWords = Readonly<{
  item: number;
  by: Actor;
  in: string;
  at?: string;
  words: string;
  evidence?: string;
}>;

/** A control's row, as the settings draw it: the emoji it opens on, and its label. */
export type ControlLabel = Readonly<{ emoji: string; label: string }>;

/** A node of the pane's tree, by its filter: each facet on its path from the root, by its name, with its value there. */
export type FacetFilter = Readonly<Record<string, string>>;

/**
 * The plugin's settings. defaults/config.yaml lists each with its default and
 * what it does, and gives the shape every file is checked against: each
 * setting the type of its default, unless `KINDS` in src/config/config.ts
 * names one, or `LISTS` there names a list's.
 */
export type Settings = Readonly<{
  counts: Readonly<{ turns: number; "gh-timeout-ms": number }>;
  watch: Readonly<{ "stale-after-minutes": number }>;
  keys: Readonly<{
    next: string;
    previous: string;
    submit: string;
    reassess: string;
    help: string;
  }>;
  /** Whether Submit closes the pane once nothing is left open; the facets to group the pane's items by, outermost first; and the nodes to start folded, by their filters. */
  pane: Readonly<{ "close-when-all-submitted": boolean; facets: readonly string[]; folded: readonly FacetFilter[] }>;
  notes: Readonly<{ rows: number }>;
  /**
   * The row each of the spec's controls is drawn as, by the control's name,
   * the note's also the note button's under a reply, and the row for an
   * answer in words under a question's options: the emoji it opens on and
   * its label. Then each list's actions, by the list's key and the settling
   * word each writes: its button's label, and what a Done row says the word
   * did.
   */
  actions: Readonly<{
    note: ControlLabel;
    todo: Readonly<{
      done: Readonly<{ label: string; settled: string }>;
      skip: Readonly<{ label: string; settled: string }>;
    }>;
    done: ControlLabel;
    skip: ControlLabel;
    start: ControlLabel;
    withdraw: ControlLabel;
    "hand-over": ControlLabel;
    reopen: ControlLabel;
    answer: ControlLabel;
  }>;
  /**
   * The words an item's row says: an actor's class by its name, a link's
   * relation by its name or its inverse's, a special case's clause by its
   * name, what opens the clause naming what the draft queues, what opens
   * the clause naming what the fold refused of the draft, why it refused
   * each, by the fold's reason, and what parts the pieces of a row's words.
   */
  labels: Readonly<{
    actors: Readonly<{ user: string; agent: string }>;
    relations: Readonly<{ "blocked-by": string; frees: string; supersedes: string; about: string; after: string }>;
    special: Readonly<{ "blocks-agent": string; reassessing: string }>;
    queued: string;
    refused: string;
    refusals: Readonly<{
      verb: string;
      item: string;
      state: string;
      role: string;
      condition: string;
      outcome: string;
      payload: string;
      option: string;
      edited: string;
      picks: string;
      cycle: string;
      superseded: string;
      unwatched: string;
    }>;
    separators: Readonly<{ label: string; list: string; word: string }>;
  }>;
  marks: Readonly<{
    sent: string;
    chosen: string;
    note: string;
    "settled-bar": string;
    collapsed: string;
    expanded: string;
    "tool-summary": string;
    /** What follows a link's target whose status warns, whether or not it unblocks the item. */
    warns: string;
    buttons: Readonly<{
      next: string;
      previous: string;
      submit: string;
      reassess: string;
      help: string;
      kanban: string;
    }>;
  }>;
  colors: Readonly<{
    border: string;
    "title-label": string;
    "title-background": string;
    code: string;
    hover: string;
    settled: string;
    kanban: string;
  }>;
  "roll-up": Readonly<{ "summary-width": number }>;
  lint: Readonly<{ "turn-end": boolean }>;
  "item-tool": Readonly<{ "no-turn": string }>;
}>;

/**
 * What the reply lint found in the main loop's last final response, for the
 * next prompt's context: the conversation it was found in, by
 * `conversationKey`, and the note; an empty note when there's none.
 */
export type LintNote = Readonly<{ conversation: string; text: string }>;

/**
 * An item tool call the tool answered: the call's id, which its events
 * cite, the turn it ran in, and the events it stepped, in order.
 */
export type DeclaredCall = Readonly<{ evidence: string; in: string; events: readonly EventOf[] }>;

/**
 * An item tool call as the state keeps it: the call's id, the turn it ran
 * in, and its events as JSON text, so the stored shape holds strings alone
 * and no recursive type, as an event's arguments are.
 */
export type StoredCall = Readonly<{ evidence: string; in: string; events: string }>;

/**
 * What the pane's toggles a click moved hold, each set by key: `expanded`,
 * the Done branch and the Done items opened to their full box, which start
 * collapsed; `collapsed`, the Open and Queued branches and the turn headers
 * folded, which start expanded. No move of an item between branches
 * changes them.
 */
export type Folds = Readonly<{
  expanded: readonly string[];
  collapsed: readonly string[];
}>;

/** The settings in effect, where each came from, and what was wrong with the files. */
export type Loaded = Readonly<{
  /** Null while the defaults file can't be used. */
  settings: Settings | null;
  /** One line per setting: its key, its value and the file it came from. */
  effective: readonly string[];
  /** What was wrong with a file, each naming the file; empty when nothing was. */
  problems: readonly string[];
}>;

declare module "claude-code" {
  interface PluginState {
    "coding-agent-kanban-turns": {
      folds: Shaped<Folds>;
      focused: string;
      held: string;
      draft: string;
      noting: string;
      pane: Shaped<PaneState>;
      instructed: string;
      boarded: string;
      lintNote: Shaped<LintNote>;
      declared: Shaped<readonly StoredCall[]>;
    };
  }
}
