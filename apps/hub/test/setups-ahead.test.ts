import { describe, expect, test } from "bun:test";

import type { Machine } from "@/lib/machines";
import { offeredOf } from "@/lib/setups-add";
import { linkedOf, makingOf } from "@/lib/setups-form";
import { linkingOf } from "@/lib/setups-link";
import { joinedIn, joiningAll } from "@/lib/setups-second";
import { withThings, adding, takersOf } from "@/lib/setups-takers";
import type { Taker } from "@/lib/setups-takers";
import { thingKey, viewOf } from "@/lib/setups-view";

import { seeded } from "../../../packages/cli/test/search/search";
import type { Random } from "../../../packages/cli/test/search/search";
import { THING_KINDS } from "../../../packages/machine/src/setup";
import type { LinkRow, Setup } from "../../../packages/machine/src/setup";
import { fleetFor, setupsHub, taken } from "./support/setups-fleet";

const SEEDS = Array.from({ length: 150 }, (_, seed) => seed);

const seen = (setup: Setup, machines: readonly Machine[]) => {
  const { alone, found, rows } = viewOf(setup, machines);

  const said = (row: (typeof rows)[number]) => [
    row.key,
    row.places.map(({ machine, stand }) => [
      machine,
      stand?.answer ?? null,
      stand?.answer === "cannot" ? stand.why : null,
      stand?.answer === "only-here" || stand?.answer === "not-here"
        ? stand.isThere
        : null,
    ]),
  ];

  return {
    alone: alone.map(said),
    found: found.map(({ key, wasIn }) => [key, wasIn]),
    rows: rows.map(said),
  };
};

const inOrder = <Row>(rows: readonly Row[]) =>
  rows.toSorted((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));

const byKey = ({ alone, found, rows }: ReturnType<typeof seen>) => ({
  alone: inOrder(alone),
  found: inOrder(found),
  rows: inOrder(rows),
});

const briefly = ({ things, ...taker }: Taker) => ({
  ...taker,
  things: things.map(thingKey).toSorted(),
});

const answersFor = (random: Random, machines: readonly Machine[]) =>
  new Map(
    linkingOf(machines, new Map()).flatMap(({ key }) =>
      random.int(3) === 0
        ? [[key, random.pick(["all", "there"] as const)] as const]
        : []
    )
  ) satisfies ReadonlyMap<string, LinkRow["to"]>;

const linkedBy = async (random: Random) => {
  const machines = fleetFor(random);
  const count = 1 + random.int(machines.length);
  const picked = machines.slice(0, count);
  const hub = setupsHub(machines);
  const linked = linkedOf(picked, answersFor(random, picked), null);
  const id = await hub.make(makingOf(linked, "Everyday"));

  return { hub, linked, machines, picked, setup: await hub.kept(id) };
};

describe("what the page says before a press is what the hub says after it", () => {
  test.each(SEEDS)(
    "of the machines that share one, with seed %d",
    async (seed) => {
      const { linked, picked, setup } = await linkedBy(seeded(seed));

      expect(byKey(seen(linked.draft, picked))).toEqual(
        byKey(seen(setup, picked))
      );
      expect(linked.takers.map(briefly)).toEqual(
        takersOf(setup, picked, setup.things).map(briefly)
      );
    }
  );

  test.each(SEEDS)("of what a person adds, with seed %d", async (seed) => {
    const random = seeded(seed);
    const { hub, machines, setup } = await linkedBy(random);
    const view = viewOf(setup, machines);

    const things = THING_KINDS.flatMap((kind) =>
      offeredOf(setup, view, kind).filter(() => random.int(3) === 0)
    );

    const next = withThings(setup, things);

    if (things.length > 0) {
      await hub.change(setup.id, adding(setup, things));
    }

    expect(byKey(seen(next, machines))).toEqual(
      byKey(seen(await hub.kept(setup.id), machines))
    );
  });

  test.each(SEEDS)("of the machines that join, with seed %d", async (seed) => {
    const { hub, machines, picked, setup } = await linkedBy(seeded(seed));
    const joined = machines.filter((machine) => !picked.includes(machine));
    const next = joiningAll(setup, joined, machines);

    if (joined.length > 0) {
      await hub.change(setup.id, next.edit);
    }

    const kept = await hub.kept(setup.id);

    expect(byKey(seen(next.setup, machines))).toEqual(
      byKey(seen(kept, machines))
    );
    expect([...joinedIn(next.setup, machines).keys()]).toEqual(
      kept.machines.map(({ name }) => name)
    );
  });
});

test.each(SEEDS)(
  "a machine that took what it lacks lacks nothing, and has no more besides, with seed %d",
  async (seed) => {
    const { picked, setup } = await linkedBy(seeded(seed));
    const takers = takersOf(setup, picked, setup.things);

    const after = picked.map((machine) => {
      const taker = takers.find((each) => each.machine === machine.name);

      return taker === undefined ? machine : taken(machine, taker.things);
    });

    expect(takersOf(setup, after, setup.things)).toEqual([]);
    expect(viewOf(setup, after).found).toEqual(viewOf(setup, picked).found);
  }
);
