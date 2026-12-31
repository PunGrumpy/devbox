import type { WorldChoices } from "@/world/choices";
import { PLATE_IDS, PLATES } from "@/world/kitchen/palette";
import { WORDS } from "@/world/kitchen/words";
import { cssOf } from "@/world/town/ink";

/** Who can cook in the restaurant. */
export const CREW = [
  { id: "mushroom", name: "Mushroom" },
  { id: "egg", name: "Egg" },
  { id: "garlic", name: "Garlic" },
  { id: "lime", name: "Lime" },
  { id: "corn", name: "Baby corn" },
  { id: "shallot", name: "Shallot" },
  { id: "chilli", name: "Green chilli" },
] as const;

export type Crew = (typeof CREW)[number]["id"];

const CAST = new Map<string, Crew>(
  Object.entries({
    agy: "corn",
    claude: "mushroom",
    codex: "egg",
    devin: "shallot",
    grok: "chilli",
    opencode: "lime",
  } as const)
);

/** The cook of an agent. One the hub has no name for is the garlic. */
export const crewOf = (app: string) => CAST.get(app) ?? "garlic";

/** Who lives in the restaurant. */
export const PETS = [
  { id: "dog", name: "Street dog" },
  { id: "cat", name: "Cat" },
  { id: "gecko", name: "Gecko" },
  { id: "none", name: "Nobody" },
] as const;

const COLOURS = {
  bottle: "Bottle green",
  cobalt: "Cobalt",
  indigo: "Indigo",
  moss: "Moss",
  plum: "Plum",
  sea: "Sea",
  tamarind: "Tamarind",
  turmeric: "Turmeric",
} satisfies Record<(typeof PLATE_IDS)[number], string>;

/** What a person can pick in the restaurant. */
export const KITCHEN_CHOICES = {
  castOf: crewOf,
  characters: CREW,
  colours: PLATE_IDS.map((id) => ({
    id,
    css: cssOf(PLATES[id]),
    name: COLOURS[id],
  })),
  machine: "stove",
  pets: PETS,
  sign: WORDS.site,
} satisfies WorldChoices;
