// The refresh part of the pane's state: a refresh asked for, its settings
// read then its transcript read, each answer stepped only while it's newer
// than what the pane shows; the raised items and the count line the turns
// leave open; the reads of the pull requests' statuses the pane keeps for
// each conversation; and the items looked at. No `$`, no I/O.

import type {
  KnownRead,
  Loaded,
  PaneState,
  Reading,
  Refresh,
  Settings,
  SettingsState,
  StatusRead,
  Turn,
} from "../../types/index.d.ts";
import { mergedRefs } from "../artefacts/pull-requests.ts";
import { groupedBy } from "../items/grouped.ts";
import { openTodoIn } from "../items/listed.ts";
import { countLine, factsOf, openIn, pullRequestsToAsk } from "../items/outstanding.ts";
import { forSession, refreshed, seen, unread, unseen, withItems, withoutRead } from "../items/raised.ts";
import { readPlace, statusesOf, unreadText } from "../items/statuses.ts";
import { isFinal, undoes } from "../protocol/targets.ts";
import { SPEC } from "../protocol/spec.ts";
import type { Effect, Event, RefreshEvent, Stepped, Steps } from "./pane-events.ts";
import { stepBy } from "./pane-events.ts";
import { settingsAfter, settingsAsked, settingsOf, settingsProblemsOf } from "./pane-settings.ts";

/**
 * A refresh asked for: the next number reads the settings files, then the
 * transcript, beside any read still out, holding the answers Submit holds
 * now to take out once it has read them when it `releases`, as a turn's
 * end does.
 */
const refreshAsked = (state: PaneState, releases: boolean): Stepped => {
  const refresh = state.refresh.asked + 1;
  const asked = settingsAsked(state);

  return {
    state: {
      ...asked.state,
      refresh: {
        ...state.refresh,
        asked: refresh,
        reads: [
          ...state.refresh.reads,
          {
            refresh,
            releases: releases ? state.sent : [],
            on: { at: "settings", read: asked.read },
          },
        ],
      },
    },
    effects: [{ kind: "read-settings", read: asked.read }],
  };
};

/** The refresh once read `reading` has answered, or been dropped: nothing waits on it. */
const withoutReading = (refresh: Refresh, reading: Reading): Refresh => ({
  ...refresh,
  reads: refresh.reads.filter((r) => r !== reading),
});

/** Whether `reading` waits on settings read `read`. */
const waitsOn = (reading: Reading, read: number): boolean =>
  reading.on.at === "settings" && reading.on.read === read;

/**
 * Whether `reading`, its settings read answered, goes on to read the
 * transcript: while the settings, the newest read's, are usable, or, while
 * they aren't, when it holds answers to let go of, so whether a turn's end
 * lets go of them hangs on whether it read the transcript alone, not on
 * which settings read answered first.
 */
const readsOn = (reading: Reading, settings: SettingsState): boolean =>
  settings.tag === "loaded" || reading.releases.length > 0;

/**
 * A settings read answered. Its answer replaces the settings when it's
 * newer than the read they are; an older one's is dropped. A refresh that
 * waited on it then reads the transcript, as `readsOn` says; one that
 * doesn't reads nothing, and says what was wrong with the settings when
 * it's newer than the refresh shown.
 */
const settingsRead = (state: PaneState, read: number, loaded: Loaded): Stepped => {
  const settings = settingsAfter(state.settings, read, loaded);
  const waiting = state.refresh.reads.filter((r) => waitsOn(r, read));
  const isSaid = waiting.some(
    (r) => !readsOn(r, settings) && r.refresh > state.refresh.shown,
  );

  return {
    state: {
      ...state,
      settings,
      refresh: {
        ...state.refresh,
        reads: state.refresh.reads.flatMap((r): readonly Reading[] =>
          !waitsOn(r, read) ? [r] : readsOn(r, settings) ? [{ ...r, on: { at: "transcript" } }] : [],
        ),
      },
      raised: isSaid ? unread(state.raised, "", settingsProblemsOf(settings)) : state.raised,
    },
    effects: waiting
      .filter((r) => readsOn(r, settings))
      .map((r): Effect => ({ kind: "read-transcript", refresh: r.refresh })),
  };
};

/** A settings read whose answer couldn't be stepped: no refresh waits on it, and nothing else changes. */
const settingsDropped = (state: PaneState, read: number): PaneState => ({
  ...state,
  refresh: {
    ...state.refresh,
    reads: state.refresh.reads.filter((r) => !waitsOn(r, read)),
  },
});

/**
 * The count line and the raised items from what the turns leave open,
 * given the pull requests known merged among the turns, as `mergedOf`
 * gives them: open items, the Decide items the
 * `kanban_options` calls raised and the Todo items the replies' own lists
 * print, join the raised ones, raised ones no longer open settle, each as
 * its list's reading says, and the github target's status reader is asked
 * the status of the Review items' pull requests not yet known merged,
 * the pane and the count line drawn without waiting for it. With none to
 * ask, nothing is left unread.
 */
const settled = (
  state: PaneState,
  refresh: number,
  turns: readonly Turn[],
  { counts }: Settings,
  settingsProblems: readonly string[],
): Stepped => {
  const known = mergedOf(state, turns);
  const facts = factsOf(turns);
  const open = openIn(facts, counts.turns, known);
  const todo = openTodoIn(facts);
  const refs = pullRequestsToAsk(turns, counts.turns, known);

  return {
    state: {
      ...state,
      counts: open.counts,
      unread: refs.length === 0 ? "" : state.unread,
      raised: refreshed(
        state.raised,
        [...open.items, ...todo.items],
        [...open.settlements, ...todo.settlements],
        settingsProblems,
        turns.map((turn) => turn.id),
      ),
    },
    effects:
      refs.length === 0
        ? []
        : [
            {
              kind: "ask-statuses",
              refs,
              timeoutMs: counts["gh-timeout-ms"],
              asked: { refresh, turns, window: counts.turns },
            },
          ],
  };
};

/**
 * A refresh's transcript read answered. A read that read the transcript
 * takes out the answers Submit held when it was asked, whatever else
 * happens to it, and its result replaces what the items and the count line
 * show when it's newer than the read they show, drawn with the settings as
 * they are now; an older one's is dropped. A read that couldn't read the
 * transcript, or that answers while the settings can't be used, settles
 * nothing and shows no read, so an older read that did still lands after
 * it; it says why only when it's newer than the read shown. An answer to
 * no read waiting on the transcript is dropped whole.
 */
const transcriptRead = (
  state: PaneState,
  event: Extract<RefreshEvent, { type: "transcript-read" }>,
): Stepped => {
  const reading = state.refresh.reads.find(
    (r) => r.refresh === event.refresh && r.on.at === "transcript",
  );

  if (reading === undefined) {
    return { state, effects: [] };
  }
  const after: PaneState = {
    ...state,
    sent:
      "turns" in event.found
        ? withoutRead(state.sent, reading.releases)
        : state.sent,
    refresh: withoutReading(state.refresh, reading),
  };
  const settings = settingsOf(state.settings);
  const settingsProblems = settingsProblemsOf(state.settings);

  return event.refresh <= state.refresh.shown
    ? { state: after, effects: [] }
    : "turns" in event.found && settings !== null
      ? settled(
          { ...after, refresh: { ...after.refresh, shown: event.refresh } },
          event.refresh,
          event.found.turns,
          settings,
          settingsProblems,
        )
      : {
          state: {
            ...after,
            raised: unread(
              after.raised,
              "problem" in event.found ? event.found.problem : "",
              settingsProblems,
            ),
          },
          effects: [],
        };
};

/** A transcript read whose answer couldn't be stepped: nothing waits on it, and nothing else changes; a refresh still waiting on its settings read isn't one. */
const readDropped = (state: PaneState, refresh: number): PaneState => {
  const reading = state.refresh.reads.find(
    (r) => r.refresh === refresh && r.on.at === "transcript",
  );

  return reading === undefined
    ? state
    : { ...state, refresh: withoutReading(state.refresh, reading) };
};

/**
 * What a read's answer that fails to step drops in its place, so no
 * refresh waits on it: a transcript read's, its refresh; a settings read's,
 * that read. None for any other event.
 */
export const droppedOf = (event: Event): Event | undefined =>
  event.type === "transcript-read"
    ? { type: "read-dropped", refresh: event.refresh }
    : event.type === "settings-read"
      ? { type: "settings-dropped", read: event.read }
      : undefined;

/** Whether a kept read stands in the turns given: the turn its stamp names, else its own, among them; or no turn at all. */
const standsIn = (read: KnownRead, turns: ReadonlySet<string>): boolean => {
  const turn = read.stood?.in ?? read.in;

  return turn === undefined || turns.has(turn);
};

/**
 * The pull requests the pane knows merged among `turns`, as
 * `owner/repo#N`: those whose kept read stands in them. A read kept from
 * another conversation, after a clear or a resume, stands in none of its
 * turns, so its pull request is asked about again.
 */
export const mergedOf = (state: PaneState, turns: readonly Turn[]): ReadonlySet<string> => {
  const ids = new Set(turns.map((turn) => turn.id));

  return new Set(mergedRefs(SPEC.item, state.merged.filter((read) => standsIn(read, ids))));
};

/**
 * The reads the pane keeps for the fold, of each target and conversation:
 * a merge's, another final status's, and an open status's, the latest an
 * undone final read can't stand before.
 */
export type Kept = Readonly<{ merged: readonly KnownRead[]; closed: readonly KnownRead[]; opened: readonly KnownRead[] }>;

/** The reads kept of one target in one conversation: at most one of each. */
type KeptHere = Readonly<{ merged?: KnownRead; closed?: KnownRead; opened?: KnownRead }>;

/** Whether a read found its pull request merged, by the word `gh` gave. */
const isMerge = (read: KnownRead): boolean => mergedRefs(SPEC.item, [read]).length > 0;

/** Whether `read` was read earlier than `kept`, as their stamps place them; not where either has no place, nor at the same place, where the later answer is the later read. */
const isEarlier = (read: KnownRead, kept: KnownRead, places: ReadonlyMap<string, number>): boolean => {
  const one = readPlace(read, places);
  const other = readPlace(kept, places);

  return one !== undefined && other !== undefined && (one[0] < other[0] || (one[0] === other[0] && one[1] < other[1]));
};

/** Of a kept read and one found, the one stamped earlier, the kept one where neither is; the found one where none is kept. */
const earlier = (kept: KnownRead | undefined, found: KnownRead, places: ReadonlyMap<string, number>): KnownRead =>
  kept === undefined || isEarlier(found, kept, places) ? found : kept;

/** The kept reads with only those given, each left out where undefined. */
const keptOnly = (kept: KeptHere): KeptHere =>
  Object.fromEntries(Object.entries(kept).filter(([, read]) => read !== undefined)) as KeptHere;

/**
 * What the pane keeps of a target in the conversation of the turns
 * `over`, its turns' ids in order, once `found` is read of it there, so
 * the fold of the read it passes gives what the fold of every read in the
 * order their stamps place them gives:
 * - a kept merge stays, as a merge never reopens, the one stamped earlier
 *   where a merge is read again;
 * - else a merge found is kept as the merge;
 * - another final status found, such as a closed pull request's, is kept
 *   as the target's closed read, the earlier stamped where it reads the
 *   status kept already, so a status read again keeps its first read and
 *   its place; unless the open read kept is stamped after it and undoes it,
 *   by the spec's `undone-by`, as a slow answer to an earlier ask is;
 * - an open status found is kept where it's stamped no earlier than the
 *   open one kept, and lets go of the closed read where it undoes it and is
 *   stamped no earlier than it, so a second close is a status new to the
 *   target; one stamped before the closed one, as a slow answer to an
 *   earlier ask is, lets go of nothing.
 * Nothing found keeps what was kept.
 */
const keptHere = (kept: KeptHere, found: KnownRead | undefined, places: ReadonlyMap<string, number>): KeptHere => {
  const { merged, closed, opened } = kept;

  return found === undefined
    ? kept
    : merged !== undefined
      ? { merged: isMerge(found) ? earlier(merged, found, places) : merged }
      : isMerge(found)
        ? { merged: found }
        : isFinal(SPEC.item, found.target, found.status)
          ? opened !== undefined && isEarlier(found, opened, places) && undoes(SPEC.item, found.target, opened.status, found.status)
            ? kept
            : keptOnly({ closed: closed !== undefined && closed.status === found.status ? earlier(closed, found, places) : found, opened })
          : keptOnly({
              closed:
                closed !== undefined && (isEarlier(found, closed, places) || !undoes(SPEC.item, found.target, found.status, closed.status))
                  ? closed
                  : undefined,
              opened: opened !== undefined && isEarlier(found, opened, places) ? opened : found,
            });
};

/**
 * The reads kept of a target, once `found` is read of it over the turns
 * `over`: those kept in another conversation, which stand in none of the
 * turns, as they were, beside what `keptHere` keeps of this one.
 */
const keptOf = (kept: Kept, found: KnownRead | undefined, turns: ReadonlySet<string>, places: ReadonlyMap<string, number>): Kept => {
  const here = keptHere(
    keptOnly({
      merged: kept.merged.find((read) => standsIn(read, turns)),
      closed: kept.closed.find((read) => standsIn(read, turns)),
      opened: kept.opened.find((read) => standsIn(read, turns)),
    }),
    found,
    places,
  );
  const elsewhere = (reads: readonly KnownRead[]) => reads.filter((read) => !standsIn(read, turns));

  return {
    merged: [...elsewhere(kept.merged), ...(here.merged === undefined ? [] : [here.merged])],
    closed: [...elsewhere(kept.closed), ...(here.closed === undefined ? [] : [here.closed])],
    opened: [...elsewhere(kept.opened), ...(here.opened === undefined ? [] : [here.opened])],
  };
};

/**
 * The reads kept, once `reads` were read over the turns `over`, as
 * `keptOf` gives each target's: the kept targets' in the order they were
 * first kept, then those found. A read kept in a conversation stays while
 * the pane's state does, as that conversation may be resumed, so at most
 * one merge, one other final status and one open status are kept of each
 * target for each conversation that read it.
 */
export const withKept = (kept: Kept, reads: readonly StatusRead[], over: readonly string[]): Kept => {
  const turns = new Set(over);
  const places = new Map(over.map((id, place) => [id, place] as const));
  const found = statusesOf(SPEC.item, reads, over).known;
  const merged = groupedBy(kept.merged.map((read) => [read.target, read] as const));
  const closed = groupedBy(kept.closed.map((read) => [read.target, read] as const));
  const opened = groupedBy(kept.opened.map((read) => [read.target, read] as const));
  const targets = [...new Set([...kept.merged, ...kept.closed, ...kept.opened].map((read) => read.target).concat([...found.keys()]))];
  const each = targets.map((target) =>
    keptOf({ merged: merged.get(target) ?? [], closed: closed.get(target) ?? [], opened: opened.get(target) ?? [] }, found.get(target), turns, places),
  );

  return { merged: each.flatMap((one) => one.merged), closed: each.flatMap((one) => one.closed), opened: each.flatMap((one) => one.opened) };
};

/**
 * The reads the fold takes over the turns `over`, as the pane's facet
 * tree passes them to `foldStatuses` from the state after the refresh's
 * `statuses-found` step: of each target kept in that conversation, its
 * merge, else its closed read, else its open read, each with its first
 * stamp, a closed read being stamped no earlier than the open one kept;
 * and those of `reads` of a target it keeps none of. A read kept in
 * another conversation, which the fold would drop, its stamp naming no
 * turn the log holds, isn't passed, as the fold takes one read of each
 * target.
 */
export const foldedReads = (state: PaneState, reads: readonly StatusRead[], over: readonly string[]): readonly StatusRead[] => {
  const turns = new Set(over);
  const here = [...state.merged, ...state.closed, ...state.opened]
    .filter((read) => standsIn(read, turns))
    .filter((read, n, all) => all.findIndex((other) => other.target === read.target) === n);
  const kept = new Set(here.map((read) => read.target));

  return [...here, ...reads.filter((read) => !kept.has(read.target))];
};

/**
 * The github target's status reader answered: the reads join the kept
 * ones as `withKept` gives, in the conversation of the turns the ask read,
 * however late the answer, a merge never reopening, and, for a refresh's
 * ask, redraw the count line from that refresh's turns while no later
 * refresh has been asked for; one that has reads the statuses itself. The
 * count line settles on a merge alone: a pull request found closed is
 * kept for the fold alone, and, as one found open, is asked about again at
 * the next refresh. A status that couldn't be read settles nothing, and
 * the pane says why, for the outstanding tool's ask or the newest
 * refresh's, with what the reader said once of the whole call, `said`,
 * after. The raised items don't hang on the statuses, so they stay. No
 * reads change nothing.
 */
const statusesFound = (state: PaneState, event: Extract<RefreshEvent, { type: "statuses-found" }>): Stepped => {
  const { reads, asked, said } = event;
  const kept = withKept(state, reads, event.over);
  const newest = asked === undefined || asked.refresh === state.refresh.asked;
  const unreadNow = [unreadText(statusesOf(SPEC.item, reads).unread), said ?? ""].filter((text) => text !== "").join(" ");

  return reads.length === 0
    ? { state, effects: [] }
    : {
        state: {
          ...state,
          ...kept,
          unread: newest ? unreadNow : state.unread,
          counts:
            asked !== undefined && newest
              ? countLine(asked.turns, asked.window, mergedOf({ ...state, ...kept }, asked.turns))
              : state.counts,
        },
        effects: [],
      };
};

/** A session's start or a turn's end looked at the items: the pane opens at its top, the newest turn, when an item is open that it hasn't been opened over. */
const announced = (state: PaneState): Stepped => ({
  state: { ...state, raised: seen(state.raised) },
  effects:
    unseen(state.raised).length > 0
      ? [{ kind: "open-pane" }, { kind: "reveal", to: "start" }]
      : [],
});

/**
 * Another session joined: its items, and the answers held for them, are
 * gone, and a read still out read that session's transcript: the reads
 * asked so far count as shown, so each is dropped as it answers.
 */
const sessionJoined = (state: PaneState, session: string): PaneState =>
  state.raised.session === session
    ? state
    : {
        ...state,
        raised: forSession(state.raised, session),
        sent: [],
        refresh: { ...state.refresh, shown: state.refresh.asked },
      };

/** The refresh's steps, by the events they take. */
export const REFRESH_STEPS: Steps<RefreshEvent> = {
  "session-joined": (state, event) => ({ state: sessionJoined(state, event.session), effects: [] }),
  "items-drawn": (state, event) => ({ state: { ...state, raised: withItems(state.raised, event.items) }, effects: [] }),
  "refresh-asked": (state, event) => refreshAsked(state, event.releases),
  "settings-read": (state, event) => settingsRead(state, event.read, event.loaded),
  "settings-dropped": (state, event) => ({ state: settingsDropped(state, event.read), effects: [] }),
  "transcript-read": transcriptRead,
  "read-dropped": (state, event) => ({ state: readDropped(state, event.refresh), effects: [] }),
  "statuses-found": statusesFound,
  announced,
  seen: (state) => ({ state: { ...state, raised: seen(state.raised) }, effects: [] }),
};

/** The refresh's own step. */
export const stepRefresh = stepBy<RefreshEvent>(REFRESH_STEPS);
