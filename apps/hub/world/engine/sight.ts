import { Box3, Raycaster, Vector2, Vector3 } from "three";
import type { PerspectiveCamera } from "three";

import { cornersOf } from "@/world/engine/eye";
import type { Outline, Point } from "@/world/engine/labels";
import type { Actor, Box, Place, Vec3 } from "@/world/engine/types";

/** What a person points at or goes to: somebody by its key, or a place by its id. */
export type Target =
  | { readonly key: string; readonly kind: "folk" }
  | { readonly id: string; readonly kind: "place" };

/** Whether two targets are the same. */
export const isSameTarget = (one: Target | null, other: Target | null) => {
  if (one === null || other === null) {
    return one === other;
  }

  return one.kind === "folk"
    ? other.kind === "folk" && one.key === other.key
    : other.kind === "place" && one.id === other.id;
};

const half = (points: Outline) => {
  const kept: Point[] = [];

  for (const { x, y } of points) {
    for (;;) {
      const last = kept.at(-1);
      const before = kept.at(-2);

      if (
        last === undefined ||
        before === undefined ||
        (last.x - before.x) * (y - before.y) >
          (last.y - before.y) * (x - before.x)
      ) {
        break;
      }

      kept.pop();
    }

    kept.push({ x, y });
  }

  return kept.slice(0, -1);
};

const round = (points: Outline) => {
  const across = points.toSorted(
    (one, other) => one.x - other.x || one.y - other.y
  );

  return [...half(across), ...half(across.toReversed())] satisfies Outline;
};

/** How large somebody is to a pointer. */
export type BodyOf = (actor: Actor) => {
  readonly middle: number;
  readonly radius: number;
};

/** Where a point or a box of the world is on the canvas, and what is under a point of the canvas. */
export const createSight = () => {
  const ray = new Raycaster();
  const point = new Vector3();
  const corner = new Vector2();
  const box = new Box3();
  let size = { high: 1, wide: 1 };

  const project = ([x, y, z]: Vec3, camera: PerspectiveCamera) => {
    point.set(x, y, z).project(camera);

    return {
      x: ((point.x + 1) / 2) * size.wide,
      y: ((1 - point.y) / 2) * size.high,
    };
  };

  const folkUnder = (
    actors: readonly Actor[],
    body: (actor: Actor) => { readonly middle: number; readonly radius: number }
  ) => {
    let nearest = Number.POSITIVE_INFINITY;
    let found: string | null = null;

    for (const actor of actors) {
      const { middle, radius } = body(actor);

      point.set(actor.x, actor.y + middle, actor.z);

      const off = ray.ray.distanceSqToPoint(point);
      const far = point.distanceToSquared(ray.ray.origin);

      if (off < radius * radius && far < nearest) {
        nearest = far;
        found = actor.key;
      }
    }

    return found;
  };

  const placeUnder = (places: readonly Place[]) => {
    let nearest = Number.POSITIVE_INFINITY;
    let found: string | null = null;

    for (const { box: own, id } of places) {
      box.min.set(...own.min);
      box.max.set(...own.max);

      const hit = ray.ray.intersectBox(box, point);
      const far = hit?.distanceToSquared(ray.ray.origin) ?? nearest;

      if (far < nearest) {
        nearest = far;
        found = id;
      }
    }

    return found;
  };

  return {
    project,
    areaOf: ({ max, min }: Box, camera: PerspectiveCamera) => {
      const xs: number[] = [];
      const ys: number[] = [];

      for (const x of [min[0], max[0]]) {
        for (const y of [min[1], max[1]]) {
          const at = project([x, y, max[2]], camera);

          xs.push(at.x);
          ys.push(at.y);
        }
      }

      const x = Math.min(...xs);
      const y = Math.min(...ys);

      return { h: Math.max(...ys) - y, w: Math.max(...xs) - x, x, y };
    },
    outlineOf: (own: Box, camera: PerspectiveCamera) =>
      round(cornersOf(own).map((each) => project(each, camera))),
    resize: (wide: number, high: number) => {
      size = { high, wide };
    },
    size: () => size,
    under: (
      at: { readonly x: number; readonly y: number },
      camera: PerspectiveCamera,
      {
        actors,
        body,
        places,
      }: {
        readonly actors: readonly Actor[];
        readonly body: BodyOf;
        readonly places: readonly Place[];
      }
    ) => {
      corner.set((at.x / size.wide) * 2 - 1, 1 - (at.y / size.high) * 2);
      ray.setFromCamera(corner, camera);

      const key = folkUnder(actors, body);

      if (key !== null) {
        return { key, kind: "folk" } satisfies Target;
      }

      const id = placeUnder(places);

      return id === null ? null : ({ id, kind: "place" } satisfies Target);
    },
  };
};

export type Sight = ReturnType<typeof createSight>;
