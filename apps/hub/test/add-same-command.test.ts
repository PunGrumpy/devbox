import { expect, test } from "bun:test";

import { holdsIt, holdsOf, keysOf } from "@/lib/add-fleet";
import { pickedWith, stillPicked, thingsOf, ticksIn } from "@/lib/add-picks";
import {
  AGENTS,
  APPS,
  commandFor,
  NOTHING,
  TOOLS,
  toggled,
} from "@/lib/recipe";
import type { Spec, Tick } from "@/lib/recipe";
import { thingKey } from "@/lib/setups-view";
import { skillOf } from "@/lib/skills";

import { seeded } from "../../../packages/cli/test/search/search";
import type { Random } from "../../../packages/cli/test/search/search";
import type { Thing } from "../../../packages/machine/src/setup";
import { refOf } from "./support/skills";

const SEEDS = Array.from({ length: 600 }, (_, seed) => seed + 1);

const REFS = [
  "acme/skills",
  "acme/skills@review",
  "Acme/Skills@notes",
  "marlowe/kit",
  "marlowe/kit@knots",
  "fennel/craft@seams",
  "fennel/craft@knots",
].map(refOf);

const TICKS: readonly Tick[] = [
  ...AGENTS.map(({ id }) => ({ id, kind: "agents" }) as const),
  ...APPS.map(({ id }) => ({ id, kind: "apps" }) as const),
  ...TOOLS.map(({ id }) => ({ id, kind: "tools" }) as const),
  ...REFS.map((id) => ({ id, kind: "skills" }) as const),
  ...REFS.map((id) => ({ id, kind: "skills" }) as const),
];

const commandOf = (spec: Spec) => {
  const built = commandFor({
    ...spec,
    hub: { join: null, key: "pub-key-123" },
    name: "edge-7",
    ops: [],
  });

  return built.ok ? built.command : null;
};

const pressed = (spec: Spec, ticks: readonly Tick[]) => {
  let next = spec;

  for (const tick of ticks) {
    next = toggled(next, tick);
  }

  return next;
};

const thingFor = (tick: Tick) => thingsOf(pressed(NOTHING, [tick]));

const startOf = (random: Random) =>
  random.chance(0.5)
    ? NOTHING
    : pressed(
        NOTHING,
        TICKS.filter(() => random.chance(0.2))
      );

const played = (seed: number) => {
  const random = seeded(seed);
  const start = startOf(random);
  let old = start;
  let now = start;
  let picked: readonly Thing[] = [];

  const add = () => {
    now = pressed(now, ticksIn(stillPicked(picked, holdsOf(thingsOf(now)))));
    picked = [];
  };

  for (let at = 0; at < 4 + random.int(24); at += 1) {
    const tick = TICKS[random.int(TICKS.length)] ?? TICKS[0];
    const [thing] = tick === undefined ? [] : thingFor(tick);

    if (tick !== undefined && thing !== undefined) {
      old = toggled(old, tick);

      if (holdsIt(keysOf(picked), thing)) {
        add();
      }

      const own = keysOf(thingsOf(now));

      if (!holdsIt(own, thing)) {
        picked = pickedWith(picked, thing);
      } else if (own.has(thingKey(thing))) {
        add();
        now = pressed(now, ticksIn([thing]));
      }
    }

    if (random.chance(0.3)) {
      add();
    }
  }

  add();

  return { now, old };
};

test("the same picks make the same command, byte for byte, however they are made", () => {
  let withSkills = 0;

  for (const seed of SEEDS) {
    const { now, old } = played(seed);

    withSkills += old.skills.some((ref) => skillOf(ref) === null) ? 1 : 0;
    expect([seed, commandOf(now)]).toEqual([seed, commandOf(old)]);
    expect(commandOf(now)).not.toBeNull();
  }

  expect(withSkills).toBeGreaterThan(100);
});
