import { z } from "zod";

/** The worlds a person can have the Factory drawn as. The first is what a new person sees. */
export const WORLDS = ["hq", "market", "boxes"] as const;

export type WorldId = (typeof WORLDS)[number];

const LIGHTS = ["page", "clock", "day", "night"] as const;
const PACES = ["lively", "calm"] as const;

/** The most letters that fit on the sign of a world. */
export const LONGEST_SIGN = 24;

const MOST_UNITS = 160;
const LETTERS = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/**
 * `text` as far as the sign of a world has room for it. A letter counts as one however many marks are on
 * it, as Thai has them.
 */
export const cutSign = (text: string) => {
  let cut = "";
  let count = 0;

  for (const { segment } of LETTERS.segment(text.replaceAll(/\s+/gu, " "))) {
    if (count === LONGEST_SIGN || cut.length + segment.length > MOST_UNITS) {
      break;
    }

    cut += segment;
    count += 1;
  }

  return cut;
};

/** How many letters `text` has, counted as `cutSign` counts them. */
export const countSign = (text: string) => [...LETTERS.segment(text)].length;

const names = z.record(z.string(), z.string());

const choicesSchema = z.object({
  cast: names.catch({}),
  paint: names.catch({}),
  pet: z.string().nullable().catch(null),
  sign: z
    .string()
    .max(MOST_UNITS)
    .refine((text) => text === cutSign(text) && text.trim() !== "")
    .nullable()
    .catch(null),
  tone: z.string().catch(""),
});

/**
 * What a person chose in one world. A tone, a character, a colour or a pet that the world does not know
 * is its own choice there, and so is a sign of null. `cast` has only the agents and `paint` only the
 * machines that differ, and one that is gone stays here.
 */
export type Choices = Readonly<z.infer<typeof choicesSchema>>;

/** What a world does while nobody chose anything in it. */
export const OWN_CHOICES: Choices = {
  cast: {},
  paint: {},
  pet: null,
  sign: null,
  tone: "",
};

const own = choicesSchema.optional().catch(OWN_CHOICES);

const lookSchema = z.object({
  light: z.enum(LIGHTS).catch("page"),
  of: z.object({ boxes: own, hq: own, market: own }).catch({}),
  pace: z.enum(PACES).catch("lively"),
  v: z.literal(1).catch(1),
  world: z.enum(WORLDS).catch(WORLDS[0]),
});

/** How one person has the Factory drawn. It holds no code, no address and no picture. */
export type FactoryLook = Readonly<z.infer<typeof lookSchema>>;

export type Light = FactoryLook["light"];

/** The looks to start from. The first is what a new person sees, and picking one replaces the look. */
export const PRESETS = [
  {
    id: "headquarters",
    look: { light: "page", of: {}, pace: "lively", v: 1, world: "hq" },
    name: "Headquarters",
    says: "Each machine is a corner of the top floor, and your agents work there.",
  },
  {
    id: "night-market",
    look: { light: "page", of: {}, pace: "lively", v: 1, world: "market" },
    name: "Night market",
    says: "Each machine is a stall, and your agents keep it.",
  },
  {
    id: "neon-market",
    look: {
      light: "night",
      of: { market: { ...OWN_CHOICES, tone: "neon" } },
      pace: "lively",
      v: 1,
      world: "market",
    },
    name: "Neon market",
    says: "The same stalls after the rain, with the shutters down and the tubes on.",
  },
  {
    id: "box-works",
    look: { light: "page", of: {}, pace: "lively", v: 1, world: "boxes" },
    name: "Box works",
    says: "Each machine is an open box, and your agents pack in it.",
  },
  {
    id: "blueprint",
    look: {
      light: "page",
      of: { boxes: { ...OWN_CHOICES, tone: "blueprint" } },
      pace: "lively",
      v: 1,
      world: "boxes",
    },
    name: "Blueprint",
    says: "Box works before anything is cut, on drawing paper.",
  },
] as const satisfies readonly {
  readonly id: string;
  readonly look: FactoryLook;
  readonly name: string;
  readonly says: string;
}[];

export type PresetId = (typeof PRESETS)[number]["id"];

const FIRST: FactoryLook = PRESETS[0].look;

/**
 * The look in `text`, as it was kept. What it does not know falls back one field at a time, so the look
 * of a newer page never breaks an older one.
 */
export const readLook = (text: string | null) => {
  try {
    return lookSchema.catch(FIRST).parse(JSON.parse(text ?? "null"));
  } catch {
    return FIRST;
  }
};

const OWN_TEXT = JSON.stringify(OWN_CHOICES);

const textOf = (look: FactoryLook) => {
  const { of, ...rest } = lookSchema.parse(look);

  const chosen = Object.entries(of).filter(
    ([, choices]) => JSON.stringify(choices) !== OWN_TEXT
  );

  return JSON.stringify({ ...rest, of: chosen });
};

/** The preset that `look` still is, or null once anything in it is the person's own. */
export const presetOf = (look: FactoryLook) => {
  const text = textOf(look);

  return PRESETS.find((preset) => textOf(preset.look) === text)?.id ?? null;
};

const toneOf = ({ of, world }: FactoryLook) => of[world]?.tone ?? "";

/** The preset that `look` was made from: the one with its world and its tone. */
export const baseOf = (look: FactoryLook) => {
  const near = PRESETS.filter((preset) => preset.look.world === look.world);

  return (
    near.find((preset) => toneOf(preset.look) === toneOf(look)) ??
    near[0] ??
    PRESETS[0]
  );
};

/** What `look` has in its own world. */
export const choicesOf = ({ of, world }: FactoryLook) =>
  of[world] ?? OWN_CHOICES;

/** `look` with `changes` in its own world. */
export const withChoices = (look: FactoryLook, changes: Partial<Choices>) =>
  ({
    ...look,
    of: { ...look.of, [look.world]: { ...choicesOf(look), ...changes } },
  }) satisfies FactoryLook;

const DAY = { from: 6, until: 18 };

/** Whether it is night in a world lit by `light`, for a page that `isDark` or not, at `hour`. */
export const isNight = (light: Light, isDark: boolean, hour: number) =>
  ({
    clock: hour < DAY.from || hour >= DAY.until,
    day: false,
    night: true,
    page: isDark,
  })[light];

const MOST_STEPS = 50;

/**
 * Keeps the look of this browser under `key`, as a store React can follow.
 *
 * `get` is the look that is drawn: the one `preview` puts on for as long as a person points at it, or else
 * the one that is `kept`. `undo` takes the last change back. Changes with the same `step` that follow one
 * another are one, so that a word on the sign goes back as a word and not a letter at a time.
 */
export const createLook = (
  storage: () => Pick<Storage, "getItem" | "setItem">,
  key: string
) => {
  const listeners = new Set<() => void>();
  let before: readonly FactoryLook[] = [];
  let lastStep: string | null = null;
  let tried: FactoryLook | null = null;
  let unsaved: string | null = null;
  let read = { look: readLook(null), text: "" };

  const textKept = () => {
    try {
      return unsaved ?? storage().getItem(key) ?? "";
    } catch {
      return unsaved ?? "";
    }
  };

  const kept = () => {
    const text = textKept();

    if (text !== read.text) {
      read = { look: readLook(text), text };
    }

    return read.look;
  };

  const tell = () => {
    for (const listener of listeners) {
      listener();
    }
  };

  const keep = (look: FactoryLook) => {
    const text = JSON.stringify(look);

    tried = null;

    try {
      storage().setItem(key, text);
      unsaved = null;
    } catch {
      unsaved = text;
    }

    tell();
  };

  return {
    kept,
    canUndo: () => before.length > 0,
    choose: (look: FactoryLook, step: string | null = null) => {
      const had = kept();

      if (textOf(had) !== textOf(look)) {
        if (step === null || step !== lastStep) {
          before = [...before, had].slice(-MOST_STEPS);
        }

        lastStep = step;
      }

      keep(look);
    },
    get: () => tried ?? kept(),
    preview: (look: FactoryLook | null) => {
      if (look !== tried) {
        tried = look;
        tell();
      }
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);

      return () => {
        listeners.delete(listener);
      };
    },
    undo: () => {
      const last = before.at(-1);

      if (last !== undefined) {
        before = before.slice(0, -1);
        lastStep = null;
        keep(last);
      }
    },
  };
};

/** How this browser has the Factory drawn. */
export const factoryLook = createLook(
  () => localStorage,
  "devbox.factory-look"
);
