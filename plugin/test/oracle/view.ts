// The differential test's oracle for the pane's view: the handlers that
// wrote the view's atoms in plugin/hooks/, written out whole, the rule
// each applied among them, with the engine's `$` swapped for a fake that
// keeps the atoms in a record.

/** The view's atoms, as the hooks kept them. */
export type OldAtoms = {
  isKeysOpen: boolean;
  noting: string;
  focused: string;
  held: string;
};

/** The fake engine: the atoms alone, which the view's handlers read and write. */
export type OldView = { atoms: OldAtoms };

export const oldView = (): OldView => ({
  atoms: { isKeysOpen: false, noting: "", focused: "", held: "" },
});

const update = async <K extends keyof OldAtoms>(
  $: OldView,
  key: K,
  change: (value: OldAtoms[K]) => OldAtoms[K],
): Promise<OldAtoms[K]> => {
  $.atoms[key] = change($.atoms[key]);

  return $.atoms[key];
};

/** `? Keys`: the keys panel opened, or closed again, as presses.ts's `toggleKeys` was, with view.ts's `keysToggled`. */
export const toggleKeys = ($: OldView): Promise<boolean> => update($, "isKeysOpen", (isOpen) => !isOpen);

/**
 * `ui.close`, as pane.tsx's `paneClosed` was: a close of the pane, which
 * `isPane` says it is, its notes field no longer waiting for the focus,
 * its ring on nothing, no item held, and its keys panel closed; a close
 * of anything else changes nothing.
 */
export const paneClosed = async ($: OldView, isPane: boolean): Promise<void> => {
  if (isPane) {
    await update($, "noting", () => "");
    await update($, "focused", () => "");
    await update($, "held", () => "");
    await update($, "isKeysOpen", () => false);
  }
};
