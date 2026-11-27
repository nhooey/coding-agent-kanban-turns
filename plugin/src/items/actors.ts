// Who an event's actor is to an item: an actor is a class the model names,
// alone, `user`, or with the id of the one it names after a colon,
// `agent:main`; and the roles it holds on an item, which the event's
// guards read.

import { ROLE } from "../protocol/item-model.ts";
import type { ItemShape } from "../../types/index.d.ts";

/** What parts an actor from the id it names. */
const SEPARATOR = ":";

/** An actor's class: the part before its colon, or the whole of a bare class. */
export const classOf = (actor: string): string => actor.split(SEPARATOR)[0] ?? actor;

/** Whether a value is an actor of the model: one of its classes, alone or with a nonempty id after one colon. */
export const isActor = (model: ItemShape, value: unknown): value is string => {
  const parts = typeof value === "string" ? value.split(SEPARATOR) : [];

  return (
    parts.length >= 1 &&
    parts.length <= 2 &&
    model.actors.includes(parts[0] ?? "") &&
    parts.every((part) => part !== "")
  );
};

/** Whether an actor is the one `named` names: the same, or `named` its class alone, which names any actor of it. */
export const isNamed = (named: string, actor: string): boolean =>
  named === actor || named === classOf(actor);

/** What an item is to an actor: who owns it and who raised it. */
type Holder = Readonly<{ owner: string; "raised-by": string }>;

/**
 * The roles an actor holds on an item: any actor's; the owner's where the
 * item's owner names it, a bare class naming any actor of it; the
 * raiser's where the actor is the one that raised the item, exactly, and
 * no other of its class; and the user's where its class is the person's. The observer's role, an actor whose watch on a link target
 * reports, has no source among an event's fields, so no actor holds it.
 */
export const rolesOf = (model: ItemShape, item: Holder, actor: string): readonly string[] => [
  ROLE.any,
  ...(isNamed(item.owner, actor) ? [ROLE.owner] : []),
  ...(item["raised-by"] === actor ? [ROLE.raiser] : []),
  ...(classOf(actor) === model.person ? [ROLE.user] : []),
];

/** The roles an actor holds on the session, which no item's owner or raiser is: any actor's, and the user's where it's the person. */
export const sessionRolesOf = (model: ItemShape, actor: string): readonly string[] => [
  ROLE.any,
  ...(classOf(actor) === model.person ? [ROLE.user] : []),
];
