import type { WorldChoices } from "@/world/choices";
import { SUITE_IDS, SUITES } from "@/world/hq/palette";
import { WORDS } from "@/world/hq/words";
import { cssOf } from "@/world/town/ink";

/** Who can work at the headquarters. */
export const STAFF = [
  { id: "fox", name: "Fox" },
  { id: "cat", name: "Siamese cat" },
  { id: "elephant", name: "Elephant" },
  { id: "rabbit", name: "Rabbit" },
  { id: "owl", name: "Owl" },
  { id: "capybara", name: "Capybara" },
  { id: "dog", name: "Dog" },
] as const;

export type Staff = (typeof STAFF)[number]["id"];

const CAST = new Map<string, Staff>(
  Object.entries({
    agy: "owl",
    claude: "fox",
    codex: "cat",
    devin: "capybara",
    grok: "elephant",
    opencode: "rabbit",
  } as const)
);

/** The animal of an agent. One the hub has no name for is a dog. */
export const staffOf = (app: string) => CAST.get(app) ?? "dog";

/** Who lives at the headquarters. */
export const PETS = [
  { id: "cat", name: "Office cat" },
  { id: "dog", name: "Street dog" },
  { id: "lizard", name: "Water monitor" },
  { id: "none", name: "Nobody" },
] as const;

const COLOURS = {
  copper: "Copper",
  lagoon: "Lagoon",
  leaf: "Leaf",
  marigold: "Marigold",
  mint: "Mint",
  navy: "Navy",
  sky: "Sky",
  violet: "Violet",
} satisfies Record<(typeof SUITE_IDS)[number], string>;

/** What a person can pick at the headquarters. */
export const HQ_CHOICES = {
  castOf: staffOf,
  characters: STAFF,
  colours: SUITE_IDS.map((id) => ({
    id,
    css: cssOf(SUITES[id]),
    name: COLOURS[id],
  })),
  machine: "corner",
  pets: PETS,
  sign: WORDS.house,
} satisfies WorldChoices;
