import { countText } from "@/lib/count";
import { databaseStanding } from "@/lib/databases";
import { countWords } from "@/lib/host";
import { t3Status } from "@/lib/machines";
import type { Graph, MachineThing, Site, Stand, Thing } from "@/lib/topology";
import type { Tile } from "@/lib/topology-boxes";
import { isT3 } from "@/lib/topology-rows";
import { deviceText, summaryOf } from "@/lib/topology-scene";
import type { Cap } from "@/lib/topology-scene";
import type { Measure } from "@/lib/topology-text";
import { KIND_LABEL, reachedText } from "@/lib/topology-words";

type Trouble = Stand["trouble"];

/** What an icon stands for: something on a machine, a machine without its box, or a person's device. */
export type Standing = "device" | "part" | "small";

const partText = (thing: Exclude<Thing, MachineThing>, { machine }: Site) => {
  if (thing.text === "Offline") {
    return null;
  }

  switch (thing.kind) {
    case "project": {
      return thing.standing.kind === "live" ? null : thing.text;
    }

    case "database": {
      return databaseStanding(thing.of) === "up" ? null : thing.text;
    }

    case "service": {
      return isT3(thing) && t3Status(machine.of).kind === "silent"
        ? "Not answering"
        : null;
    }

    case "domain": {
      return null;
    }

    default: {
      return thing satisfies never;
    }
  }
};

/** What the map says under an icon of how `thing` is now, or null where nothing is worth a word. */
export const stateText = (
  thing: Thing,
  { now, site, standing }: { now: number; site: Site; standing: Standing }
) => {
  if (thing.trouble !== null) {
    return thing.text;
  }

  if (thing.kind !== "machine") {
    return partText(thing, site);
  }

  return standing === "device" ? deviceText(thing, now) : summaryOf(site, now);
};

/** Whether `thing` is not there now, and nothing is wrong with that. */
export const isAway = ({ isUp, text, trouble }: Thing) =>
  trouble === null && !isUp && text === "Offline";

/** One line of words under an icon. */
export interface Caption extends Pick<Cap, "face" | "text"> {
  readonly tone: Trouble;
}

/** The lines under an icon that has `state` to say: that first, and as much else as it has room for. */
export const captionsOf = (
  { caps, room }: Pick<Tile, "caps" | "room">,
  states: readonly string[],
  tone: Trouble
) =>
  [
    ...states.map((text) => ({ face: "cap", text, tone }) satisfies Caption),
    ...caps.map((cap) => ({ ...cap, tone: null }) satisfies Caption),
  ].slice(0, room);

/** Whether some of the words of an icon are longer than the room they have. */
export const isClipped = (
  { isCut, width }: Pick<Tile, "isCut" | "width">,
  captions: readonly Caption[],
  measure: Measure
) => isCut || captions.some(({ face, text }) => measure(text, face) > width);

const sentences = (parts: readonly (string | null)[]) =>
  parts
    .flatMap((part) => (part === null || part === "" ? [] : [part]))
    .join(". ");

/** All that an icon says to who does not see it: its name, what it is, its words, and who reaches it. */
export const saidOf = (
  thing: Thing,
  {
    captions,
    site,
    standing,
  }: { captions: readonly Caption[]; site: Site; standing: Standing }
) =>
  sentences([
    thing.name,
    standing === "device" ? "Device" : KIND_LABEL[thing.kind],
    ...captions.map(({ text }) => text),
    reachedText(site, thing),
  ]);

/**
 * How many things on the map have trouble. Needs a look counts otherwise, by what there is to do, so
 * the map does not take its words.
 */
export const troubleText = (count: number) =>
  `${countText(count)} with trouble`;

/** What is wrong with the things that an icon for more of them hides, or null where nothing is. */
export const hiddenTrouble = (
  { things }: Pick<Graph, "things">,
  ids: readonly string[]
) => {
  const troubles = ids.flatMap((id) => things.get(id)?.trouble ?? []);

  return troubles.length === 0
    ? null
    : {
        text: troubleText(troubles.length),
        tone: troubles.includes("failed")
          ? ("failed" as const)
          : ("look" as const),
      };
};

/** What a box says at its foot of the lines that it has no room for. */
export const unseenText = (count: number) =>
  count === 0 ? null : `Pick a thing to see ${countWords(count, "more line")}`;
