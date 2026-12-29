import type { WorldChoices } from "@/world/choices";
import { TARP_IDS, TARPS } from "@/world/market/palette";
import { WORDS } from "@/world/market/words";
import { cssOf } from "@/world/town/ink";

/** Who can keep a stall. */
export const FRUITS = [
  { id: "orange", name: "Orange" },
  { id: "mangosteen", name: "Mangosteen" },
  { id: "durian", name: "Durian" },
  { id: "pineapple", name: "Pineapple" },
  { id: "melon", name: "Watermelon" },
  { id: "mango", name: "Mango" },
  { id: "coconut", name: "Young coconut" },
] as const;

export type Fruit = (typeof FRUITS)[number]["id"];

const CAST = new Map<string, Fruit>(
  Object.entries({
    agy: "pineapple",
    claude: "orange",
    codex: "mangosteen",
    devin: "melon",
    grok: "mango",
    opencode: "durian",
  } as const)
);

/** The fruit of an agent. One the hub has no name for is a young coconut. */
export const fruitOf = (app: string) => CAST.get(app) ?? "coconut";

/** Who sleeps in the way. */
export const PETS = [
  { id: "dog", name: "Dog in a shirt" },
  { id: "cat", name: "Cat" },
  { id: "hen", name: "Hen" },
  { id: "none", name: "Nobody" },
] as const;

const COLOURS = {
  blue: "Blue",
  brown: "Brown",
  green: "Green",
  lime: "Lime",
  orange: "Orange",
  sky: "Sky",
  violet: "Violet",
  yellow: "Yellow",
} satisfies Record<(typeof TARP_IDS)[number], string>;

/** What a person can pick in the night market. */
export const MARKET_CHOICES = {
  castOf: fruitOf,
  characters: FRUITS,
  colours: TARP_IDS.map((id) => ({
    id,
    css: cssOf(TARPS[id].stripe),
    name: COLOURS[id],
  })),
  machine: "stall",
  pets: PETS,
  sign: WORDS.market,
} satisfies WorldChoices;
