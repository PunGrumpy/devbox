import { seedOf } from "@/world/engine/motion";

const NEAR = 3;

const fraction = (value: number) => value - Math.floor(value);

const drawn = (name: string, ticket: number) =>
  fraction(Math.sin(seedOf(name) * 9137 + ticket * 78.233) * 43_758.5453);

const takenRound = (
  names: readonly string[],
  at: number,
  given: ReadonlyMap<string, string>
) => {
  const taken = new Map<string | undefined, number>();

  for (let off = NEAR; off > 0; off -= 1) {
    for (const name of [names[at - off], names[at + off]]) {
      taken.set(given.get(name ?? ""), NEAR + 1 - off);
    }
  }

  return taken;
};

/**
 * A colour out of `colours` for each machine in `names`, from its name. So a machine has the same one in
 * any browser, and keeps it when others come and go, but for one that has to make way: of eight
 * colours no machine has that of the three before or after it in the list, and of fewer not that of the
 * one next to it. The colour that a person picked for a machine in `paint` goes before all that and
 * changes no other machine.
 */
export const coloursFor = <Colour extends string>(
  names: readonly string[],
  colours: readonly [Colour, ...Colour[]],
  paint: Readonly<Record<string, string>>
) => {
  const byId = new Map<string, Colour>(
    colours.map((colour) => [colour, colour])
  );

  const given = new Map<string, Colour>();

  const byDraw = names
    .map((name, at) => ({ at, name, draw: drawn(name, colours.length) }))
    .toSorted((one, other) => one.draw - other.draw);

  for (const { at, name } of byDraw) {
    const taken = takenRound(names, at, given);
    let [best] = colours;
    let least = Number.POSITIVE_INFINITY;

    for (const [ticket, colour] of colours.entries()) {
      const price = drawn(name, ticket) + (taken.get(colour) ?? 0);

      if (price < least) {
        best = colour;
        least = price;
      }
    }

    given.set(name, best);
  }

  for (const name of names) {
    const picked = byId.get(paint[name] ?? "");

    if (picked !== undefined) {
      given.set(name, picked);
    }
  }

  return given;
};
