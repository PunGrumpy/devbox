import { z } from "zod";

/** The worlds a person can have the Factory drawn as. `plan` is the flat floor, which loads nothing more. */
export const WORLDS = ["market", "plan"] as const;

export type WorldId = (typeof WORLDS)[number];

const LIGHTS = ["page", "clock", "day", "night"] as const;
const PACES = ["lively", "calm"] as const;

/** The most letters that fit on the sign of a world. */
export const LONGEST_SIGN = 24;

const names = z.record(z.string(), z.string());

const choicesSchema = z.object({
  cast: names.catch({}),
  paint: names.catch({}),
  pet: z.string().nullable().catch(null),
  sign: z.string().max(LONGEST_SIGN).nullable().catch(null),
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
  of: z.object({ market: own, plan: own }).catch({}),
  pace: z.enum(PACES).catch("lively"),
  v: z.literal(1).catch(1),
  world: z.enum(WORLDS).catch("market"),
});

/** How one person has the Factory drawn. It holds no code, no address and no picture. */
export type FactoryLook = Readonly<z.infer<typeof lookSchema>>;

export type Light = FactoryLook["light"];

/** The looks to start from. The first is what a new person sees, and picking one replaces the look. */
export const PRESETS = [
  {
    id: "night-market",
    look: { light: "page", of: {}, pace: "lively", v: 1, world: "market" },
    name: "Night market",
    says: "Each machine is a stall, and your agents keep it.",
  },
  {
    id: "plan",
    look: { light: "page", of: {}, pace: "lively", v: 1, world: "plan" },
    name: "Plan",
    says: "The flat floor. It loads nothing more.",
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

const textOf = (look: FactoryLook) => JSON.stringify(lookSchema.parse(look));

/** The preset that `look` still is, or null once anything in it is the person's own. */
export const presetOf = (look: FactoryLook) => {
  const text = textOf(look);

  return PRESETS.find((preset) => textOf(preset.look) === text)?.id ?? null;
};

const DAY = { from: 6, until: 18 };

/** Whether it is night in a world lit by `light`, for a page that `isDark` or not, at `hour`. */
export const isNight = (light: Light, isDark: boolean, hour: number) =>
  ({
    clock: hour < DAY.from || hour >= DAY.until,
    day: false,
    night: true,
    page: isDark,
  })[light];

/** Keeps the look of this browser under `key`, as a store React can follow. */
export const createLook = (
  storage: () => Pick<Storage, "getItem" | "setItem">,
  key: string
) => {
  const listeners = new Set<() => void>();
  let unsaved: string | null = null;
  let read = { look: readLook(null), text: "" };

  const kept = () => {
    try {
      return unsaved ?? storage().getItem(key) ?? "";
    } catch {
      return unsaved ?? "";
    }
  };

  return {
    choose: (look: FactoryLook) => {
      const text = JSON.stringify(look);

      try {
        storage().setItem(key, text);
        unsaved = null;
      } catch {
        unsaved = text;
      }

      for (const listener of listeners) {
        listener();
      }
    },
    get: () => {
      const text = kept();

      if (text !== read.text) {
        read = { look: readLook(text), text };
      }

      return read.look;
    },
    getServer: () => FIRST,
    subscribe: (listener: () => void) => {
      listeners.add(listener);

      return () => {
        listeners.delete(listener);
      };
    },
  };
};

/** How this browser has the Factory drawn. */
export const factoryLook = createLook(
  () => localStorage,
  "devbox.factory-look"
);
