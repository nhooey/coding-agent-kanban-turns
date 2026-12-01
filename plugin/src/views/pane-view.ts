// The view part of the pane's state: what only the person moves, which
// the pane draws from and no read of the transcript changes. Its focus:
// whether the keys panel is open, which its button toggles and any close
// of the pane closes. No `$`, no I/O.

import type { PaneState, ViewState } from "../../types/index.d.ts";
import type { Stepped, Steps, ViewEvent } from "./pane-events.ts";
import { stepBy } from "./pane-events.ts";
import { keysToggled } from "./view.ts";

/** The view before the person has moved it: the keys panel closed. */
export const NO_VIEW: ViewState = { focus: { keysOpen: false } };

/** `state` with its view's focus as `change` makes it, asking nothing of the hooks. */
const withFocus = (state: PaneState, change: (focus: ViewState["focus"]) => ViewState["focus"]): Stepped => ({
  state: { ...state, view: { ...state.view, focus: change(state.view.focus) } },
  effects: [],
});

/** The view's steps, by the events they take. */
export const VIEW_STEPS: Steps<ViewEvent> = {
  "keys-toggled": (state) => withFocus(state, (focus) => ({ ...focus, keysOpen: keysToggled(focus.keysOpen) })),
  "pane-closed": (state) => withFocus(state, (focus) => ({ ...focus, keysOpen: false })),
};

/** The view's own step. */
export const stepView = stepBy<ViewEvent>(VIEW_STEPS);
