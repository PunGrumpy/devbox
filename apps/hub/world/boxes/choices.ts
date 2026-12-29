import { BOARD_IDS, BOARDS } from "@/world/boxes/palette";
import { WORDS } from "@/world/boxes/words";
import type { WorldChoices } from "@/world/choices";
import { cssOf } from "@/world/town/ink";

/** Who can work in a box: another box. */
export const PACKS = [
  { id: "parcel", name: "Parcel" },
  { id: "milk", name: "Milk carton" },
  { id: "gift", name: "Gift box" },
  { id: "popcorn", name: "Popcorn tub" },
  { id: "juice", name: "Juice box" },
  { id: "noodles", name: "Noodle box" },
  { id: "shoes", name: "Shoe box" },
] as const;

export type Pack = (typeof PACKS)[number]["id"];

const CAST = new Map<string, Pack>(
  Object.entries({
    agy: "popcorn",
    claude: "parcel",
    codex: "milk",
    devin: "juice",
    grok: "noodles",
    opencode: "gift",
  } as const)
);

/** The box of an agent. One the hub has no name for is a shoe box. */
export const packOf = (app: string) => CAST.get(app) ?? "shoes";

/** Who found a place of its own. */
export const PETS = [
  { id: "cat", name: "Cat in a box" },
  { id: "duck", name: "Rubber duck" },
  { id: "mouse", name: "Mouse" },
  { id: "none", name: "Nobody" },
] as const;

const COLOURS = {
  blue: "Blue",
  green: "Green",
  kraft: "Brown",
  slate: "Slate",
  teal: "Teal",
  violet: "Violet",
  white: "White",
  yellow: "Yellow",
} satisfies Record<(typeof BOARD_IDS)[number], string>;

/** What a person can pick in Box works. */
export const BOXES_CHOICES = {
  castOf: packOf,
  characters: PACKS,
  colours: BOARD_IDS.map((id) => ({
    id,
    css: cssOf(BOARDS[id].wall),
    name: COLOURS[id],
  })),
  machine: "box",
  pets: PETS,
  sign: WORDS.works,
} satisfies WorldChoices;
