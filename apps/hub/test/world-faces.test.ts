import { afterEach, expect, test } from "bun:test";

import { InstancedMesh, Matrix4, Raycaster, Vector3 } from "three";

import { OWN_CHOICES } from "@/lib/factory-look";
import { createRun } from "@/world/engine/run";
import { FACTORY_CHOICES } from "@/world/factory/choices";
import { HQ_CHOICES } from "@/world/hq/choices";
import { KITCHEN_CHOICES } from "@/world/kitchen/choices";
import { LAUNCH_CHOICES } from "@/world/launch/choices";
import { nightMarket } from "@/world/market";
import { MARKET_CHOICES } from "@/world/market/choices";
import { sceneOf } from "@/world/scene";

import { factsOf } from "./support/facts";
import { graphicsCard } from "./support/graphics-card";
import { atWork, thread } from "./support/work";
import { house, kitchen, port, works } from "./support/worlds";

graphicsCard();

const FAR = 4;
const LIT = { isNight: false, isStill: true, pace: "lively" } as const;

afterEach(() => {
  document.body.replaceChildren();
});

const EVERYBODY = [
  ...MARKET_CHOICES.characters.map(({ id }) => [id, nightMarket] as const),
  ...HQ_CHOICES.characters.map(({ id }) => [id, house] as const),
  ...FACTORY_CHOICES.characters.map(({ id }) => [id, works] as const),
  ...KITCHEN_CHOICES.characters.map(({ id }) => [id, kitchen] as const),
  ...LAUNCH_CHOICES.characters.map(({ id }) => [id, port] as const),
];

const SCENE = sceneOf(factsOf([atWork("edge-1", [thread("1")])]));

const isBatch = (each: unknown): each is InstancedMesh =>
  each instanceof InstancedMesh;

const meshesOf = (id: string, skin: (typeof EVERYBODY)[number][1]) => {
  const cast = Object.fromEntries(SCENE.folks.map(({ app }) => [app, id]));
  const choices = { ...OWN_CHOICES, cast };
  const holder = document.createElement("div");

  document.body.append(holder);

  const run = createRun(skin, holder, { choices, lit: LIT }, () => {
    throw new Error("nobody points at the world");
  });

  run.resize(1000, 760);
  run.open(SCENE, choices);
  run.draw(0);

  const meshes = new Map<string, InstancedMesh>();

  run.root.traverse((each) => {
    if (isBatch(each) && each.count > 0) {
      meshes.set(each.name, each);
    }
  });

  return meshes;
};

const ACROSS = [-0.3, -0.15, 0, 0.15, 0.3];
const UP = [0.2, 0.3, 0.4, 0.5, 0.6];

const looksAt = (face: InstancedMesh) => {
  const stands = new Matrix4();

  face.getMatrixAt(0, stands);

  return ACROSS.flatMap((x) =>
    UP.map((y) => {
      const from = new Vector3(x, y, FAR).applyMatrix4(stands);
      const to = new Vector3(x, y, 0).applyMatrix4(stands);

      return new Raycaster(from, to.sub(from).normalize());
    })
  );
};

test.each(EVERYBODY)("the face of a %s is in front of its body", (id, skin) => {
  const meshes = meshesOf(id, skin);

  const [, body] =
    [...meshes].find(([name]) => name === id || name.startsWith(`${id}:`)) ??
    [];

  const face = meshes.get("faces") ?? meshes.get("flat-faces");

  if (body === undefined || face === undefined) {
    throw new Error(`Nobody is a ${id}.`);
  }

  const seen = looksAt(face).map((look) => {
    const [first] = look.intersectObjects([body, face]);

    return first?.object.name;
  });

  expect(seen).toEqual(seen.map(() => face.name));
});
