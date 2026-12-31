import { afterEach, describe, expect, test } from "bun:test";

import { Material, SkinnedMesh } from "three";
import type { Vector3 } from "three";

import { OWN_CHOICES } from "@/lib/factory-look";
import type { Machine } from "@/lib/machines";
import type { Run } from "@/world/engine/run";
import { sceneOf } from "@/world/scene";

import { BUILT } from "./support/built";
import { crowdOn, factsOf, taskOn } from "./support/facts";
import { graphicsCard } from "./support/graphics-card";
import { placesOf, runOf } from "./support/runs";
import { atWork, thread } from "./support/work";
import { house, SKINS } from "./support/worlds";

const { written } = graphicsCard();

const OFF = "edge-2";
const NAMES = ["edge-1", OFF, "edge-3", "edge-4", "edge-5"];
const OWN_SIGN = "Som Tam Labs";
const VIEW = [762, 764] as const;
const MACHINES = 5;
const DROPS = [0.6, 0.3, 0, -0.3, -0.6];

const FLEET = NAMES.map((name) =>
  atWork(name, [thread(name)], [], name === OFF ? { state: "offline" } : {})
) satisfies readonly Machine[];

const factsFor = (count: number) =>
  factsOf(FLEET.slice(0, count), [taskOn("edge-1", "1")]);

const FACTS = factsFor(NAMES.length);
const SCENE = sceneOf(FACTS);
const COUNTS = [3, NAMES.length];

afterEach(() => {
  document.body.replaceChildren();
});

const saidBy = (build: () => object) => {
  const from = written.length;

  build();

  return new Set(written.slice(from));
};

const isWrittenInOrder = (here: ReadonlySet<string>, sign: string) =>
  [...here].join(" ").includes(sign);

describe.each(BUILT)(
  "$name",
  ({ board, builder, choices: { pets, sign }, review }) => {
    test.each(COUNTS)("writes on each of %d machines its own name", (count) => {
      const at = builder(sceneOf(factsFor(count)));
      const own = NAMES.slice(0, count);

      const names = own.map((name) => {
        const said = saidBy(() => at(`machine:${name}`));

        return NAMES.filter((each) => said.has(each));
      });

      expect(names).toEqual(own.map((name) => [name]));
    });

    test.each(COUNTS)(
      "has the lights on at %d machines but for the one that is off",
      (count) => {
        const at = builder(sceneOf(factsFor(count)));

        const dark = NAMES.slice(0, count).filter((name) => {
          const { halos, lamps } = at(`machine:${name}`).fittings;

          return halos.length + lamps.length === 0;
        });

        expect(dark).toEqual([OFF]);
      }
    );

    test("says at the Board and at the pull requests what each is", () => {
      const at = builder(SCENE);

      const said = ["board", "pull-request"].map((id) => {
        const here = saidBy(() => at(id));

        return [board, review].filter((word) => here.has(word));
      });

      expect(said).toEqual([[board], [review]]);
    });

    test("has on its sign what a person wrote, and its own words without that", () => {
      const said = [null, OWN_SIGN].map((picked) => {
        const here = saidBy(() =>
          builder(SCENE, { ...OWN_CHOICES, sign: picked })(null)
        );

        return [sign, OWN_SIGN].filter((each) => isWrittenInOrder(here, each));
      });

      expect(said).toEqual([[sign], [OWN_SIGN]]);
    });

    test("has the pet that a person picked", () => {
      const corners = [null, ...pets.map(({ id }) => id)].map(
        (pet) =>
          builder(SCENE, { ...OWN_CHOICES, pet })(null).geometry.getAttribute(
            "position"
          ).count
      );

      const [own, ...picked] = corners;

      expect(own).toBe(picked[0] ?? Number.NaN);
      expect(new Set(picked).size).toBe(pets.length);
      expect(Math.min(...picked)).toBe(picked.at(-1) ?? Number.NaN);
    });
  }
);

const under = (
  { camera, under: at }: Pick<Run, "camera" | "under">,
  point: Vector3,
  statusOf: ReadonlyMap<string, string>
) => {
  const seen = DROPS.flatMap((drop) => {
    const { x, y } = point
      .clone()
      .setY(point.y + drop)
      .project(camera);

    const target = at(((x + 1) / 2) * VIEW[0], ((1 - y) / 2) * VIEW[1]);

    return target?.kind === "folk" ? [statusOf.get(target.key)] : [];
  });

  return [...new Set(seen)];
};

describe.each(SKINS)("in %s", (_, skin) => {
  test.each([
    ["broken", "failed"],
    ["asks", "blocked"],
  ])(
    "there is one of %s on each machine, over somebody who is %s",
    (name, status) => {
      const facts = factsOf(crowdOn(MACHINES, 60));
      const { folks } = sceneOf(facts);
      const statusOf = new Map(folks.map((each) => [each.key, each.status]));
      const run = runOf(skin, facts, { isStill: true, view: VIEW });

      const seen = placesOf(run, name).map((point) =>
        under(run, point, statusOf)
      );

      run.close();

      expect(seen).toEqual(Array.from({ length: MACHINES }, () => [status]));
    }
  );
});

test("one sees through the glass of the headquarters", () => {
  const run = runOf(house, FACTS);
  const glass = run.root.getObjectByName("glass");

  const material =
    glass instanceof SkinnedMesh && glass.material instanceof Material
      ? glass.material
      : null;

  run.close();

  expect(material?.transparent).toBe(true);
  expect(material?.depthWrite).toBe(false);
});
