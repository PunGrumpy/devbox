import {
  BufferAttribute,
  BufferGeometry,
  Euler,
  Matrix4,
  Quaternion,
  Vector3,
} from "three";

import type { Vec2, Vec3 } from "@/world/engine/types";
import { channelsOf, inkAt, mix } from "@/world/town/ink";

/** Gives `geometry` what each of its corners has, by the names that the shaders read it under. */
export const withParts = (
  geometry: BufferGeometry,
  parts: Readonly<Record<string, BufferAttribute>>
) => {
  for (const [name, part] of Object.entries(parts)) {
    geometry.setAttribute(name, part);
  }

  return geometry;
};

/** A part of the picture that holds every sign, from its lower left corner to its upper right one. */
export interface Cell {
  readonly u0: number;
  readonly u1: number;
  readonly v0: number;
  readonly v1: number;
}

/** How something is moved, turned round x, y and z in radians, and scaled. */
export interface Put {
  readonly at?: Vec3;
  readonly scale?: Vec3;
  readonly size?: number;
  readonly turn?: Vec3;
}

/** How a face takes light. */
export interface Glow {
  /** How much is seen through it, as through glass, from 0 to 1. At 0 that is only the holes in its picture. */
  readonly clear?: number;
  /** How much of its own colour it gives off once it is dark, from 0 to 1. */
  readonly glow?: number;
  /** The same at any time of the day. */
  readonly shine?: number;
  /** How much of the colour of its owner it takes. */
  readonly tint?: number;
}

type Paint = (up: number, round: number) => number;

/** What a tone makes of a colour, which may go by how the thing glows. */
export type Toned = (ink: number, look: Glow) => number;

export interface FaceLook extends Glow {
  readonly cell?: Cell;
}

export interface BoxLook extends FaceLook, Put {
  readonly bevel?: number;
  readonly front?: number;
  /** Whether its foot is never seen, so it has none. */
  readonly isOpen?: boolean;
  readonly top?: number;
}

export interface RoundLook extends Glow, Put {
  readonly arc?: number;
  readonly isOpen?: boolean;
  /** Whether it shows its flat sides. */
  readonly isFlat?: boolean;
  readonly paint?: Paint;
}

export interface BarLook extends Glow {
  readonly end?: number;
  readonly sides?: number;
}

const ORIGIN: Vec3 = [0, 0, 0];
const ONE: Vec3 = [1, 1, 1];
const UP = new Vector3(0, 1, 0);
const TURN = Math.PI * 2;
const NONE = 1e-5;
const WHITE = 0xff_ff_ff;
const MOST_SHORT = 65_535;
const BYTE = 255;
const NORMAL = 127;

const COARSE = { bevel: 0.03, rings: 3, round: 0.7, sides: 4 };

const asIs: Toned = (ink) => ink;

const cornerOf = ({ u0, u1, v0, v1 }: Cell, index: number) =>
  [index === 1 || index === 2 ? u1 : u0, index > 1 ? v1 : v0] satisfies Vec2;

const nightOf = ({ glow = 0, shine = 0 }: Glow, least: number) =>
  shine > 0 ? 0.5 + shine / 2 : Math.max(glow, least) * 0.49;

/** How all that a mesher makes looks. */
export interface MesherLook {
  /** How much all of it glows by night at the least, for what goes where no lamp stands. */
  readonly glow?: number;
  /** For a view from far off: no edge thinner than a pixel, and fewer sides to what is round. */
  readonly isCoarse?: boolean;
  /** The colour of every cut edge of a box, so that it looks drawn. */
  readonly line?: number;
  readonly toned?: Toned;
}

/**
 * Puts many small solids into one geometry. Each vertex has its colour by day and by night, how it
 * glows, its place in the picture of the signs, and the part it moves with, so that all that stands in
 * a town is one draw call.
 *
 * A `face` has its corners in the order that turns left where it is seen from. `box`, `cyl` and `ball`
 * are round their own middle, `lathe` stands on its foot: each step of its profile is a radius and a
 * height, from the foot up. A `bar` goes from one point to another, and a `hang` is a line that sags
 * between them. All that is made within `part` moves as one, and `drawn` is how many corners of
 * triangles there are so far. What one sees through is not in what `build` makes: `glass` has it, with the
 * corners of that whole.
 *
 * Every colour goes through `toned`, but for that of a picture.
 */
export const createMesher = (
  white: Vec2,
  { glow: always = 0, isCoarse = false, line, toned = asIs }: MesherLook = {}
) => {
  const places: number[] = [];
  const normals: number[] = [];
  const days: number[] = [];
  const nights: number[] = [];
  const uvs: number[] = [];
  const parts: number[] = [];
  const order: number[] = [];
  const panes: number[] = [];
  const stack = [new Matrix4()];
  const point = new Vector3();
  const facing = new Vector3();
  const along = new Vector3();
  const across = new Vector3();
  let owner = 0;

  const top = () => stack.at(-1) ?? new Matrix4();

  const fewer = (count: number, least: number) =>
    isCoarse
      ? Math.max(Math.min(count, least), Math.round(count * COARSE.round))
      : count;

  const within = (matrix: Matrix4, make: () => void) => {
    stack.push(top().clone().multiply(matrix));
    make();
    stack.pop();
  };

  const group = (
    { at = ORIGIN, scale = ONE, size = 1, turn = ORIGIN }: Put,
    make: () => void
  ) => {
    within(
      new Matrix4().compose(
        new Vector3(...at),
        new Quaternion().setFromEuler(new Euler(...turn)),
        new Vector3(...scale).multiplyScalar(size)
      ),
      make
    );
  };

  const orderOf = ({ clear }: Glow) => (clear === undefined ? order : panes);

  const part = (next: number, make: () => void) => {
    const had = owner;

    owner = next;
    make();
    owner = had;
  };

  const vertex = (
    at: Vec3,
    normal: Vec3,
    ink: number,
    uv: Vec2,
    look: Glow
  ) => {
    const matrix = top();

    point.set(...at).applyMatrix4(matrix);
    facing.set(...normal).transformDirection(matrix);
    places.push(point.x, point.y, point.z);
    normals.push(facing.x * NORMAL, facing.y * NORMAL, facing.z * NORMAL, 0);
    days.push(
      ...channelsOf(inkAt(ink, false)),
      (look.clear === undefined ? (look.tint ?? 0) : 1 - look.clear) * BYTE
    );
    nights.push(...channelsOf(inkAt(ink, true)), nightOf(look, always) * BYTE);
    uvs.push(...uv);
    parts.push(owner);

    return places.length / 3 - 1;
  };

  const face = (corners: readonly Vec3[], ink: number, look: FaceLook = {}) => {
    const [first = ORIGIN, second = ORIGIN, third = ORIGIN] = corners;

    along.set(second[0] - first[0], second[1] - first[1], second[2] - first[2]);
    across.set(third[0] - first[0], third[1] - first[1], third[2] - first[2]);
    along.cross(across).normalize();

    const normal: Vec3 = [along.x, along.y, along.z];
    const { cell } = look;
    const own = cell === undefined && ink !== line ? toned(ink, look) : ink;

    const made = corners.map((corner, index) => {
      const uv: Vec2 = cell === undefined ? white : cornerOf(cell, index);

      return vertex(corner, normal, own, uv, look);
    });

    const [start = 0] = made;

    for (let at = 1; at < made.length - 1; at += 1) {
      orderOf(look).push(start, made[at] ?? 0, made[at + 1] ?? 0);
    }
  };

  const box = ([w, h, d]: Vec3, ink: number, look: BoxLook = {}) => {
    const {
      bevel = 0,
      cell,
      front = ink,
      isOpen = false,
      top: lid = ink,
    } = look;

    const { clear, glow, shine, tint } = look;
    const lit = { clear, glow, shine, tint };
    const half: Vec3 = [w / 2, h / 2, d / 2];

    const cut = isCoarse && bevel < COARSE.bevel ? 0 : Math.min(bevel, ...half);

    const inner: Vec3 = [half[0] - cut, half[1] - cut, half[2] - cut];

    const side = (axis: 0 | 1 | 2, way: 1 | -1) => {
      const next = (axis + 1) % 3;
      const last = (axis + 2) % 3;

      const corners = [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ].map(([one = 0, other = 0]) => {
        const at = [0, 0, 0];

        at[axis] = (half[axis] ?? 0) * way;
        at[next] = (inner[next] ?? 0) * one;
        at[last] = (inner[last] ?? 0) * other;

        return [at[0] ?? 0, at[1] ?? 0, at[2] ?? 0] satisfies Vec3;
      });

      return way > 0 ? corners : corners.toReversed();
    };

    group(look, () => {
      const [x, y, z] = half;
      const [X, Y, Z] = inner;

      face(
        [
          [-X, y, Z],
          [X, y, Z],
          [X, y, -Z],
          [-X, y, -Z],
        ],
        lid,
        lit
      );
      face(
        [
          [-X, -Y, z],
          [X, -Y, z],
          [X, Y, z],
          [-X, Y, z],
        ],
        front,
        { ...lit, cell }
      );
      face(side(2, -1), ink, lit);
      face(side(0, 1), ink, lit);
      face(side(0, -1), ink, lit);

      if (!isOpen) {
        face(side(1, -1), ink, lit);
      }

      if (cut === 0) {
        return;
      }

      const edge = line ?? mix(lid, WHITE, 0.12);
      const corner = line ?? ink;

      for (const way of [1, -1]) {
        face(
          [
            [-X * way, Y, z * way],
            [X * way, Y, z * way],
            [X * way, y, Z * way],
            [-X * way, y, Z * way],
          ],
          edge,
          lit
        );
        face(
          [
            [x * way, Y, Z * way],
            [x * way, Y, -Z * way],
            [X * way, y, -Z * way],
            [X * way, y, Z * way],
          ],
          edge,
          lit
        );
        face(
          [
            [X * way, -Y, z * way],
            [x * way, -Y, Z * way],
            [x * way, Y, Z * way],
            [X * way, Y, z * way],
          ],
          corner,
          lit
        );
        face(
          [
            [-x * way, -Y, Z * way],
            [-X * way, -Y, z * way],
            [-X * way, Y, z * way],
            [-x * way, Y, Z * way],
          ],
          corner,
          lit
        );
        face(
          [
            [X * way, Y, z * way],
            [x * way, Y, Z * way],
            [X * way, y, Z * way],
          ],
          edge,
          lit
        );
        face(
          [
            [-x * way, Y, Z * way],
            [-X * way, Y, z * way],
            [-X * way, y, Z * way],
          ],
          edge,
          lit
        );

        if (!isOpen) {
          face(
            [
              [X * way, -Y, z * way],
              [-X * way, -Y, z * way],
              [-X * way, -y, Z * way],
              [X * way, -y, Z * way],
            ],
            corner,
            lit
          );
          face(
            [
              [x * way, -Y, -Z * way],
              [x * way, -Y, Z * way],
              [X * way, -y, Z * way],
              [X * way, -y, -Z * way],
            ],
            corner,
            lit
          );
        }
      }
    });
  };

  const flatRound = (
    at: (row: number, column: number) => Vec3,
    profile: readonly Vec2[],
    sides: number,
    paint: Paint,
    look: Glow
  ) => {
    for (let row = 0; row < profile.length - 1; row += 1) {
      const [low = 0] = profile[row] ?? [];
      const [high = 0] = profile[row + 1] ?? [];

      for (let column = 0; column < sides; column += 1) {
        const corners = [
          at(row, column),
          ...(low < NONE ? [] : [at(row, column + 1)]),
          at(row + 1, column + 1),
          ...(high < NONE ? [] : [at(row + 1, column)]),
        ];

        face(
          corners,
          paint((row + 0.5) / (profile.length - 1), (column + 0.5) / sides),
          look
        );
      }
    }
  };

  const softRound = (
    at: (row: number, column: number) => Vec3,
    {
      arc,
      profile,
      sides,
    }: { arc: number; profile: readonly Vec2[]; sides: number },
    paint: Paint,
    look: Glow
  ) => {
    const last = profile.length - 1;

    const rows = profile.map((_, row) => {
      const [beforeR = 0, beforeY = 0] = profile[Math.max(0, row - 1)] ?? [];
      const [afterR = 0, afterY = 0] = profile[Math.min(last, row + 1)] ?? [];
      const long = Math.hypot(afterR - beforeR, afterY - beforeY) || 1;
      const out = (afterY - beforeY) / long;
      const lift = (beforeR - afterR) / long;

      return Array.from({ length: sides + 1 }, (__, column) => {
        const angle = (column / sides) * arc;

        return vertex(
          at(row, column),
          [Math.sin(angle) * out, lift, Math.cos(angle) * out],
          toned(paint(row / last, column / sides), look),
          white,
          look
        );
      });
    });

    for (const [row, own] of rows.entries()) {
      const next = rows[row + 1] ?? [];
      const [low = 0] = profile[row] ?? [];
      const [high = 0] = profile[row + 1] ?? [];

      for (let column = 0; column < sides && next.length > 0; column += 1) {
        const [here = 0, right = 0] = own.slice(column);
        const [above = 0, over = 0] = next.slice(column);

        if (low > NONE) {
          orderOf(look).push(here, right, over);
        }

        if (high > NONE) {
          orderOf(look).push(here, over, above);
        }
      }
    }
  };

  const lathe = (
    profile: readonly Vec2[],
    most: number,
    ink: number,
    look: RoundLook = {}
  ) => {
    const sides = fewer(most, COARSE.sides);
    const { arc = TURN, isFlat = false, isOpen = false } = look;
    const paint = look.paint ?? (() => ink);
    const { clear, glow, shine, tint } = look;
    const lit = { clear, glow, shine, tint };

    const at = (row: number, column: number) => {
      const [radius = 0, height = 0] = profile[row] ?? [];
      const angle = (column / sides) * arc;

      return [
        Math.sin(angle) * radius,
        height,
        Math.cos(angle) * radius,
      ] satisfies Vec3;
    };

    group(look, () => {
      if (isFlat) {
        flatRound(at, profile, sides, paint, lit);
      } else {
        softRound(at, { arc, profile, sides }, paint, lit);
      }

      const [radius = 0] = profile.at(-1) ?? [];

      if (!isOpen && radius > NONE) {
        face(
          Array.from({ length: sides }, (_, column) =>
            at(profile.length - 1, column)
          ),
          paint(1, 0),
          lit
        );
      }
    });
  };

  const cyl = (
    radius: number,
    height: number,
    ink: number,
    look: RoundLook & {
      readonly end?: number;
      readonly sides?: number;
      readonly top?: number;
    } = {}
  ) => {
    const { end = radius, isFlat = true, sides = 10, top: lid } = look;

    lathe(
      [
        [radius, -height / 2],
        [end, height / 2],
      ],
      sides,
      ink,
      {
        ...look,
        isFlat,
        isOpen: lid !== undefined || look.isOpen === true,
      }
    );

    if (lid !== undefined) {
      const corners = fewer(sides, COARSE.sides);

      group(look, () => {
        face(
          Array.from({ length: corners }, (_, column) => {
            const angle = (column / corners) * TURN;

            return [
              Math.sin(angle) * end,
              height / 2,
              Math.cos(angle) * end,
            ] satisfies Vec3;
          }),
          lid,
          look
        );
      });
    }
  };

  const ball = (
    radius: number,
    ink: number,
    look: RoundLook & { readonly rings?: number; readonly sides?: number } = {}
  ) => {
    const { sides = 12 } = look;
    const rings = fewer(look.rings ?? 8, COARSE.rings);

    const profile = Array.from({ length: rings + 1 }, (_, ring) => {
      const angle = (ring / rings - 0.5) * Math.PI;
      const isEnd = ring === 0 || ring === rings;

      return [
        isEnd ? 0 : Math.cos(angle) * radius,
        Math.sin(angle) * radius,
      ] satisfies Vec2;
    });

    lathe(profile, sides, ink, { ...look, isOpen: true });
  };

  const bar = (
    from: Vec3,
    to: Vec3,
    radius: number,
    ink: number,
    { end = radius, sides = 5, ...look }: BarLook = {}
  ) => {
    const way = new Vector3(...to).sub(new Vector3(...from));
    const long = way.length();

    const middle = new Vector3(...from).addScaledVector(way, 0.5);

    within(
      new Matrix4().compose(
        middle,
        new Quaternion().setFromUnitVectors(UP, way.normalize()),
        new Vector3(1, 1, 1)
      ),
      () => {
        cyl(radius, long, ink, { ...look, end, isFlat: false, sides });
      }
    );
  };

  const hang = (
    from: Vec3,
    to: Vec3,
    {
      ink,
      radius,
      sag,
      steps,
    }: {
      readonly ink: number;
      readonly radius: number;
      readonly sag: number;
      readonly steps: number;
    }
  ) => {
    const points = Array.from({ length: steps + 1 }, (_, index) =>
      hangAt(from, to, sag, index / steps)
    );

    for (const [index, end] of points.entries()) {
      const start = points[index - 1];

      if (start !== undefined) {
        bar(start, end, radius, ink, { sides: 3 });
      }
    }
  };

  const cloth = (
    [wide, long]: Vec2,
    at: (across: number, down: number) => Vec3,
    paint: (strip: number) => number,
    look: Glow = {}
  ) => {
    for (let strip = 0; strip < wide; strip += 1) {
      for (let row = 0; row < long; row += 1) {
        const left = strip / wide;
        const right = (strip + 1) / wide;
        const back = row / long;
        const front = (row + 1) / long;

        face(
          [at(left, front), at(right, front), at(right, back), at(left, back)],
          paint(strip),
          look
        );
      }
    }
  };

  const sign = (
    wide: number,
    high: number,
    cell: Cell,
    look: Glow & Put = {}
  ) => {
    const { glow, shine, tint } = look;

    group(look, () => {
      face(
        [
          [-wide / 2, -high / 2, 0],
          [wide / 2, -high / 2, 0],
          [wide / 2, high / 2, 0],
          [-wide / 2, high / 2, 0],
        ],
        WHITE,
        { cell, glow, shine, tint }
      );
    });
  };

  return {
    ball,
    bar,
    box,
    cloth,
    cyl,
    face,
    group,
    hang,
    lathe,
    part,
    sign,
    build: () => {
      const count = places.length / 3;
      const geometry = new BufferGeometry();
      const weights = new Uint8Array(count * 4);
      const owners = new Uint16Array(count * 4);

      for (const [index, each] of parts.entries()) {
        owners[index * 4] = each;
        weights[index * 4] = BYTE;
      }

      withParts(geometry, {
        aDay: new BufferAttribute(new Uint8Array(days), 4, true),
        aNight: new BufferAttribute(new Uint8Array(nights), 4, true),
        normal: new BufferAttribute(new Int8Array(normals), 4, true),
        position: new BufferAttribute(new Float32Array(places), 3),
        uv: new BufferAttribute(new Float32Array(uvs), 2),
      });

      if (parts.some((each) => each > 0)) {
        withParts(geometry, {
          skinIndex: new BufferAttribute(owners, 4),
          skinWeight: new BufferAttribute(weights, 4, true),
        });
      }

      geometry.setIndex(
        new BufferAttribute(
          count > MOST_SHORT ? new Uint32Array(order) : new Uint16Array(order),
          1
        )
      );

      return geometry;
    },
    drawn: () => order.length + panes.length,
    glass: (whole: BufferGeometry) => {
      if (panes.length === 0) {
        return null;
      }

      const geometry = new BufferGeometry();

      geometry.attributes = whole.attributes;
      geometry.setIndex(panes);

      return geometry;
    },
  };
};

export type Mesher = ReturnType<typeof createMesher>;

/** The point at `part` of a line that hangs from one point to another. */
export const hangAt = (from: Vec3, to: Vec3, sag: number, part: number) =>
  [
    from[0] + (to[0] - from[0]) * part,
    from[1] + (to[1] - from[1]) * part - sag * 4 * part * (1 - part),
    from[2] + (to[2] - from[2]) * part,
  ] satisfies Vec3;
