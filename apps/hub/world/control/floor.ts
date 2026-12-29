import type { Vec2, Vec3 } from "@/world/engine/types";
import { deg } from "@/world/control/frame";
import { onArc } from "@/world/control/kit";
import type { ControlKit } from "@/world/control/kit";
import { ROOM } from "@/world/control/palette";
import { DEEP, FLOOR, PAD, PIT, RAIL, STEP } from "@/world/control/site";
import { mix, shade } from "@/world/town/ink";
import { chance } from "@/world/town/kit";

const { PI } = Math;
const ROUND = PI * 2;
const RINGS = [0, 1.15, 2.35, 3.55, 4.75, 5.85, 6.72] as const;
const LIP = 0.07;

/** The part of the round floor that the pit is cut out of. */
const HOLE = PIT.outer + 0.02;

/** How far a point of the round floor is from the middle of the pit. */
const toPit = (far: number, angle: number) => {
  const [x, , z] = onArc(far, angle, 0);

  return Math.hypot(x - PIT.u, z - PIT.v);
};

/** A piece of the floor between two rings, with a round hole where the pit is. */
const tile = (
  { m }: ControlKit,
  [near, far]: Vec2,
  [from, to]: Vec2,
  ink: number,
  left = 4
) => {
  const outs = [
    toPit(near, from),
    toPit(near, to),
    toPit(far, from),
    toPit(far, to),
    toPit((near + far) / 2, (from + to) / 2),
  ];

  if (Math.min(...outs) < HOLE && left > 0) {
    const middle = (near + far) / 2;
    const half = (from + to) / 2;

    for (const ring of [
      [near, middle],
      [middle, far],
    ] as const) {
      for (const part of [
        [from, half],
        [half, to],
      ] as const) {
        tile({ m } as ControlKit, ring, part, ink, left - 1);
      }
    }

    return;
  }

  if ((outs[4] ?? 0) < HOLE) {
    return;
  }

  m.face(
    [
      onArc(near, from, 0),
      onArc(far, from, 0),
      onArc(far, to, 0),
      onArc(near, to, 0),
    ].toReversed(),
    ink
  );
};

const tiles = (kit: ControlKit) => {
  const { m } = kit;

  for (const [index, near] of RINGS.entries()) {
    const far = RINGS[index + 1] ?? FLOOR;
    const isEdge = index === RINGS.length - 1;
    const count = isEdge ? 72 : Math.max(6, Math.round((far * ROUND) / 1.25));

    for (let step = 0; step < count; step += 1) {
      const by = chance(index * 41 + step);

      const ink = isEdge
        ? step % 2 === 0
          ? ROOM.walnut
          : mix(ROOM.walnut, ROOM.walnutDark, 0.35)
        : shade(ROOM.floor, 0.95 + by * 0.1);

      const gap = 0.018;

      tile(
        kit,
        [near + (index === 0 ? 0.02 : gap), far - gap],
        [
          (step / count) * ROUND + gap / far,
          ((step + 1) / count) * ROUND - gap / far,
        ],
        ink
      );
    }
  }

  m.group({ at: [0, -0.012, 0] }, () => {
    for (const [index, near] of RINGS.entries()) {
      const far = RINGS[index + 1] ?? FLOOR;

      for (let step = 0; step < 48; step += 1) {
        tile(
          kit,
          [near, far],
          [(step / 48) * ROUND, ((step + 1) / 48) * ROUND],
          ROOM.joint,
          3
        );
      }
    }
  });
};

/** The side of the island: boards of walnut under a lip of brass, with a light under it. */
const side = (
  kit: ControlKit,
  [from, to]: Vec2,
  far: number,
  [low, high]: Vec2
) => {
  const { arc, m } = kit;
  const steps = Math.max(6, Math.round(((to - from) * far) / 0.42));
  const shape = { from, inner: far - 0.2, outer: far, steps, to };

  arc(shape, [low, high - LIP], { outside: ROOM.darker, top: ROOM.darker });
  arc({ ...shape, outer: far + 0.05 }, [high - LIP, high + 0.012], {
    outside: ROOM.brass,
    top: ROOM.walnutPale,
  });
  arc({ ...shape, outer: far + 0.018 }, [high - LIP - 0.09, high - LIP], {
    outside: ROOM.lit,
    shine: 0.5,
    top: ROOM.lit,
  });
  arc({ ...shape, outer: far + 0.06 }, [low, low + 0.16], {
    outside: ROOM.walnutDark,
    top: ROOM.walnut,
  });

  for (let step = 0; step < steps; step += 1) {
    const angle = from + ((to - from) * (step + 0.5)) / steps;

    m.bar(
      onArc(far + 0.005, angle, low + 0.1),
      onArc(far + 0.005, angle, high - LIP - 0.1),
      0.03,
      ROOM.dark,
      { sides: 4 }
    );
  }
};

const pit = (kit: ControlKit) => {
  const { arc, m, stand } = kit;

  stand({ u: PIT.u, v: PIT.v }, ({ blot, halo, lamp }) => {
    const { from, to } = PIT.gap;
    const { floor, inner, low, outer, seat } = PIT;
    const disc = { from: 0, inner: 0, steps: 48, to: ROUND };

    arc({ ...disc, outer }, [floor, floor], { top: ROOM.dark });
    arc({ ...disc, outer: 1.72 }, [floor, floor + 0.02], {
      outside: ROOM.carpet,
      top: ROOM.carpet,
    });
    arc({ ...disc, inner: 1.42, outer: 1.56 }, [floor, floor + 0.026], {
      top: ROOM.carpetPale,
    });
    arc({ ...disc, inner: 0.82, outer: 0.94 }, [floor, floor + 0.026], {
      top: ROOM.carpetPale,
    });

    // what one sees of the wall of the pit
    arc(
      { from: 0, inner: outer, outer: outer + 0.14, steps: 48, to: ROUND },
      [floor, low.rim],
      { inside: ROOM.walnutDark, outside: ROOM.darker, top: ROOM.walnut }
    );
    arc(
      {
        from: low.to - ROUND,
        inner: outer,
        outer: outer + 0.14,
        steps: 40,
        to: low.from,
      },
      [low.rim, 0.03],
      {
        ends: ROOM.walnut,
        inside: ROOM.walnutDark,
        outside: ROOM.walnut,
        top: ROOM.walnutPale,
      }
    );
    side(kit, [deg(95), deg(330)], outer + 0.15, [DEEP, low.rim]);

    for (let step = 0; step < 3; step += 1) {
      arc(
        {
          from,
          inner: outer - STEP.deep * (step + 1),
          outer: outer - STEP.deep * step,
          steps: 8,
          to,
        },
        [floor, -STEP.high * (step + 1)],
        { ends: ROOM.walnutDark, inside: ROOM.walnut, top: ROOM.walnutPale }
      );
      arc(
        {
          from,
          inner: outer - STEP.deep * (step + 1) - 0.004,
          outer: outer - STEP.deep * (step + 1) + 0.05,
          steps: 8,
          to,
        },
        [floor, -STEP.high * (step + 1) + 0.006],
        { glow: 0.8, inside: ROOM.lit, top: ROOM.lit }
      );
    }

    const couch = [
      { from: low.to - ROUND + deg(4), to: from - deg(3) },
      { from: to + deg(3), to: low.from - deg(3) },
    ];

    for (const { from: start, to: until } of couch) {
      const parts = Math.max(1, Math.round((until - start) / deg(24)));

      for (let part = 0; part < parts; part += 1) {
        const a = start + ((until - start) * part) / parts + deg(0.7);
        const b = start + ((until - start) * (part + 1)) / parts - deg(0.7);
        const ink = shade(ROOM.sofa, part % 2 === 0 ? 1 : 0.94);

        arc(
          { from: a, inner: 1.6, outer: inner + 0.05, steps: 4, to: b },
          [floor + 0.12, seat],
          { ends: ink, inside: shade(ink, 0.9), top: ink }
        );
        arc(
          { from: a, inner: inner - 0.12, outer: outer - 0.06, steps: 4, to: b },
          [seat, 0.06],
          { ends: ink, inside: ink, top: shade(ink, 1.08) }
        );
      }

      arc(
        { from: start, inner: 1.68, outer: inner, steps: 16, to: until },
        [floor, floor + 0.12],
        { inside: ROOM.walnutDark, top: ROOM.walnutDark }
      );
    }

    for (const [degrees, ink, tilt] of [
      [-66, 0x7c_c4_b4, 0.3],
      [-44, ROOM.ivory, -0.3],
      [4, 0x5c_9c_c8, 0.2],
      [104, 0x7c_c4_b4, -0.2],
    ] as const) {
      const [x, y, z] = onArc(2.16, deg(degrees), seat + 0.2);

      m.box([0.42, 0.4, 0.14], ink, {
        at: [x, y, z],
        bevel: 0.06,
        turn: [-0.3, -deg(degrees), tilt],
      });
    }

    blot([0, 0], [1, 1], 0.6, floor + 0.02);
    lamp([0, 0], 3.3, 0xff_c0_70, 1.15, floor);
    halo([0, 0.9, 0], 3.6, 0xff_c8_7c, 0.22);
  });
};

const balcony = (kit: ControlKit) => {
  const { arc, bow, m, stand } = kit;
  const shape = { from: PI - RAIL.to, to: PI - RAIL.from };
  const { floor, outer } = RAIL;

  stand({ u: 0, v: 0 }, ({ halo, lamp }) => {
    const planks = 34;

    for (let plank = 0; plank < planks; plank += 1) {
      const from = shape.from + ((shape.to - shape.from) * plank) / planks;
      const to = shape.from + ((shape.to - shape.from) * (plank + 1)) / planks;

      arc(
        { from: from + 0.0012, inner: FLOOR, outer, steps: 1, to: to - 0.0012 },
        [floor, floor],
        {
          top: mix(ROOM.walnut, ROOM.walnutPale, chance(plank * 7) * 0.7),
        }
      );
    }

    arc({ ...shape, inner: FLOOR, outer: FLOOR + 0.34, steps: 20 }, [floor, floor / 2], {
      ends: ROOM.walnutDark,
      outside: ROOM.walnutDark,
      top: ROOM.walnutPale,
    });
    side(kit, [shape.from, shape.to], outer, [DEEP, floor]);

    for (const at of [shape.from, shape.to]) {
      const way = at === shape.from ? 1 : -1;

      m.face(
        (way > 0
          ? [
              onArc(outer, at, DEEP),
              onArc(FLOOR, at, DEEP),
              onArc(FLOOR, at, floor),
              onArc(outer, at, floor),
            ]
          : [
              onArc(FLOOR, at, DEEP),
              onArc(outer, at, DEEP),
              onArc(outer, at, floor),
              onArc(FLOOR, at, floor),
            ]) satisfies readonly Vec3[],
        ROOM.darker
      );
    }

    const rim = outer - 0.12;
    const steps = 13;

    for (let step = 0; step <= steps; step += 1) {
      const angle = shape.from + ((shape.to - shape.from) * step) / steps;

      m.bar(
        onArc(rim, angle, floor),
        onArc(rim, angle, floor + 0.44),
        0.026,
        ROOM.brass
      );
    }

    bow({ ...shape, steps: 26 }, [rim, floor + 0.46], 0.045, ROOM.walnutPale);
    bow({ ...shape, steps: 26 }, [rim, floor + 0.24], 0.018, ROOM.brass);

    for (const part of [0.14, 0.5, 0.86]) {
      const angle = shape.from + (shape.to - shape.from) * part;
      const [x, , z] = onArc(8.25, angle, 0);

      lamp([x, z], 2.4, 0xff_d8_a0, 1.25, floor);
    }

    for (const angle of [shape.from, shape.to]) {
      const [x, , z] = onArc(rim, angle, 0);

      m.bar([x, floor, z], [x, floor + 2.5, z], 0.045, ROOM.brass, { sides: 7 });
      m.cyl(0.14, 0.06, ROOM.brass, { at: [x, floor + 0.03, z], sides: 10 });
      m.ball(0.25, 0xff_ec_c0, {
        at: [x, floor + 2.72, z],
        shine: 0.85,
        sides: 14,
      });
      m.cyl(0.13, 0.08, ROOM.brass, { at: [x, floor + 2.49, z], sides: 10 });
      halo([x, floor + 2.72, z], 2.6, 0xff_d8_90, 0.6);
    }
  });
};

/** The one round floor with all that hangs on it but the pad. */
export const buildFloor = (kit: ControlKit) => {
  const { arc, stand } = kit;

  stand({ u: 0, v: 0 }, ({ lamp }) => {
    tiles(kit);
    side(kit, [deg(88), deg(262)], FLOOR, [DEEP, 0]);

    for (const far of [3.55, 5.85]) {
      for (let step = 0; step < 72; step += 1) {
        const [from, to] = [(step / 72) * ROUND, ((step + 1) / 72) * ROUND];

        if (toPit(far, from) > HOLE + 0.2 && toPit(far, to) > HOLE + 0.2) {
          arc(
            { from, inner: far - 0.025, outer: far + 0.025, steps: 1, to },
            [0.006, 0.006],
            { glow: 0.3, top: ROOM.brass }
          );
        }
      }
    }

    lamp([0.4, 3.6], 3.4, 0xff_d0_90, 0.5);
    lamp([-0.1, 6.2], 2.6, 0xff_d0_90, 0.45);
  });
  pit(kit);
  balcony(kit);
};

/** Where the edge of the pad is. */
export const PAD_RIM = PAD.r;
