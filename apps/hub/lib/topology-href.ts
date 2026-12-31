import { hrefOf } from "@/lib/route";
import { nameOf } from "@/lib/topology";
import type { Outside, Thing, WayIn } from "@/lib/topology";

/** Where the map goes to pick `thing`. */
export const pickHref = (thing: Thing) =>
  hrefOf({ kind: "topology", pick: nameOf(thing) });

/** Where the map goes to pick a way in, or what else stands outside every machine. */
export const wayHref = (way: Outside | WayIn) =>
  hrefOf({ kind: "topology", pick: { kind: way } });
