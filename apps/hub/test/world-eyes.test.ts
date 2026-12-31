import { expect, test } from "bun:test";

import { Mesh, Raycaster, Vector3 } from "three";

import { createWorksAtlas } from "@/world/factory/atlas";
import { CREW } from "@/world/factory/choices";
import { buildOf as crewBuildOf, crewGeometry } from "@/world/factory/figures";
import { LOOKS as WORN } from "@/world/factory/looks";
import { createHouseAtlas } from "@/world/hq/atlas";
import { STAFF } from "@/world/hq/choices";
import { buildOf, staffGeometry } from "@/world/hq/figures";
import { LOOKS } from "@/world/hq/looks";
import type { Look } from "@/world/hq/looks";
import { createHouseAtlas as createKitchenAtlas } from "@/world/kitchen/atlas";
import { CREW as COOKS } from "@/world/kitchen/choices";
import {
  buildOf as cookBuildOf,
  crewGeometry as cookGeometry,
} from "@/world/kitchen/figures";
import { LOOKS as APRONS } from "@/world/kitchen/looks";
import type { Look as Apron } from "@/world/kitchen/looks";
import { createPortAtlas } from "@/world/launch/atlas";
import { CREW as PORT_CREW } from "@/world/launch/choices";
import {
  buildOf as portBuildOf,
  crewGeometry as portGeometry,
} from "@/world/launch/figures";
import { LOOKS as SUITS } from "@/world/launch/looks";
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

const STAFF_BODIES = STAFF.flatMap(({ id }) =>
  LOOKS[id].map((look: Look, at) => ({
    build: buildOf(id, look),
    geometry: () => staffGeometry(id, look, createHouseAtlas(), true),
    name: `${id} ${at + 1} in ${look.wears.join(" and ")}`,
  }))
);

const CREW_BODIES = CREW.flatMap(({ id }) =>
  WORN[id].map((look, at) => ({
    build: crewBuildOf(look),
    geometry: () => crewGeometry(id, look, createWorksAtlas(), true),
    name: `${id} ${at + 1} at the factory line`,
  }))
);

const COOK_BODIES = COOKS.flatMap(({ id }) =>
  APRONS[id].map((look: Apron, at) => ({
    build: cookBuildOf(id, look),
    geometry: () => cookGeometry(id, look, createKitchenAtlas(), true),
    name: `${id} ${at + 1} in the restaurant`,
  }))
);

const PORT_BODIES = PORT_CREW.flatMap(({ id }) =>
  SUITS[id].map((look, at) => ({
    build: portBuildOf(look),
    geometry: () => portGeometry(id, look, createPortAtlas(), true),
    name: `${id} ${at + 1} at the launch site`,
  }))
);

const EVERYBODY = [
  ...STAFF_BODIES,
  ...CREW_BODIES,
  ...COOK_BODIES,
  ...PORT_BODIES,
].map((body) => [body.name, body] as const);

const hiddenOf = ({
  build: { middle, reach },
  geometry,
}: Pick<(typeof EVERYBODY)[number][1], "build" | "geometry">) => {
  const body = new Mesh(geometry());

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
  (_, body) => {
    expect(hiddenOf(body)).toEqual([]);
  }
);
