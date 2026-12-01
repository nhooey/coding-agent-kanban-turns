// A reply's drawing. In place of each of a reply's lists found intact go
// its items' boxes, as item-box.tsx draws them; a list not found intact is
// drawn as written, its summaries links that open the pane at their items,
// and its boxes go under the whole reply.

import type { MatchedHook } from "claude-code";

import { listedItemsOf } from "../src/items/raised.ts";
import { replyDrawing } from "../src/views/links.ts";
import { settingsOf } from "../src/views/pane-settings.ts";
import { shownOf } from "../src/views/pane-submit.ts";
import { itemBoxes } from "./item-box.tsx";
import { showItem } from "./presses.ts";
import { readDraft, readPane } from "./state.ts";
import type { ListedItem } from "../types/index.d.ts";

/**
 * A reply's items, every list by one rule, `replyDrawing`'s: the raised
 * items its summary lines under their list's header name, each list
 * found intact drawn as its
 * items' boxes in its place, the text round the lists kept; a list not
 * found intact drawn as written, its summaries links that open the pane
 * at their items, and its boxes under the whole reply, after any text
 * that follows a list cut out, in the spec's list order. Without
 * settings, no list is cut, and no boxes are drawn.
 */
export const replyDrawn: MatchedHook<"ui.render", { readonly component: "AssistantMessage" }> = async ($, e, next) => {
  const state = await readPane($);
  const r = shownOf(state);
  const s = settingsOf(state.settings);
  const drawing = replyDrawing(e.props.text, listedItemsOf(r), s !== null);

  if (drawing === undefined) {
    return next(e);
  }

  const elements = $.ui.resolve(e);
  const { Box, Markdown } = elements;
  const text = await readDraft($);
  const boxesOf = (list: string, items: readonly ListedItem[]) =>
    s === null
      ? null
      : itemBoxes($, elements, s, r, items, {
          key: `kanban-items-${list}`,
          text,
          isPane: false,
          noting: "",
        });

  return (
    <Box flexDirection="column">
      {drawing.parts.map((part) =>
        part.kind === "list" ? (
          boxesOf(part.list, part.items)
        ) : (
          // Only the links `hrefs` names are the plugin's to press; with
          // none, every link keeps the engine's own behaviour.
          <Markdown
            key={`kanban-${part.key}`}
            text={part.text}
            pressableLinks={drawing.hrefs}
            onLinkPress={(link) => showItem($, link.href)}
          />
        ),
      )}
    </Box>
  );
};
