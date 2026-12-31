import { expect, test } from "bun:test";

import { Mesh, Raycaster, Vector3 } from "three";

import { createHouseAtlas } from "@/world/hq/atlas";
import { STAFF } from "@/world/hq/choices";
import type { Staff } from "@/world/hq/choices";
import { buildOf, staffGeometry } from "@/world/hq/figures";
import { LOOKS } from "@/world/hq/looks";
import type { Look } from "@/world/hq/looks";
import { LENS } from "@/world/town/lens";

import { graphicsCard } from "./support/graphics-card";

graphicsCard();

const FAR = 6;
const EYE = { high: 0.14, out: 1.05, turn: 0.37, up: 0.6, wide: 0.1 };

const POINTS = [
  [0, 0],
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
] as const;

const VIEW = new Vector3(0, Math.sin(LENS.pitch), Math.cos(LENS.pitch));

const EVERYBODY = STAFF.flatMap(({ id }) =>
  LOOKS[id].map(
    (look: Look, at) =>
      [`${id} ${at + 1} in ${look.wears.join(" and ")}`, id, look] as const
  )
);

const hiddenOf = (staff: Staff, look: Look) => {
  const body = new Mesh(staffGeometry(staff, look, createHouseAtlas(), true));
  const { middle, reach } = buildOf(staff, look);

  return [-1, 1].flatMap((side) =>
    POINTS.filter(([right, over]) => {
      const turn = side * EYE.turn + right * EYE.wide;
      const up = EYE.up + over * EYE.high;

      const eye = new Vector3(
        Math.sin(turn) * Math.cos(up) * reach[0] * EYE.out,
        middle + Math.sin(up) * reach[1] * EYE.out,
        Math.cos(turn) * Math.cos(up) * reach[2] * EYE.out
      );

      const ray = new Raycaster(
        VIEW.clone().multiplyScalar(FAR).add(eye),
        VIEW.clone().negate(),
        0,
        FAR
      );

      return ray.intersectObject(body).length > 0;
    })
  );
};

test.each(EVERYBODY)(
  "both eyes of the %s are seen from where one looks",
  (_, staff, look) => {
    expect(hiddenOf(staff, look)).toEqual([]);
  }
);
