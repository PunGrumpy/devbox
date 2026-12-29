import type { Vec2, Vec3 } from "@/world/engine/types";
import type { ControlAtlas, PictureId } from "@/world/control/atlas";
import { groundAt, TURN } from "@/world/control/frame";
import { ROOM } from "@/world/control/palette";
import { shade } from "@/world/town/ink";
import type { Kit, Motion } from "@/world/town/kit";
import type { Cell, FaceLook, Glow, Mesher } from "@/world/town/mesher";

/** A motion of a thing that is turned by `yaw` where it stands. */
export type Turned = (yaw: number) => Motion;

/** What an arc is like: from one angle to another, as a clock goes, and round nothing where `inner` is 0. */
export interface Arc {
  readonly from: number;
  readonly inner: number;
  readonly outer: number;
  readonly steps: number;
  readonly to: number;
}

interface Inks extends Glow {
  readonly ends?: number;
  readonly inside?: number;
  readonly outside?: number;
  readonly top: number;
}

/** A point of a round, by an angle that starts at the back. */
export const onArc = (far: number, angle: number, y: number) =>
  [Math.sin(angle) * far, y, -Math.cos(angle) * far] satisfies Vec3;

const partOf = ({ u0, u1, v0, v1 }: Cell, from: number, to: number) =>
  ({
    u0: u0 + (u1 - u0) * from,
    u1: u0 + (u1 - u0) * to,
    v0,
    v1,
  }) satisfies Cell;

/** The round things of the room, which no town has. Each is about the middle of where it is made. */
export const roundsOf = (m: Mesher) => {
  /** A piece of a ring, from `low` to `high`. */
  const arc = (
    { from, inner, outer, steps, to }: Arc,
    [low, high]: Vec2,
    { ends, inside, outside, top, ...look }: Inks
  ) => {
    const angle = (step: number) => from + ((to - from) * step) / steps;

    for (let step = 0; step < steps; step += 1) {
      const [a, b] = [angle(step), angle(step + 1)];

      m.face(
        inner === 0
          ? [[0, high, 0], onArc(outer, b, high), onArc(outer, a, high)]
          : [
              onArc(inner, a, high),
              onArc(inner, b, high),
              onArc(outer, b, high),
              onArc(outer, a, high),
            ],
        top,
        look
      );

      if (outside !== undefined && low !== high) {
        m.face(
          [
            onArc(outer, b, low),
            onArc(outer, a, low),
            onArc(outer, a, high),
            onArc(outer, b, high),
          ],
          outside,
          look
        );
      }

      if (inside !== undefined && inner > 0) {
        m.face(
          [
            onArc(inner, a, low),
            onArc(inner, b, low),
            onArc(inner, b, high),
            onArc(inner, a, high),
          ],
          inside,
          look
        );
      }
    }

    if (ends !== undefined) {
      const end = (at: number) =>
        [
          onArc(outer, at, low),
          onArc(inner, at, low),
          onArc(inner, at, high),
          onArc(outer, at, high),
        ] satisfies readonly Vec3[];

      m.face(end(from), ends, look);
      m.face(end(to).toReversed(), ends, look);
    }
  };

  /** A slope round the middle, from one ring to another, as the panel of a console is. */
  const slope = (
    { from, steps, to }: Pick<Arc, "from" | "steps" | "to">,
    [near, low]: Vec2,
    [far, high]: Vec2,
    ink: number,
    look: FaceLook = {}
  ) => {
    for (let step = 0; step < steps; step += 1) {
      const a = from + ((to - from) * step) / steps;
      const b = from + ((to - from) * (step + 1)) / steps;

      m.face(
        [
          onArc(near, a, low),
          onArc(near, b, low),
          onArc(far, b, high),
          onArc(far, a, high),
        ],
        ink,
        {
          ...look,
          cell:
            look.cell === undefined
              ? undefined
              : partOf(look.cell, step / steps, (step + 1) / steps),
        }
      );
    }
  };

  /** A tube that goes round. */
  const bow = (
    { from, steps, to }: Pick<Arc, "from" | "steps" | "to">,
    [far, y]: Vec2,
    radius: number,
    ink: number,
    look: Glow = {}
  ) => {
    for (let step = 0; step < steps; step += 1) {
      m.bar(
        onArc(far, from + ((to - from) * step) / steps, y),
        onArc(far, from + ((to - from) * (step + 1)) / steps, y),
        radius,
        ink,
        look
      );
    }
  };

  /** A picture that goes round the outside of a drum, with its middle to the viewer. */
  const wrap = (
    cell: Cell,
    [radius, half]: Vec2,
    [low, high]: Vec2,
    ink: number,
    look: Glow = {},
    steps = 10
  ) => {
    const at = (part: number, y: number) =>
      [
        Math.sin((part * 2 - 1) * half) * radius,
        y,
        Math.cos((part * 2 - 1) * half) * radius,
      ] satisfies Vec3;

    for (let step = 0; step < steps; step += 1) {
      const [a, b] = [step / steps, (step + 1) / steps];

      m.face([at(a, low), at(b, low), at(b, high), at(a, high)], ink, {
        ...look,
        cell: partOf(cell, a, b),
      });
    }
  };

  return { arc, bow, slope, wrap };
};

export type Rounds = ReturnType<typeof roundsOf>;

interface Written extends Glow {
  readonly at: Vec3;
  readonly high: number;
  readonly ink: number;
  readonly most: number;
  readonly turn?: Vec3;
}

/** Where a thing stands in the room and how it is turned. */
export interface Spot {
  readonly turn?: number;
  readonly u: number;
  readonly v: number;
  readonly y?: number;
}

/**
 * What mission control is built with. All of a `stand` is made as if it stood in the middle and looked at
 * the viewer: its solids, its lights and what moves on it go to where it is.
 */
export const createControlKit = (kit: Kit, atlas: ControlAtlas) => {
  const { m } = kit;
  const rounds = roundsOf(m);

  const flat = (
    [wide, high]: Vec2,
    ink: number,
    { at, turn, ...look }: FaceLook & { readonly at: Vec3; turn?: Vec3 }
  ) => {
    m.group({ at, turn }, () => {
      m.face(
        [
          [-wide / 2, -high / 2, 0],
          [wide / 2, -high / 2, 0],
          [wide / 2, high / 2, 0],
          [-wide / 2, high / 2, 0],
        ],
        ink,
        look
      );
    });
  };

  const picture = (
    id: PictureId,
    size: Vec2,
    { ink = 0xff_ff_ff, ...look }: Glow & {
      readonly at: Vec3;
      readonly ink?: number;
      readonly turn?: Vec3;
    }
  ) => {
    flat(size, ink, { ...look, cell: atlas.picture(id) });
  };

  const written = (text: string, { at, high, ink, most, turn, ...look }: Written) => {
    const print = atlas.letters(text);
    const tall = Math.min(high, most / print.ratio);

    flat([tall * print.ratio, tall], ink, { ...look, at, cell: print, turn });

    return tall * print.ratio;
  };

  const leaf = (from: Vec3, to: Vec3, wide: number, ink: number) => {
    const [x, y, z] = from;
    const [X, Y, Z] = to;
    const long = Math.hypot(X - x, Z - z) || 1;
    const side = [((Z - z) / long) * wide, (-(X - x) / long) * wide] as const;

    const middle = [
      (x + X) / 2,
      (y + Y) / 2 + wide * 0.5,
      (z + Z) / 2,
    ] as const;

    const edge = (way: number) =>
      [
        middle[0] + side[0] * way,
        middle[1] - wide * 0.24,
        middle[2] + side[1] * way,
      ] satisfies Vec3;

    for (const [one, other, by] of [
      [edge(-1), middle, 1],
      [middle, edge(1), 0.86],
    ] as const) {
      const corners = [from, one, to, other] as const;

      m.face(corners, shade(ink, by));
      m.face(corners.toReversed(), shade(ink, by * 0.82));
    }
  };

  const plant = ([x, y, z]: Vec3, high: number, seed = 0, pot = ROOM.ivory) => {
    const size = high * 0.2;

    m.cyl(size * 0.72, size, pot, {
      at: [x, y + size / 2, z],
      end: size,
      sides: 9,
      top: ROOM.coffee,
    });

    for (let index = 0; index < 9; index += 1) {
      const angle = seed + index * 2.4;
      const up = 0.5 + ((index * 7) % 9) * 0.06;
      const out = 0.42 - up * 0.16;

      leaf(
        [x, y + size * 0.9, z],
        [
          x + Math.sin(angle) * out * high,
          y + up * high,
          z + Math.cos(angle) * out * high,
        ],
        high * 0.12,
        index % 2 === 0 ? ROOM.leaf : ROOM.leafDark
      );
    }
  };

  const stand = (
    { turn = 0, u, v, y: foot = 0 }: Spot,
    make: (own: Omit<Kit, "atlas">) => void
  ) => {
    const yaw = turn - TURN;
    const [x, z] = groundAt(u, v);
    const later: (() => void)[] = [];

    const at = ([right, up, front]: Vec3) =>
      [
        x + Math.cos(yaw) * right + Math.sin(yaw) * front,
        foot + up,
        z - Math.sin(yaw) * right + Math.cos(yaw) * front,
      ] satisfies Vec3;

    const flatAt = ([right, front]: Vec2) => {
      const [atX, , atZ] = at([right, 0, front]);

      return [atX, atZ] satisfies Vec2;
    };

    m.group({ at: [x, foot, z], turn: [0, yaw, 0] }, () => {
      make({
        ...kit,
        blot: (of, size, power, y = 0) => {
          kit.blot(flatAt(of), size, power, foot + y);
        },
        halo: (of, size, ink, power) => {
          kit.halo(at(of), size, ink, power);
        },
        lamp: (of, radius, ink, power, y = 0) => {
          kit.lamp(flatAt(of), radius, ink, power, foot + y);
        },
        mover: (motion, of, own) => {
          later.push(() => {
            kit.mover(
              (moment) => {
                const { off = [0, 0, 0], size, turn: how } = motion(moment);
                const [right, up, front] = off;

                return {
                  off: [
                    Math.cos(yaw) * right + Math.sin(yaw) * front,
                    up,
                    -Math.sin(yaw) * right + Math.cos(yaw) * front,
                  ],
                  size,
                  turn: [how[0], how[1] + yaw, how[2]],
                };
              },
              at(of),
              own
            );
          });
        },
      });
    });

    for (const each of later) {
      each();
    }
  };

  return { ...kit, ...rounds, atlas, flat, leaf, picture, plant, stand, written };
};

export type ControlKit = ReturnType<typeof createControlKit>;
export type Own = Parameters<Parameters<ControlKit["stand"]>[1]>[0];
