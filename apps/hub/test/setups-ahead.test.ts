import { describe, expect, test } from "bun:test";

import { fleetOf, holdsOf } from "@/lib/add-fleet";
import { offersOf } from "@/lib/add-offers";
import type { Machine } from "@/lib/machines";
import { foundIn } from "@/lib/setups-add";
import { linkedOf, makingOf } from "@/lib/setups-form";
import { answered, linkingOf } from "@/lib/setups-link";
import { joinedIn, joiningAll } from "@/lib/setups-second";
import { adding, tell, withThings } from "@/lib/setups-takers";
import { thingsIn, viewOf } from "@/lib/setups-view";

import { seeded } from "../../../packages/cli/test/search/search";
import type { Random } from "../../../packages/cli/test/search/search";
import { THING_KINDS } from "../../../packages/machine/src/setup";
import type { Setup } from "../../../packages/machine/src/setup";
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

const answersFor = (random: Random, machines: readonly Machine[]) => {
  const rows = linkingOf(machines, [], null);
  const some = () => rows.filter(() => random.int(6) === 0);

  return answered(answered([], some(), "all"), some(), "there");
};

const besides = (
  setup: Setup,
  machines: readonly Machine[],
  brought: ReadonlySet<string | undefined>
) =>
  viewOf(setup, machines).found.filter(({ thing }) => !brought.has(thing.id));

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
      expect(linked.told.words).toBe(tell(setup, picked).words);
    }
  );

  test.each(SEEDS)("of what a person adds, with seed %d", async (seed) => {
    const random = seeded(seed);
    const { hub, machines, setup } = await linkedBy(random);

    const { groups } = offersOf({
      fleet: fleetOf(machines, new Map(), foundIn(viewOf(setup, machines))),
      found: [],
      isAll: true,
      mise: null,
      opened: new Set(THING_KINDS),
      picked: [],
      place: {
        holds: holdsOf(thingsIn(setup)),
        kinds: THING_KINDS,
        name: setup.name,
        others: { behind: null, chosen: [] },
      },
      query: "",
    });

    const things = groups.flatMap(({ rows }) =>
      rows.flatMap((row) =>
        row.kind === "offer" && random.int(3) === 0 ? [row.thing] : []
      )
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
    const { later, now } = tell(setup, picked);

    const after = picked.map((machine) => {
      const lacks = [...now, ...later].find(
        (each) => each.machine === machine.name
      );

      return lacks === undefined ? machine : taken(machine, lacks.things);
    });

    expect(tell(setup, after)).toMatchObject({ later: [], now: [] });

    const repos = new Set(
      [...now, ...later].flatMap(({ things }) =>
        things.flatMap(({ id, kind }) =>
          kind === "skill" ? [id.split("@")[0]] : []
        )
      )
    );

    expect(besides(setup, after, repos)).toEqual(besides(setup, picked, repos));
  }
);
