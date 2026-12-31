import {
  BufferGeometry,
  DoubleSide,
  Float32BufferAttribute,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  SkinnedMesh,
  Vector3,
} from "three";

import type { createRun } from "@/world/engine/run";

const isSolid = (each: unknown): each is SkinnedMesh =>
  each instanceof SkinnedMesh && each.name !== "glass" && each.visible;

/** All that stands still in a world as it is drawn, in one mesh for a ray to meet. */
export const standingIn = ({ root }: ReturnType<typeof createRun>) => {
  const corners: number[] = [];
  const point = new Vector3();

  root.traverse((each) => {
    if (isSolid(each)) {
      const { count } = each.geometry.getAttribute("position");
      const { index } = each.geometry;

      for (let at = 0; at < (index?.count ?? count); at += 1) {
        each.getVertexPosition(index?.getX(at) ?? at, point);
        corners.push(point.x, point.y, point.z);
      }
    }
  });

  const geometry = new BufferGeometry().setAttribute(
    "position",
    new Float32BufferAttribute(corners, 3)
  );

  return new Mesh(geometry, new MeshBasicMaterial({ side: DoubleSide }));
};

/** The point `at` of each thing that is drawn as one of `names`. */
export const pointsOf = (
  { root }: ReturnType<typeof createRun>,
  names: readonly string[],
  at: readonly [number, number, number]
) => {
  const points: Vector3[] = [];
  const matrix = new Matrix4();

  root.traverse((each) => {
    if (each instanceof InstancedMesh && names.includes(each.name)) {
      for (let index = 0; index < each.count; index += 1) {
        each.getMatrixAt(index, matrix);
        points.push(new Vector3(...at).applyMatrix4(matrix));
      }
    }
  });

  return points;
};
