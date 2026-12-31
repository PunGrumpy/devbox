import {
  BufferAttribute,
  BufferGeometry,
  Color,
  IcosahedronGeometry,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
} from "three";

import type { Stage } from "@/world/engine/types";
import type { PortAtlas } from "@/world/launch/atlas";
import { SAYS, saidAt } from "@/world/launch/clock";
import { clockIn } from "@/world/launch/hall";
import { PORT } from "@/world/launch/palette";
import { CLOCK } from "@/world/launch/plan";
import { highFor, RIDE } from "@/world/launch/rocket";
import { PUFFS, smokeAt } from "@/world/launch/smoke";
import { PAD, ROCKET } from "@/world/launch/yard";
import type { Yard } from "@/world/launch/yard";
import { inkAt } from "@/world/town/ink";
import { withParts } from "@/world/town/mesher";

const CORNERS = 6;

const wordsOf = (atlas: PortAtlas) => {
  const places: number[] = [];
  const uvs: number[] = [];
  const [x, y, z] = clockIn();

  for (const said of SAYS) {
    const { ratio, u0, u1, v0, v1 } = atlas.letters(said, true);
    const high = Math.min(1.2, (CLOCK.wide - 0.1) / ratio);
    const [half, up] = [(high * ratio) / 2, high / 2];

    for (const [right, top] of [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 0],
      [1, 1],
      [0, 1],
    ] as const) {
      places.push(x + (right * 2 - 1) * half, y + (top * 2 - 1) * up, z);
      uvs.push(right === 1 ? u1 : u0, top === 1 ? v1 : v0);
    }
  }

  return withParts(new BufferGeometry(), {
    position: new BufferAttribute(new Float32Array(places), 3),
    uv: new BufferAttribute(new Float32Array(uvs), 2),
  });
};

/**
 * What `openStage` opens, with what changes on the launch site alone: the words on the clock, and the smoke
 * of a launch. The words are drawn before it opens, since the atlas keeps only what it holds by then.
 */
export const withShow = (atlas: PortAtlas, openStage: () => Stage<Yard>) => {
  const smoke = new InstancedMesh(
    new IcosahedronGeometry(1, 1),
    new MeshLambertMaterial({ flatShading: true }),
    PUFFS
  );

  const clock = new Mesh(
    wordsOf(atlas),
    new MeshBasicMaterial({
      alphaTest: 0.4,
      color: PORT.amber,
      map: atlas.texture,
    })
  );

  const tints = new InstancedBufferAttribute(new Float32Array(PUFFS * 3), 3);
  const stage = openStage();
  const matrix = new Matrix4();
  const fire = new Color(PORT.amber);
  const smoky = new Color();
  const tint = new Color();
  let yard: Yard | null = null;
  let waits = false;

  smoke.name = "smoke";
  smoke.frustumCulled = false;
  smoke.count = 0;
  smoke.instanceColor = tints;
  clock.name = "clock";
  stage.root.add(smoke, clock);

  return {
    ...stage,
    dispose: () => {
      for (const { geometry, material } of [smoke, clock]) {
        geometry.dispose();
        material.dispose();
      }

      smoke.dispose();
      stage.dispose();
    },
    draw: (now) => {
      stage.draw(now);

      if (yard === null) {
        return;
      }

      const gone = now.time - now.rideFrom - RIDE.boards;
      const { x, z } = yard.bay;
      const foot = [x + ROCKET[0], PAD.y, z + ROCKET[1]] as const;

      const puffs =
        gone < RIDE.away
          ? smokeAt(gone, foot, highFor(now, [foot[0], foot[2]]))
          : [];

      clock.geometry.setDrawRange(
        SAYS.indexOf(saidAt(now, waits)) * CORNERS,
        CORNERS
      );
      smoke.count = puffs.length;

      if (puffs.length === 0) {
        return;
      }

      for (const [index, { at, heat, size }] of puffs.entries()) {
        tint
          .copy(smoky)
          .lerp(fire, heat)
          .toArray(tints.array, index * 3);
        smoke.setMatrixAt(
          index,
          matrix.makeScale(size, size, size).setPosition(...at)
        );
      }

      smoke.instanceMatrix.needsUpdate = true;
      tints.needsUpdate = true;
    },
    light: (night) => {
      stage.light(night);
      smoky
        .setHex(inkAt(PORT.smoke, false))
        .lerp(tint.setHex(inkAt(PORT.smoke, true)), night);
    },
    set: (scene, next) => {
      yard = next;
      waits = scene.folks.some(({ status }) => status === "blocked");
      stage.set(scene, next);
    },
  } satisfies Stage<Yard>;
};
