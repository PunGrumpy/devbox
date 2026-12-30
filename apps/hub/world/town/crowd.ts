import { Euler, Matrix4, Vector3 } from "three";
import type { BufferGeometry, Object3D } from "three";

import type { Vec3 } from "@/world/engine/types";
import { appInk } from "@/world/town/apps";
import type { Atlas, Print } from "@/world/town/atlas";
import { createBatch, createHalos } from "@/world/town/batch";
import type { Batch } from "@/world/town/batch";
import type { Face } from "@/world/town/faces";
import { flatGeometry, patchGeometry } from "@/world/town/figures";
import type { Materials } from "@/world/town/material";
import {
  blobGeometry,
  countGeometry,
  labelGeometry,
  slipGeometry,
} from "@/world/town/props";
import type { Character, Things } from "@/world/town/trade";

const FINE = 90;
const LEAST = 12;
const HAS_PICTURE = { blob: false, crowd: false, cut: true, print: true };

type Shadow = "none" | "only" | "own";

const FLAT = [-Math.PI / 2, 0, 0] satisfies Vec3;
const UPRIGHT = [0, 0, 0] satisfies Vec3;
const WHITE = 0xff_ff_ff;
const COUNT = { at: [0, 0.74, 0.07], isRound: false, size: 0.86 } as const;

/**
 * How somebody holds itself at this moment. A pose fills it in. `here` is from 0 to 1, and 2 more than
 * that for a ghost.
 */
export interface Figure {
  armLeft: number;
  armRight: number;
  face: Face;
  here: number;
  lean: number;
  legLeft: number;
  legRight: number;
  outLeft: number;
  outRight: number;
  roll: number;
  size: number;
  squash: number;
  x: number;
  y: number;
  yaw: number;
  z: number;
}

/** Who it is, as far as a look at it goes. */
export interface Who {
  readonly app: string;
  readonly character: Character;
  readonly host: string;
}

/** Where a thing is, how it is turned round x, y and z, and how large it is. */
export interface Spot {
  readonly at: Vec3;
  readonly size: number;
  readonly turn: Vec3;
}

const turner = new Euler();
const large = new Vector3();

/** Fills `matrix` in. It turns round y first, so that a lean is always to the front. */
export const placed = (
  matrix: Matrix4,
  [x, y, z]: Vec3,
  [pitch, yaw, roll]: Vec3,
  [wide, high, deep]: Vec3
) =>
  matrix
    .makeRotationFromEuler(turner.set(pitch, yaw, roll, "YXZ"))
    .scale(large.set(wide, high, deep))
    .setPosition(x, y, z);

const SIDES = [-1, 1] as const;
const ONE: Vec3 = [1, 1, 1];

/**
 * All that moves with somebody: the body of its character, what they carry, and what they hold up. Each frame starts from
 * nobody, and `end` draws whoever was put down since. A `prop` is one of the things of this world alone. `reserve` makes room for more people and pieces of
 * work, `ask` puts up a sign with the number of all who wait where that is more than one, and `undress` is for characters that look otherwise from now on. What is put on the ground between `startGround` and `keepGround` stays there.
 */
export const createCrowd = (
  { atlas, things }: { readonly atlas: Atlas; readonly things: Things },
  materials: Materials,
  parent: Object3D,
  crowd: number
) => {
  const isFine = crowd <= FINE;
  const bodies = new Map<string, Batch>();
  const all = new Set<Batch>();
  const own = new Matrix4();
  const held = new Matrix4();
  const limb = new Matrix4();
  let most = Math.max(LEAST, crowd);

  const isSlight = (name: string) => things.slight?.has(name) === true;

  const add = (
    name: string,
    geometry: BufferGeometry,
    kind: keyof typeof HAS_PICTURE,
    shadow: Shadow = kind === "crowd" && !isSlight(name) ? "own" : "none"
  ) => {
    const batch = createBatch(geometry, {
      most,
      name,
      depth: shadow === "none" ? undefined : materials.depth,
      isCut: HAS_PICTURE[kind],
      isShade: shadow === "only",
      material: materials[kind],
    });

    all.add(batch);
    parent.add(batch.mesh);

    return batch;
  };

  const shades =
    things.shade === undefined
      ? null
      : add("shades", things.shade(), "crowd", "only");

  const ofPeople = shades === null ? "own" : "none";
  const arms = add("arms", things.arm(isFine), "crowd", ofPeople);
  const legs = add("legs", things.leg(isFine), "crowd", ofPeople);

  const faces = add(
    "faces",
    patchGeometry({
      high: 1.06,
      low: -0.02,
      out: 1.03,
      steps: [8, 5],
      yaw: 0.8,
    }),
    "cut"
  );

  const flatFaces = add(
    "flat-faces",
    flatGeometry({ high: 0.86, low: -0.02, wide: 0.72 }),
    "cut"
  );

  const flatMarks = add(
    "flat-marks",
    flatGeometry({ high: -0.14, low: -0.8, wide: 0.33 }),
    "cut"
  );

  const marks = add(
    "marks",
    patchGeometry({ high: 0, low: -0.56, out: 1.06, steps: [3, 3], yaw: 0.3 }),
    "cut"
  );

  const parcels = add("parcels", things.parcel(), "crowd");
  const labels = add("labels", labelGeometry(atlas), "cut");
  const slips = add("slips", slipGeometry(atlas), "cut");
  const prints = add("prints", slipGeometry(atlas), "print");
  const asks = add("asks", things.ask(), "crowd");
  const counts = add("counts", countGeometry(atlas), "cut");
  const broken = add("broken", things.broke(), "crowd");
  const torn = add("torn", things.torn(), "crowd");
  const crates = add("crates", things.crate(), "crowd");

  const more = new Map(
    Object.entries(things.more ?? {}).map(([name, geometry]) => [
      name,
      add(name, geometry(), "crowd"),
    ])
  );

  const blobs = add("blobs", blobGeometry(), "blob");
  const halos = createHalos(materials.halo);

  blobs.mesh.renderOrder = 1;
  prints.mesh.renderOrder = 1;
  blobs.mesh.receiveShadow = false;
  prints.mesh.removeFromParent();
  parent.add(halos.mesh);

  const bodyOf = ({ geometry, id }: Character) => {
    const had = bodies.get(id);

    if (had !== undefined) {
      return had;
    }

    const batch = add(id, geometry(isFine), "crowd", ofPeople);

    bodies.set(id, batch);

    return batch;
  };

  const put = ({ at, size, turn }: Spot) =>
    placed(own, at, turn, [size, size, size]);

  for (const face of ["calm", "blink", "busy", "glad", "asleep"] as const) {
    atlas.face(face, false);
    atlas.face(face, true);
  }

  return {
    halos,
    ask: (spot: Spot, count: number) => {
      const { at, isRound, size } = things.count ?? COUNT;

      asks.add(put(spot));

      if (count > 1) {
        placed(limb, at, UPRIGHT, [size, size, 1]);
        counts.add(
          held.multiplyMatrices(own, limb),
          undefined,
          1,
          atlas.count(count, isRound)
        );
      }
    },
    blob: (
      [x, y, z]: Vec3,
      [wide, deep]: readonly [number, number],
      power: number
    ) => {
      blobs.add(
        placed(own, [x, y + 0.014, z], [0, 0, 0], [wide, 1, deep]),
        WHITE,
        power
      );
    },
    broke: (spot: Spot) => {
      broken.add(put(spot));
    },
    crate: (spot: Spot) => {
      crates.add(put(spot));
    },
    dispose: () => {
      for (const batch of all) {
        batch.dispose();
      }

      halos.dispose();
    },
    end: () => {
      for (const batch of all) {
        batch.end();
      }

      halos.end();
    },
    parcel: (spot: Spot, letter: string, here = 1) => {
      parcels.add(put(spot), undefined, here);
      labels.add(own, undefined, here, atlas.label(letter));
    },
    person: (figure: Figure, { app, character, host }: Who) => {
      const { here, lean, roll, size, squash, x, y, yaw, z } = figure;
      const { build, isPale = false, mask } = character;
      const { isFlat = false, limb: ink, middle, reach, slope = 0 } = build;
      const chest = build.chest ?? { middle, reach };
      const shoulder = chest.middle + chest.reach[1] * 0.02;

      placed(own, [x, y, z], [lean, yaw, roll], [size, size * squash, size]);
      bodyOf(character).add(own, appInk(host), here);
      shades?.add(own, undefined, here);

      for (const side of SIDES) {
        const isLeft = side < 0;

        placed(
          limb,
          [side * chest.reach[0] * 0.92, shoulder, 0.1],
          [
            isLeft ? figure.armLeft : figure.armRight,
            0,
            side * (isLeft ? figure.outLeft : figure.outRight),
          ],
          ONE
        );
        arms.add(held.multiplyMatrices(own, limb), ink, here);
        placed(
          limb,
          [side * 0.17, 0.23, 0.02],
          [isLeft ? figure.legLeft : figure.legRight, 0, 0],
          ONE
        );
        legs.add(held.multiplyMatrices(own, limb), ink, here);
      }

      placed(limb, [0, middle, 0], [slope, 0, 0], reach);
      held.multiplyMatrices(own, limb);
      (isFlat ? flatFaces : faces).add(
        held,
        undefined,
        here,
        atlas.face(figure.face, isPale, mask)
      );

      if (build.chest !== undefined) {
        placed(limb, [0, chest.middle, 0], [0, 0, 0], chest.reach);
        held.multiplyMatrices(own, limb);
      }

      (isFlat ? flatMarks : marks).add(held, undefined, here, atlas.mark(app));
    },
    prop: (name: string, spot: Spot, ink?: number, here = 1) => {
      more.get(name)?.add(put(spot), ink, here);
    },
    reserve: (people: number, pieces: number) => {
      most = Math.max(most, people);

      for (const batch of more.values()) {
        batch.reserve(people * 4);
      }

      for (const batch of bodies.values()) {
        batch.reserve(people);
      }

      shades?.reserve(people);

      for (const batch of [arms, legs]) {
        batch.reserve(people * 2);
      }

      for (const batch of [
        asks,
        broken,
        counts,
        crates,
        faces,
        flatFaces,
        flatMarks,
        marks,
        torn,
      ]) {
        batch.reserve(people);
      }

      for (const batch of [parcels, labels]) {
        batch.reserve(people * 2 + pieces);
      }
    },
    keepGround: () => {
      blobs.keep();
      prints.keep();
    },
    startGround: (dark: number, letters: number) => {
      blobs.reserve(dark);
      prints.reserve(letters);

      if (letters > 0) {
        parent.add(prints.mesh);
      }

      blobs.start();
      prints.start();
    },
    print: (
      at: Vec3,
      [wide, high]: readonly [number, number],
      print: Print,
      ink: number
    ) => {
      prints.add(placed(own, at, FLAT, [wide, high, 1]), ink, 1, print);
    },
    slip: (
      { at, turn }: Omit<Spot, "size">,
      [wide, high]: readonly [number, number],
      print: Print
    ) => {
      slips.add(placed(own, at, turn, [wide, high, 1]), undefined, 1, print);
    },
    tear: (spot: Spot) => {
      torn.add(put(spot));
    },
    undress: () => {
      for (const batch of bodies.values()) {
        parent.remove(batch.mesh);
        batch.dispose();
        all.delete(batch);
      }

      bodies.clear();
    },
  };
};

export type Crowd = ReturnType<typeof createCrowd>;
