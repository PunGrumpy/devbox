import { describe, expect, test } from "bun:test";

import { Vector3 } from "three";

import { createEye } from "@/world/engine/eye";
import type { Pose, Scene, Vec2, Vec3 } from "@/world/engine/types";
import { sceneOf } from "@/world/scene";

import { crowdOn, factsOf } from "./support/facts";
import { graphicsCard } from "./support/graphics-card";
import { SKINS } from "./support/worlds";

graphicsCard();

const VIEWS = [
  [1000, 720],
  [342, 300],
  [600, 900],
] as const;

const FLEETS = [1, 2, 5, 12];
const ROOM = { bottom: 24, left: 24, right: 24, top: 24 };
const ROUND = 0.45;
const TOPS = [0, 2.2];

const cornersOf = ({ x, y, z }: Pose) =>
  TOPS.flatMap((high) =>
    [-ROUND, ROUND].map((off) => [x + off, y + high, z] satisfies Vec3)
  );

type Skin = (typeof SKINS)[number][1];

const nearIn = (skin: Skin, scene: Scene, [wide, high]: Vec2) => {
  const { places, seats } = skin.plan(scene, wide / high, null);
  const eye = createEye(skin.lens);

  eye.resize(wide, high, ROOM);

  return (name: string) => {
    const place = places.find(({ id }) => id === `machine:${name}`);

    eye.look(place?.box ?? null);
    eye.cut();

    return (seats.get(name)?.front ?? [])
      .flatMap(cornersOf)
      .map((corner) => new Vector3(...corner).project(eye.camera));
  };
};

const isCut = ({ x, y }: Vector3) => Math.max(Math.abs(x), Math.abs(y)) > 1;

describe.each(SKINS)("near a machine of %s", (_, skin) => {
  test.each(FLEETS)(
    "everybody who waits at one of %i is in the picture, with the sign it holds up",
    (count) => {
      const scene = sceneOf(factsOf(crowdOn(count, count * 12)));

      const seen = VIEWS.flatMap((view) =>
        scene.rooms.flatMap(({ name }) => nearIn(skin, scene, view)(name))
      );

      expect(seen.length).toBeGreaterThan(0);
      expect(seen.filter(isCut)).toEqual([]);
    }
  );
});
