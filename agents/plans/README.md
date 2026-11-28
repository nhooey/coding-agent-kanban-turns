# Plans

<!-- Written by plans.py overview; edit the nodes, not this file. -->

## In progress (0)

None.

## Ready (7)

- [The pane's header row and footer stay in sight while its items scroll](open/pane-controls-stay-visible.md) `pane-controls-stay-visible`
- [One pure fold over the event log gives the session's items, and refuses an event the transition table doesn't allow](items-events-views/open/item-event-reducer.md) `item-event-reducer`, part of [Items are one type changed only by events, and every view is a pure function of them and the view state](items-events-views/open/items-events-views.md)
- [Items are one type changed only by events, and every view is a pure function of them and the view state](items-events-views/open/items-events-views.md) `items-events-views`
- [The plugin's code is one module per layer with imports one way, effects only in the hooks, and nothing kept for what came before or left unused](items-events-views-refactor/open/items-events-views-refactor.md) `items-events-views-refactor`
- [Every file and export is used, and a check fails the build on one that isn't](items-events-views-refactor/open/unused-exports-checked.md) `unused-exports-checked`, part of [The plugin's code is one module per layer with imports one way, effects only in the hooks, and nothing kept for what came before or left unused](items-events-views-refactor/open/items-events-views-refactor.md)
- [The coding-agent-kanban-turn-responses skill is retired, and no repository or session installs it](plugin-sole-source/open/kanban-skill-retired.md) `kanban-skill-retired`, part of [The plugin is the only source of the kanban turn-response protocol, and carries a skill derived from it, built deterministically](plugin-sole-source/open/plugin-sole-source.md)
- [The plugin is the only source of the kanban turn-response protocol, and carries a skill derived from it, built deterministically](plugin-sole-source/open/plugin-sole-source.md) `plugin-sole-source`

## Blocked (11)

- [A command the person is asked to run is a control that fills the prompt with it as a `!` line, so its output lands where the agent reads it, and a refused action also offers its grant](items-events-views/open/commands-run-where-the-agent-sees.md) `commands-run-where-the-agent-sees`, part of [Items are one type changed only by events, and every view is a pure function of them and the view state](items-events-views/open/items-events-views.md), waiting on `item-renderer-densities`, `item-tool-declares-events`, `pane-view-state`
- [The derived skill teaches the item model and declares events through the CLI, built from the same spec, fragments and cases](items-events-views/open/derived-skill-follows-items.md) `derived-skill-follows-items`, part of [Items are one type changed only by events, and every view is a pure function of them and the view state](items-events-views/open/items-events-views.md), waiting on `item-tool-declares-events`, `reply-refers-to-items`
- [What the harness and the trackers report, a finished shell, a subagent's end or a merged pull request, reaches the fold as observations](items-events-views/open/harness-observations-as-events.md) `harness-observations-as-events`, part of [Items are one type changed only by events, and every view is a pure function of them and the view state](items-events-views/open/items-events-views.md), waiting on `item-event-reducer`
- [One renderer draws an item as a chip, a line or a card, its marks from the spec and its controls from the transition table](items-events-views/open/item-renderer-densities.md) `item-renderer-densities`, part of [Items are one type changed only by events, and every view is a pure function of them and the view state](items-events-views/open/items-events-views.md), waiting on `item-event-reducer`
- [The agent declares items and their changes through one tool, which checks each event against the transition table and gives back the ids](items-events-views/open/item-tool-declares-events.md) `item-tool-declares-events`, part of [Items are one type changed only by events, and every view is a pure function of them and the view state](items-events-views/open/items-events-views.md), waiting on `item-event-reducer`
- [The pane is a group-by tree over facets in the order the person sets, each level one facet and each node one value, and the count line is its first level](items-events-views/open/pane-facet-tree.md) `pane-facet-tree`, part of [Items are one type changed only by events, and every view is a pure function of them and the view state](items-events-views/open/items-events-views.md), waiting on `item-renderer-densities`, `pane-view-state`, `item-tool-declares-events`
- [The view state, the facet order, the folded nodes, the draft and the focus, is part of the pane's one state, and only its step function moves it](items-events-views/open/pane-view-state.md) `pane-view-state`, part of [Items are one type changed only by events, and every view is a pure function of them and the view state](items-events-views/open/items-events-views.md), waiting on `item-event-reducer`
- [The pane draws only the items in or near its scroll window, from cached item heights](items-events-views/open/pane-windowed-render.md) `pane-windowed-render`, part of [Items are one type changed only by events, and every view is a pure function of them and the view state](items-events-views/open/items-events-views.md), waiting on `pane-facet-tree`
- [A submitted reassess closes the pane and holds every item it covers as being reassessed until its turn ends, when each comes back open or closes as withdrawn](items-events-views/open/reassess-holds-items-until-done.md) `reassess-holds-items-until-done`, part of [Items are one type changed only by events, and every view is a pure function of them and the view state](items-events-views/open/items-events-views.md), waiting on `pane-facet-tree`, `item-tool-declares-events`
- [No reader takes an item from a reply's prose, and the list readers, the settlers, the roll-up and `kanban_options` are gone](items-events-views/open/reply-prose-readers-retired.md) `reply-prose-readers-retired`, part of [Items are one type changed only by events, and every view is a pure function of them and the view state](items-events-views/open/items-events-views.md), waiting on `pane-facet-tree`, `reply-refers-to-items`, `harness-observations-as-events`, `derived-skill-follows-items`, `reassess-holds-items-until-done`, `unused-exports-checked`
- [A reply refers to items by id, each reference drawn from the events as a link to its item, and its prose restates nothing the events hold](items-events-views/open/reply-refers-to-items.md) `reply-refers-to-items`, part of [Items are one type changed only by events, and every view is a pure function of them and the view state](items-events-views/open/items-events-views.md), waiting on `item-tool-declares-events`, `item-renderer-densities`

## Proposed (5)

- [next-chunk shows the open items that free the most work, a chunk at a time, until none are open](kanban-next-chunk/open/kanban-next-chunk.md) `kanban-next-chunk`
- [The pane and the buttons under a reply draw an item's links as links that open on a click](kanban-next-chunk/open/mod-draws-item-links.md) `mod-draws-item-links`, part of [next-chunk shows the open items that free the most work, a chunk at a time, until none are open](kanban-next-chunk/open/kanban-next-chunk.md)
- [The plugin keeps every open item as state, and next-chunk and the review queue read it from there](kanban-next-chunk/open/mod-open-items-state.md) `mod-open-items-state`, part of [next-chunk shows the open items that free the most work, a chunk at a time, until none are open](kanban-next-chunk/open/kanban-next-chunk.md)
- [/next-chunk starts a run of chunks, and the plugin submits the next one when a chunk settles](kanban-next-chunk/open/next-chunk-command.md) `next-chunk-command`, part of [next-chunk shows the open items that free the most work, a chunk at a time, until none are open](kanban-next-chunk/open/kanban-next-chunk.md)
- [The chunk is picked by a pure function over the open items, what they free and what earlier chunks showed](kanban-next-chunk/open/next-chunk-pick.md) `next-chunk-pick`, part of [next-chunk shows the open items that free the most work, a chunk at a time, until none are open](kanban-next-chunk/open/kanban-next-chunk.md)

## Closed

58 in [closed/](closed/): 35 implemented, 1 rejected, 1 abandoned, 21 superseded.
