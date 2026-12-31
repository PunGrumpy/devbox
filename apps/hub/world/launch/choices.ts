import type { WorldChoices } from "@/world/choices";
import { BAY_IDS, BAYS } from "@/world/launch/palette";
import { WORDS } from "@/world/launch/words";
import { cssOf } from "@/world/town/ink";

/** Who can work on the launch site. */
export const CREW = [
  { id: "commander", name: "Commander" },
  { id: "pilot", name: "Jet pilot" },
  { id: "engineer", name: "Engineer" },
  { id: "gardener", name: "Gardener" },
  { id: "navigator", name: "Navigator" },
  { id: "diver", name: "Diver" },
  { id: "cook", name: "Cook" },
] as const;

export type Crew = (typeof CREW)[number]["id"];

const CAST = new Map<string, Crew>(
  Object.entries({
    agy: "navigator",
    claude: "commander",
    codex: "pilot",
    devin: "engineer",
    grok: "diver",
    opencode: "gardener",
  } as const)
);

/** The astronaut of an agent. One the hub has no name for is the cook. */
export const crewOf = (app: string) => CAST.get(app) ?? "cook";

/** Who lives on the launch site. */
export const PETS = [
  { id: "dog", name: "Space dog" },
  { id: "crab", name: "Crab" },
  { id: "gull", name: "Seagull" },
  { id: "none", name: "Nobody" },
] as const;

const COLOURS = {
  azure: "Azure",
  green: "Green",
  indigo: "Indigo",
  olive: "Olive",
  plum: "Plum",
  teal: "Teal",
  violet: "Violet",
  yellow: "Yellow",
} satisfies Record<(typeof BAY_IDS)[number], string>;

/** What a person can pick on the launch site. */
export const LAUNCH_CHOICES = {
  castOf: crewOf,
  characters: CREW,
  colours: BAY_IDS.map((id) => ({
    id,
    css: cssOf(BAYS[id]),
    name: COLOURS[id],
  })),
  machine: "bay",
  pets: PETS,
  sign: WORDS.site,
} satisfies WorldChoices;
