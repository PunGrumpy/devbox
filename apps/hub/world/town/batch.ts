import {
  Color,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  InstancedMesh,
  Mesh,
  PlaneGeometry,
} from "three";
import type { BufferGeometry, Material, Matrix4 } from "three";

import type { Vec3 } from "@/world/engine/types";
import { withParts } from "@/world/town/mesher";
import type { Cell } from "@/world/town/mesher";

const inks = new Map<number, Color>();

const inkOf = (hex: number) => {
  const had = inks.get(hex);

  if (had !== undefined) {
    return had;
  }

  const ink = new Color(hex);

  inks.set(hex, ink);

  return ink;
};

const spread = (count: number, size: number) =>
  new InstancedBufferAttribute(new Float32Array(count * size), size).setUsage(
    DynamicDrawUsage
  );

const sent = (attribute: InstancedBufferAttribute, count: number, from = 0) => {
  attribute.clearUpdateRanges();
  attribute.addUpdateRange(
    from * attribute.itemSize,
    (count - from) * attribute.itemSize
  );
  attribute.needsUpdate = true;
};

/**
 * How a batch is drawn. With a `depth` its things throw a shadow, with `isShade` one sees nothing of them
 * but that, and with `isCut` each has a picture.
 */
export interface Drawn {
  readonly depth?: Material;
  readonly isCut?: boolean;
  readonly isShade?: boolean;
  readonly material: Material;
  readonly most: number;
  readonly name: string;
}

const WHITE = 0xff_ff_ff;

/**
 * Many of one thing in one draw call. Each frame starts from none: `add` puts one down, and `end` sends
 * what there is. What is there at `keep` stays for every frame until `start`. `reserve` makes room for
 * more, and is not for within a frame.
 */
export const createBatch = (
  geometry: BufferGeometry,
  { depth, isCut = false, isShade = false, material, most, name }: Drawn
) => {
  const mesh = new InstancedMesh(geometry, material, most);
  let ink = spread(most, 4);
  let cell = isCut ? spread(most, 4) : null;
  let count = 0;
  let shown = 0;
  let fixed = 0;
  let isSent = false;
  let room = most;

  const attach = () => {
    withParts(geometry, { iInk: ink });

    if (cell !== null) {
      withParts(geometry, { iCell: cell });
    }
  };

  attach();
  mesh.name = name;
  mesh.frustumCulled = false;
  mesh.castShadow = depth !== undefined;
  mesh.receiveShadow = true;
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);

  if (depth !== undefined) {
    mesh.customDepthMaterial = depth;
  }

  if (isShade) {
    mesh.onBeforeShadow = () => {
      mesh.count = shown;
    };

    mesh.onAfterShadow = () => {
      mesh.count = 0;
    };
  }

  return {
    mesh,
    add: (
      matrix: Matrix4,
      hex = WHITE,
      here = 1,
      print: Cell | null = null
    ) => {
      if (count >= room) {
        return;
      }

      const { b, g, r } = inkOf(hex);

      mesh.setMatrixAt(count, matrix);
      mesh.instanceMatrix.needsUpdate = true;
      ink.setXYZW(count, r, g, b, here);

      if (print !== null) {
        cell?.setXYZW(count, print.u0, print.v0, print.u1, print.v1);
      }

      count += 1;
    },
    dispose: () => {
      geometry.dispose();
      mesh.dispose();
    },
    end: () => {
      shown = count;
      mesh.count = isShade ? 0 : count;
      mesh.visible = count > 0;

      const from = isSent ? fixed : 0;

      if (count > from) {
        sent(mesh.instanceMatrix, count, from);
        sent(ink, count, from);

        if (cell !== null) {
          sent(cell, count, from);
        }
      }

      isSent = true;
      count = fixed;
    },
    keep: () => {
      fixed = count;
      isSent = false;
    },
    reserve: (wanted: number) => {
      if (wanted <= room) {
        return;
      }

      room = Math.ceil(wanted * 1.5);
      geometry.dispose();
      mesh.dispose();
      mesh.instanceMatrix = spread(room, 16);
      ink = spread(room, 4);
      cell = isCut ? spread(room, 4) : null;
      attach();
    },
    start: () => {
      count = 0;
      fixed = 0;
    },
  };
};

export type Batch = ReturnType<typeof createBatch>;

/**
 * The soft lights round bulbs and signs: discs that always face the viewer, in one draw call. `start` is
 * from none, with room for so many, and `keep` keeps what is there for every frame to come.
 */
export const createHalos = (material: Material) => {
  const plane = new PlaneGeometry(1, 1);
  let geometry = new InstancedBufferGeometry();
  let room = 0;
  let at = spread(0, 4);
  let ink = spread(0, 4);
  let count = 0;
  let fixed = 0;

  const mesh = new Mesh(geometry, material);

  mesh.frustumCulled = false;
  mesh.renderOrder = 5;
  mesh.name = "halos";

  return {
    mesh,
    add: (
      [x, y, z]: Vec3,
      {
        always = false,
        hex,
        power,
        size,
      }: {
        readonly always?: boolean;
        readonly hex: number;
        readonly power: number;
        readonly size: number;
      }
    ) => {
      if (count < room) {
        const { b, g, r } = inkOf(hex);

        at.setXYZW(count, x, y, z, size);
        ink.setXYZW(count, r, g, b, always ? 2 + power : power);
        count += 1;
      }
    },
    dispose: () => {
      geometry.dispose();
      plane.dispose();
    },
    end: () => {
      geometry.instanceCount = count;
      mesh.visible = count > 0;
      sent(at, count);
      sent(ink, count);
      count = fixed;
    },
    keep: () => {
      fixed = count;
    },
    start: (wanted: number) => {
      count = 0;
      fixed = 0;

      if (wanted > room) {
        room = Math.ceil(wanted * 1.25);
        geometry.dispose();
        geometry = new InstancedBufferGeometry();
        geometry.setAttribute("position", plane.getAttribute("position"));
        geometry.setIndex(plane.getIndex());
        at = spread(room, 4);
        ink = spread(room, 4);
        withParts(geometry, { iAt: at, iInk: ink });
        mesh.geometry = geometry;
      }
    },
  };
};

export type Halos = ReturnType<typeof createHalos>;
