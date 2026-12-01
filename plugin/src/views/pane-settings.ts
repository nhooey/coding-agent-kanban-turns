// The settings part of the pane's state: the settings as the newest read
// of the files to answer found them, how a read's answer replaces them,
// and a read asked for. A refresh waits on a settings read before it reads
// the transcript, so the refresh's part steps a read's answer, by the
// helpers here. No `$`, no I/O.

import type { Loaded, PaneState, Settings, SettingsState } from "../../types/index.d.ts";
import type { SettingsEvent, Stepped, Steps } from "./pane-events.ts";
import { stepBy } from "./pane-events.ts";

/** The settings in effect, or none while none has been read or the defaults file can't be used. */
export const settingsOf = (settings: SettingsState): Settings | null =>
  settings.tag === "loaded" ? settings.settings : null;

/** The settings as the files' merge gives them: the settings in effect, where each came from, and what was wrong with the files; nothing before a read has answered. */
export const loadedOf = (settings: SettingsState): Loaded =>
  settings.tag === "loaded"
    ? { settings: settings.settings, effective: settings.effective, problems: settings.warnings }
    : { settings: null, effective: [], problems: settings.tag === "broken" ? settings.problems : [] };

/** What a file was wrong with, for the pane to say: a usable file's warnings, or why the defaults file is unusable. */
export const settingsProblemsOf = (settings: SettingsState): readonly string[] => loadedOf(settings).problems;

/** The read whose answer the settings are, 0 before any has answered. */
const readOf = (settings: SettingsState): number =>
  settings.tag === "unread" ? 0 : settings.read;

/** The settings read `read` found, as the files' merge gave them, `asked` reads having been asked for. */
export const settingsFrom = (loaded: Loaded, asked: number, read: number): SettingsState =>
  loaded.settings === null
    ? { tag: "broken", asked, read, problems: loaded.problems }
    : {
        tag: "loaded",
        asked,
        read,
        settings: loaded.settings,
        effective: loaded.effective,
        warnings: loaded.problems,
      };

/** The settings once read `read` answers with `loaded`: its answer when it's newer than the read they are, an older one's dropped. */
export const settingsAfter = (settings: SettingsState, read: number, loaded: Loaded): SettingsState =>
  read > readOf(settings) && read <= settings.asked ? settingsFrom(loaded, settings.asked, read) : settings;

/** The `pane.close-when-all-submitted` setting; false while the settings can't be used. */
export const isClosedWhenAllSubmitted = (settings: SettingsState): boolean =>
  settingsOf(settings)?.pane["close-when-all-submitted"] === true;

/** The settings files asked to be read again: the next read's number, and the effect that reads them. */
export const settingsAsked = (state: PaneState): Readonly<{ state: PaneState; read: number }> => {
  const read = state.settings.asked + 1;

  return { state: { ...state, settings: { ...state.settings, asked: read } }, read };
};

/** The settings files read again for no refresh, as a tool or a command asks. */
const settingsAskedAlone = (state: PaneState): Stepped => {
  const asked = settingsAsked(state);

  return { state: asked.state, effects: [{ kind: "read-settings", read: asked.read }] };
};

/** The settings' steps, by the events they take. */
export const SETTINGS_STEPS: Steps<SettingsEvent> = {
  "settings-asked": settingsAskedAlone,
};

/** The settings' own step. */
export const stepSettings = stepBy<SettingsEvent>(SETTINGS_STEPS);
