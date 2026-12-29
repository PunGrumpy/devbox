import { baseOf, choicesOf, presetOf } from "@/lib/factory-look";
import type { FactoryLook } from "@/lib/factory-look";
import { AGENTS } from "@/lib/recipe";
import { pickedOf } from "@/world/choices";
import type { Option } from "@/world/choices";
import { CHOICES } from "@/world/every";

/** The id of an agent that nothing names. */
export const NOBODY = "";

/** What that is called. */
export const ANY_OTHER = "Any other agent";

/** What a world can be lit by. */
export const LIGHTS = [
  { id: "page", name: "As the page" },
  { id: "clock", name: "By the clock" },
  { id: "day", name: "Day" },
  { id: "night", name: "Night" },
] as const satisfies readonly {
  readonly id: FactoryLook["light"];
  readonly name: string;
}[];

/** How much a world can move by itself. */
export const PACES = [
  { id: "lively", name: "Lively" },
  { id: "calm", name: "Calm" },
] as const satisfies readonly {
  readonly id: FactoryLook["pace"];
  readonly name: string;
}[];

/** What the one of `options` with this id is called. */
export const nameIn = (options: readonly Option[], id: string) =>
  options.find((option) => option.id === id)?.name;

const partsOf = ({ light, pace, ...look }: FactoryLook) => {
  const { castOf, characters, colours, pets, sign } = CHOICES[look.world];
  const { cast, paint, pet, sign: words } = choicesOf({ light, pace, ...look });

  return new Map<string, readonly [name: string, value: string | undefined]>([
    ["light", ["Light", nameIn(LIGHTS, light)]],
    ["pace", ["Pace", nameIn(PACES, pace)]],
    ["pet", ["Pet", nameIn(pets, pickedOf(pets, pet, pets[0]?.id ?? ""))]],
    ["sign", ["The sign", words ?? sign]],
    ...[...AGENTS.map(({ id }) => id), ...Object.keys(cast)].map(
      (app) =>
        [
          `cast ${app}`,
          [
            app === NOBODY ? ANY_OTHER : (nameIn(AGENTS, app) ?? app),
            nameIn(characters, pickedOf(characters, cast[app], castOf(app))),
          ],
        ] as const
    ),
    ...Object.entries(paint).map(
      ([machine, colour]) =>
        [`paint ${machine}`, [machine, nameIn(colours, colour)]] as const
    ),
  ]);
};

/** What `now` has that `was` had not, for a person who took the last change back. */
export const cameBack = (was: FactoryLook, now: FactoryLook) => {
  const base = baseOf(now);
  const before = partsOf(was);
  const after = partsOf(now);

  const back = [...new Set([...before.keys(), ...after.keys()])].filter(
    (part) => before.get(part)?.[1] !== after.get(part)?.[1]
  );

  const [part = ""] = back;
  const [name] = after.get(part) ?? before.get(part) ?? [];

  if (name === undefined || back.length > 1 || baseOf(was) !== base) {
    return `${base.name} is back${presetOf(now) === null ? " as you had it" : ""}.`;
  }

  return `${name} is back to ${after.get(part)?.[1] ?? "its own colour"}.`;
};
