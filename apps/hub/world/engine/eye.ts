import { Frustum, Matrix4, PerspectiveCamera, Vector3 } from "three";

import { clamp } from "@/world/engine/motion";
import type { Box, Lens, Vec3 } from "@/world/engine/types";

/** The part of the canvas that nothing lies over, in pixels from each edge. */
export interface Room {
  readonly bottom: number;
  readonly left: number;
  readonly right: number;
  readonly top: number;
}

const KEYS = ["far", "pitch", "x", "y", "yaw", "z"] as const;

type Key = (typeof KEYS)[number];

type View = Record<Key, number>;

const PACE = 10.5;
const NEAREST = 5.7;
const EPS = { move: 1e-3, turn: 1e-4 };
const MOST = { pitch: 0.2, yaw: 0.5 };
const GIVES = { pitch: 0.0028, yaw: 0.0042 };
const RETURNS = 3.2;
const NARROW = 0.9;
const SIDES = 4;
const FURTHEST = 200;
const WELL = 1.08;

const nothing = () =>
  ({ far: 0, pitch: 0, x: 0, y: 0, yaw: 0, z: 0 }) satisfies View;

const soft = (value: number, most: number) => most * Math.tanh(value / most);

/** The eight corners of a box. */
export const cornersOf = ({ max, min }: Box) =>
  [min[0], max[0]].flatMap((x) =>
    [min[1], max[1]].flatMap((y) =>
      [min[2], max[2]].map((z) => [x, y, z] satisfies Vec3)
    )
  );

interface Reach {
  readonly high: number;
  readonly low: number;
}

const reachOf = (
  points: readonly Vector3[],
  axis: Vector3,
  back: Vector3,
  { high, low }: Reach
) => {
  let up = Number.NEGATIVE_INFINITY;
  let down = Number.NEGATIVE_INFINITY;

  for (const point of points) {
    const across = point.dot(axis);
    const near = point.dot(back);

    up = Math.max(up, across + high * near);
    down = Math.max(down, -across - low * near);
  }

  const far = (up + down) / (high - low);

  return { down, far, up };
};

const middleOf = (
  { down, up }: { readonly down: number; readonly up: number },
  { high, low }: Reach,
  far: number
) => (up - high * far - low * far - down) / 2;

const write = (camera: PerspectiveCamera, view: View) => {
  const { far, x, y, yaw, z } = view;
  const pitch = clamp(view.pitch, 0.2, 1.35);

  camera.position.set(
    x + Math.sin(yaw) * Math.cos(pitch) * far,
    y + Math.sin(pitch) * far,
    z + Math.cos(yaw) * Math.cos(pitch) * far
  );
  camera.lookAt(x, y, z);
  camera.near = Math.max(1, far * 0.25);
  camera.far = far * 2.6 + 60;
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
};

const GIVE = 8;
const FULL = 0.8;

/** What the camera is to show: all of the world, or a box in it from nearer by. */
export type Sight = Box | null;

/**
 * The camera. It starts and stops softly from wherever it is and at whatever speed it has, so it can
 * be sent elsewhere at any moment. A person can turn it a little with a drag, which pulls the harder
 * the further round it is, and it turns back by itself.
 *
 * `ahead` is the camera as it will be once it is there, `left` how far it still has to go, and `step`
 * says whether it moved. `frame` has the whole of the world be `points`, and stays where it is while
 * they fill its view well. From nearer by it keeps to a room of its own.
 */
export const createEye = (lens: Lens) => {
  const camera = new PerspectiveCamera(lens.fov, 1, 1, 600);
  const probe = new PerspectiveCamera(lens.fov, 1, 1, 600);
  const frustum = new Frustum();
  const matrix = new Matrix4();
  const at: View = { ...nothing(), far: 60, pitch: lens.pitch, yaw: -lens.yaw };
  const speed = nothing();
  const force = nothing();
  const swing = { pitch: 0, yaw: 0 };
  let goal: View = { ...at };
  let hull: readonly Vec3[] = [];
  let isHeld = false;
  let room: Room = { bottom: 0, left: 0, right: 0, top: 0 };
  let nearRoom = room;
  let sight: Sight = null;
  let size = { high: 1, wide: 1 };

  const fit = (
    corners: readonly Vec3[],
    {
      free,
      least,
      pitch,
      yaw,
    }: { free: Room; least: number; pitch: number; yaw: number }
  ) => {
    const points = corners.map((corner) => new Vector3(...corner));
    const right = new Vector3(Math.cos(yaw), 0, -Math.sin(yaw));

    const back = new Vector3(
      Math.sin(yaw) * Math.cos(pitch),
      Math.sin(pitch),
      Math.cos(yaw) * Math.cos(pitch)
    );

    const up = new Vector3().crossVectors(back, right);
    const half = size.high / 2;
    const slope = Math.tan((lens.fov * Math.PI) / 360) / half;

    const across = {
      high: (size.wide / 2 - free.right) * slope,
      low: -(size.wide / 2 - free.left) * slope,
    };

    const along = {
      high: (half - free.top) * slope,
      low: -(half - free.bottom) * slope,
    };

    const wide = reachOf(points, right, back, across);
    const tall = reachOf(points, up, back, along);
    const depth = Math.max(wide.far, tall.far);

    const eye = right
      .multiplyScalar(middleOf(wide, across, depth))
      .addScaledVector(up, middleOf(tall, along, depth))
      .addScaledVector(back, depth);

    const far = (eye.y - 0.6) / Math.sin(pitch);
    const { x, y, z } = eye.addScaledVector(back, -far);

    return {
      pitch,
      x,
      y,
      yaw,
      z,
      far: Math.max(least, far),
    } satisfies View;
  };

  const aim = () => {
    const isNarrow = size.wide / size.high < NARROW;
    const yaw = isNarrow ? -lens.narrow : -lens.yaw;

    if (sight !== null) {
      goal = fit(cornersOf(sight), {
        free: nearRoom,
        least: NEAREST / (2 * Math.tan((lens.fov * Math.PI) / 360)),
        pitch: lens.pitch * 0.95,
        yaw: yaw * 0.92,
      });
    } else if (hull.length > 0) {
      goal = fit(hull, { free: room, least: 0, pitch: lens.pitch, yaw });
    }
  };

  const isFull = () => {
    write(probe, goal);

    const across: number[] = [];
    const down: number[] = [];

    for (const point of hull) {
      const { x, y } = new Vector3(...point).project(probe);

      across.push(((x + 1) / 2) * size.wide);
      down.push(((1 - y) / 2) * size.high);
    }

    const left = Math.min(...across) - room.left;
    const right = size.wide - room.right - Math.max(...across);
    const top = Math.min(...down) - room.top;
    const bottom = size.high - room.bottom - Math.max(...down);
    const wide = size.wide - room.left - room.right;
    const high = size.high - room.top - room.bottom;

    return (
      Math.min(left, right, top, bottom) > -GIVE &&
      Math.min((left + right) / wide, (top + bottom) / high) < 1 - FULL
    );
  };

  const seen = () => ({
    ...at,
    pitch: at.pitch + swing.pitch,
    yaw: at.yaw + swing.yaw,
  });

  const step = (key: Key, dt: number) => {
    const off = at[key] - goal[key];
    const eps = key === "yaw" || key === "pitch" ? EPS.turn : EPS.move;

    if (off === 0) {
      return false;
    }

    if (Math.abs(off) < eps && Math.abs(speed[key]) < eps) {
      at[key] = goal[key];
      speed[key] = 0;
      force[key] = 0;

      return true;
    }

    const second = speed[key] + PACE * off;
    const third = force[key] + 2 * PACE * speed[key] + PACE * PACE * off;
    const fades = Math.exp(-PACE * dt);
    const now = (off + second * dt + (third * dt * dt) / 2) * fades;
    const fast = (second + third * dt) * fades - PACE * now;

    at[key] = goal[key] + now;
    speed[key] = fast;
    force[key] = third * fades - 2 * PACE * fast - PACE * PACE * now;

    return true;
  };

  const turnBack = (dt: number) => {
    if (isHeld || (swing.pitch === 0 && swing.yaw === 0)) {
      return isHeld;
    }

    const left = Math.exp(-dt * RETURNS);

    swing.pitch *= left;
    swing.yaw *= left;

    if (Math.abs(swing.pitch) + Math.abs(swing.yaw) < EPS.turn * 4) {
      swing.pitch = 0;
      swing.yaw = 0;
    }

    return true;
  };

  return {
    camera,
    ahead: () => {
      write(probe, goal);

      return probe;
    },
    cut: () => {
      Object.assign(at, goal);
      Object.assign(speed, nothing());
      Object.assign(force, nothing());
      Object.assign(swing, { pitch: 0, yaw: 0 });
      write(camera, at);
    },
    frame: (points: readonly Vec3[]) => {
      hull = points;

      if (sight !== null || !isFull()) {
        aim();
      }
    },
    hold: (on: boolean) => {
      isHeld = on;
    },
    left: () =>
      Math.hypot(at.x - goal.x, at.y - goal.y, at.z - goal.z) / goal.far +
      Math.abs(Math.log(at.far / goal.far)) +
      Math.abs(at.yaw - goal.yaw),
    look: (next: Sight) => {
      sight = next;
      aim();
    },
    out: (start: Vec3, way: Vec3, wide: number) => {
      const from = new Vector3(...start);
      const goes = new Vector3(...way);

      frustum.setFromProjectionMatrix(
        matrix.multiplyMatrices(
          camera.projectionMatrix,
          camera.matrixWorldInverse
        )
      );

      return Math.min(
        FURTHEST,
        ...frustum.planes.slice(0, SIDES).map((plane) => {
          const nears = -plane.normal.dot(goes);

          return nears > 0
            ? (Math.max(0, plane.distanceToPoint(from) + wide) * WELL) / nears
            : FURTHEST;
        })
      );
    },
    resize: (wide: number, high: number, free: Room, near = free) => {
      size = { high: Math.max(1, high), wide: Math.max(1, wide) };
      room = free;
      nearRoom = near;

      for (const each of [camera, probe]) {
        each.aspect = size.wide / size.high;
      }

      aim();
      write(camera, seen());
    },
    step: (dt: number) => {
      const moved = KEYS.map((key) => step(key, dt));
      const isTurned = turnBack(dt);

      if (isTurned || moved.includes(true)) {
        write(camera, seen());

        return true;
      }

      return false;
    },
    turn: (dx: number, dy: number) => {
      swing.yaw = soft(swing.yaw - dx * GIVES.yaw, MOST.yaw);
      swing.pitch = soft(swing.pitch + dy * GIVES.pitch, MOST.pitch);
    },
    yaw: () => at.yaw + swing.yaw,
  };
};

export type Eye = ReturnType<typeof createEye>;
