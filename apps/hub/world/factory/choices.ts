import type { WorldChoices } from "@/world/choices";
import { PAINT_IDS, PAINTS } from "@/world/factory/palette";
import { WORDS } from "@/world/factory/words";
import { cssOf } from "@/world/town/ink";

/** Who can work in the factory, each known by what it wears on its head. */
export const CREW = [
  { id: "hat", name: "Hard hat" },
  { id: "goggles", name: "Goggles" },
  { id: "scarf", name: "Headscarf" },
  { id: "muffs", name: "Ear muffs" },
  { id: "cap", name: "Flat cap" },
  { id: "welder", name: "Welder" },
  { id: "beard", name: "Beard" },
] as const;

export type Crew = (typeof CREW)[number]["id"];

const CAST = new Map<string, Crew>(
  Object.entries({
    agy: "muffs",
    claude: "hat",
    codex: "goggles",
    devin: "cap",
    grok: "welder",
    opencode: "scarf",
  } as const)
);

/** Who an agent is in the factory. One the hub has no name for has a beard. */
export const crewOf = (app: string) => CAST.get(app) ?? "beard";

/** Who lives in the factory. */
export const PETS = [
  { id: "cat", name: "Works cat" },
  { id: "dog", name: "Sausage dog" },
  { id: "goose", name: "Goose" },
  { id: "none", name: "Nobody" },
] as const;

const COLOURS = {
  bottle: "Bottle green",
  brick: "Clay",
  cobalt: "Cobalt",
  ink: "Ink",
  moss: "Moss",
  plum: "Plum",
  sea: "Sea",
  straw: "Straw",
} satisfies Record<(typeof PAINT_IDS)[number], string>;

/** What a person can pick in the factory. */
export const FACTORY_CHOICES = {
  castOf: crewOf,
  characters: CREW,
  colours: PAINT_IDS.map((id) => ({
    id,
    css: cssOf(PAINTS[id]),
    name: COLOURS[id],
  })),
  machine: "cell",
  pets: PETS,
  sign: WORDS.house,
} satisfies WorldChoices;
