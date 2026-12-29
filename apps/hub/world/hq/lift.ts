import { LIFT } from "@/world/hq/floor";
import { shifted } from "@/world/hq/kit";
import type { HouseKit } from "@/world/hq/kit";
import { points, rides, winds } from "@/world/hq/motions";
import { HOUSE } from "@/world/hq/palette";
import { WORDS } from "@/world/hq/words";
import { shade } from "@/world/town/ink";
import type { Piece } from "@/world/town/kit";

const { PI } = Math;
const WARM = 0xff_cc_84;
const HALL = 3.05;
const TOP = 5.1;

const crate = (
  { m }: HouseKit,
  [x, y, z]: readonly [number, number, number],
  size: number,
  ink: number,
  turn = 0
) => {
  m.group({ at: [x, y, z], turn: [0, turn, 0] }, () => {
    m.box([size, size * 0.8, size], ink, {
      at: [0, size * 0.4, 0],
      bevel: 0.015,
      top: shade(ink, 1.1),
    });

    for (const up of [0.12, 0.68]) {
      m.box([size + 0.02, size * 0.1, size + 0.02], shade(ink, 0.78), {
        at: [0, size * up, 0],
      });
    }
  });
};

const hall = (kit: HouseKit) => {
  const { atlas, blot, m, mover } = kit;
  const { d, w } = LIFT;

  blot([0, d / 2 + 0.2], [w * 1.3, d * 1.5], 0.6);

  for (const side of [-1, 1]) {
    m.box([0.42, HALL, d], HOUSE.stone, {
      at: [side * (w / 2 - 0.21), HALL / 2, d / 2],
      bevel: 0.03,
    });
    m.box([0.12, HALL - 0.2, 0.05], HOUSE.brass, {
      at: [side * (w / 2 - 0.36), HALL / 2, d + 0.015],
    });

    for (let rib = 0; rib < 3; rib += 1) {
      m.box([0.045, HALL - 0.5, 0.05], shade(HOUSE.stone, 1.25), {
        at: [side * (w / 2 - 0.08 - rib * 0.09), HALL / 2 - 0.1, d + 0.015],
      });
    }

    m.box([0.5, 0.2, d + 0.12], HOUSE.frame, {
      at: [side * (w / 2 - 0.21), 0.1, d / 2 + 0.02],
      bevel: 0.03,
    });
  }

  m.box([w, HALL, 0.1], HOUSE.stoneDark, { at: [0, HALL / 2, 0.05] });
  m.box([w, 0.62, d + 0.06], HOUSE.stone, {
    at: [0, HALL - 0.31, d / 2],
    bevel: 0.03,
  });
  m.box([w + 0.18, 0.16, d + 0.22], HOUSE.brass, {
    at: [0, HALL + 0.06, d / 2],
    bevel: 0.03,
  });

  for (const side of [-1, 1]) {
    for (let bar = 0; bar < 4; bar += 1) {
      m.bar(
        [side * (0.76 - bar * 0.07), 0.04, d - 0.04],
        [side * (0.76 - bar * 0.07), HALL - 0.64, d - 0.04],
        0.012,
        HOUSE.brass,
        { sides: 4 }
      );
    }
  }

  m.group({ at: [0, HALL + 0.14, d + 0.02] }, () => {
    m.cyl(0.98, 0.26, HOUSE.stone, {
      at: [0, 0, -0.12],
      sides: 36,
      turn: [PI / 2, 0, 0],
    });
    m.cyl(0.9, 0.04, HOUSE.brass, { sides: 36, turn: [PI / 2, 0, 0] });
    m.cyl(0.84, 0.045, HOUSE.cream, {
      at: [0, 0, 0.008],
      glow: 0.85,
      sides: 36,
      turn: [PI / 2, 0, 0],
    });

    for (let tick = 0; tick < 9; tick += 1) {
      const turn = ((tick / 8) * 0.86 + 0.07) * PI;

      m.box([0.035, tick % 2 === 0 ? 0.16 : 0.1, 0.02], HOUSE.frame, {
        at: [-Math.cos(turn) * 0.72, Math.sin(turn) * 0.72, 0.036],
        turn: [0, 0, PI / 2 - turn],
      });
    }

    kit.flat(
      [0.26, 0.26],
      HOUSE.frame,
      { at: [0.36, 0.33, 0.04] },
      atlas.letters("9", true)
    );
  });
  mover(points, [0, HALL + 0.14, d + 0.08], () => {
    m.box([0.06, 0.66, 0.025], HOUSE.frame, { at: [0, 0.33, 0] });
    m.cyl(0.08, 0.05, HOUSE.brass, { sides: 12, turn: [PI / 2, 0, 0] });
  });
  m.box([1.5, 0.4, 0.05], HOUSE.marigold, {
    at: [0, HALL - 0.34, d + 0.05],
    bevel: 0.015,
    glow: 0.7,
  });
  kit.written(WORDS.board, {
    at: [0, HALL - 0.34, d + 0.082],
    high: 0.38,
    ink: HOUSE.coal,
    isOneLine: true,
    most: 1.35,
  });
};

/** The frame over the hall, with the wheels that the ropes of the lift go over. */
const head = ({ m, mover }: HouseKit) => {
  const { d } = LIFT;

  for (const x of [-0.8, 0.8]) {
    for (const z of [0.2, d - 0.35]) {
      m.bar(
        [x, HALL + 0.1, z],
        [x * 0.72, TOP, z * 0.8 + 0.1],
        0.045,
        HOUSE.marigold
      );
    }

    for (let step = 0; step < 3; step += 1) {
      const [low, up] = [HALL + 0.2 + step * 0.6, HALL + 0.8 + step * 0.6];
      const [from, to] = step % 2 === 0 ? [0.25, d - 0.4] : [d - 0.4, 0.25];

      m.bar(
        [x * (1 - step * 0.08), low, from],
        [x * (0.92 - step * 0.08), up, to],
        0.024,
        HOUSE.marigold,
        { sides: 4 }
      );
    }
  }

  m.box([1.5, 0.1, d - 0.3], HOUSE.frame, {
    at: [0, TOP + 0.02, d / 2 - 0.05],
    bevel: 0.02,
  });

  for (const x of [-0.26, 0.26]) {
    mover(winds, [x, TOP - 0.42, d / 2 + 0.1], () => {
      for (let spoke = 0; spoke < 5; spoke += 1) {
        const turn = (spoke / 5) * PI * 2;

        m.bar(
          [0, 0, 0],
          [Math.cos(turn) * 0.4, Math.sin(turn) * 0.4, 0],
          0.022,
          HOUSE.steel,
          { sides: 4 }
        );
      }

      for (let side = 0; side < 16; side += 1) {
        const [one, other] = [(side / 16) * PI * 2, ((side + 1) / 16) * PI * 2];

        m.bar(
          [Math.cos(one) * 0.42, Math.sin(one) * 0.42, 0],
          [Math.cos(other) * 0.42, Math.sin(other) * 0.42, 0],
          0.045,
          HOUSE.steel,
          { sides: 5 }
        );
      }

      m.cyl(0.09, 0.16, HOUSE.brass, { sides: 9, turn: [PI / 2, 0, 0] });
    });
    m.bar(
      [x, TOP - 0.45, d / 2 + 0.1],
      [x, HALL + 0.1, d / 2 + 0.1],
      0.014,
      HOUSE.steel
    );
  }
};

const rollers = (kit: HouseKit) => {
  const { blot, halo, lamp, m } = kit;
  const { d, long } = LIFT;
  const until = d + long;

  blot([0, d + long / 2], [1.2, long * 1.1], 0.5);

  for (const side of [-1, 1]) {
    m.box([0.07, 0.14, long + 0.1], HOUSE.marigold, {
      at: [side * 0.44, 0.4, d + long / 2],
      bevel: 0.015,
    });

    for (let leg = 0; leg < 4; leg += 1) {
      const z = d + 0.2 + (leg * (long - 0.4)) / 3;

      m.box([0.05, 0.36, 0.05], HOUSE.frame, { at: [side * 0.42, 0.18, z] });
    }
  }

  for (let roller = 0; roller < 15; roller += 1) {
    m.cyl(0.05, 0.82, HOUSE.steel, {
      at: [0, 0.42, d + 0.12 + (roller * (long - 0.2)) / 14],
      isFlat: false,
      sides: 7,
      turn: [0, 0, PI / 2],
    });
  }

  m.box([0.95, 0.24, 0.07], HOUSE.frame, {
    at: [0, 0.5, until + 0.04],
    bevel: 0.02,
  });

  for (let index = 0; index < 4; index += 1) {
    m.box([0.11, 0.25, 0.075], HOUSE.marigold, {
      at: [-0.36 + index * 0.24, 0.5, until + 0.045],
      turn: [0, 0, 0.5],
    });
  }

  crate(kit, [-0.86, 0, d + 0.62], 0.44, HOUSE.oakPale, 0.2);
  crate(kit, [-0.9, 0.36, d + 0.6], 0.34, HOUSE.oak, -0.3);
  crate(kit, [-0.82, 0, d + 1.2], 0.36, HOUSE.oak, 0.5);
  halo([0, 1.5, d + 0.1], 2.8, WARM, 0.55);
  lamp([0, d + 0.6], 2.4, WARM, 1);
};

/** The car, which goes down for more and comes up again with it. */
const car = (kit: HouseKit) => {
  const { m, mover } = kit;
  const { d } = LIFT;

  mover(rides(2.4), [0, 0, d / 2], () => {
    m.box([1.44, 0.1, d - 0.2], HOUSE.oakDark, { at: [0, 0.05, 0] });
    m.box([1.44, 2.2, 0.05], HOUSE.oakPale, {
      at: [0, 1.15, -d / 2 + 0.2],
      glow: 0.55,
    });
    m.box([1.44, 0.08, d - 0.2], HOUSE.brass, { at: [0, 2.28, 0] });
    m.box([1.1, 0.03, 0.5], HOUSE.lit, { at: [0, 2.23, 0.2], shine: 0.9 });
    crate(kit, [-0.34, 0.1, -0.2], 0.54, HOUSE.oak, 0.1);
    crate(kit, [0.3, 0.1, -0.24], 0.44, HOUSE.oakPale, -0.2);
    crate(kit, [-0.3, 0.54, -0.22], 0.38, HOUSE.oakPale, 0.4);
  });
};

/** The goods lift, which brings up the work, and the rollers it lies on until somebody takes it. */
export const liftPiece = () =>
  ({
    build: (kit) => {
      shifted(kit, [LIFT.x, 0, 0], (own) => {
        hall(own);
        head(own);
        rollers(own);
        car(own);
      });
    },
    d: LIFT.d + LIFT.long,
    key: "lift",
    w: LIFT.w,
    x: LIFT.x - LIFT.w / 2,
    z: 0,
  }) satisfies Piece<HouseKit>;
