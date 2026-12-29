import type { Vec3 } from "@/world/engine/types";
import { FORMS, longerBy, placesAt } from "@/world/hq/floor";
import type { FormId, Table } from "@/world/hq/floor";
import { shifted } from "@/world/hq/kit";
import type { HouseKit } from "@/world/hq/kit";
import { breathes } from "@/world/hq/motions";
import { HOUSE } from "@/world/hq/palette";
import type { Suite } from "@/world/hq/palette";
import { WORDS } from "@/world/hq/words";
import { mix, shade } from "@/world/town/ink";
import { chance } from "@/world/town/kit";
import type { Piece } from "@/world/town/kit";

const { PI } = Math;
const WARM = 0xff_d6_98;
const TABLE = 0.64;

interface Team extends Table {
  /** Whether its machine is on. */
  readonly isLit: boolean;
  readonly suite: Suite;
}

const mug = ({ m }: HouseKit, [x, y, z]: Vec3, ink: number) => {
  m.cyl(0.05, 0.1, ink, {
    at: [x, y + 0.05, z],
    sides: 8,
    top: HOUSE.coffee,
  });
  m.box([0.03, 0.05, 0.015], ink, { at: [x + 0.06, y + 0.05, z] });
};

const papers = ({ m }: HouseKit, [x, y, z]: Vec3, seed: number) => {
  for (let index = 0; index < 3; index += 1) {
    m.box([0.2, 0.008, 0.27], index === 2 ? HOUSE.paper : HOUSE.cream, {
      at: [x + index * 0.02, y + 0.006 + index * 0.009, z],
      turn: [0, seed + index * 0.22, 0],
    });
  }
};

const quiet = (ink: number) => mix(ink, HOUSE.floor, 0.68);

const roundRug = ({ blot, m }: HouseKit, radius: number, ink: number) => {
  blot([0, 0], [radius * 2.1, radius * 2.1], 0.25);

  for (const [index, [size, line]] of [
    [1, quiet(ink)],
    [0.95, ink],
    [0.925, quiet(ink)],
    [0.7, shade(quiet(ink), 1.22)],
  ].entries()) {
    m.cyl(radius * (size ?? 1), 0.02, line ?? ink, {
      at: [0, 0.012 + index * 0.004, 0],
      sides: 40,
    });
  }
};

const squareRug = (
  { blot, m }: HouseKit,
  [w, d]: readonly [number, number],
  ink: number,
  turn = 0
) => {
  blot([0, 0], [w * 1.1, d * 1.1], 0.25);
  m.group({ turn: [0, turn, 0] }, () => {
    for (const [index, [less, line]] of [
      [0, quiet(ink)],
      [0.16, ink],
      [0.24, quiet(ink)],
      [0.9, shade(quiet(ink), 1.22)],
    ].entries()) {
      m.box([w - (less ?? 0), 0.02, d - (less ?? 0)], line ?? ink, {
        at: [0, 0.012 + index * 0.004, 0],
      });
    }

    for (let index = 0; index < Math.round(d / 0.22); index += 1) {
      for (const side of [-1, 1]) {
        m.box([0.1, 0.012, 0.05], HOUSE.cream, {
          at: [side * (w / 2 + 0.04), 0.008, -d / 2 + 0.1 + index * 0.22],
        });
      }
    }
  });
};

const nameStand = (
  kit: HouseKit,
  { form, isLit, name, suite }: Team,
  wide = 2.3
) => {
  const { blot, m, nameBox } = kit;
  const [x, y, z] = FORMS[form].sign;
  const ink = isLit ? HOUSE.brass : HOUSE.slate;

  for (const side of [-1, 1]) {
    const at = x + side * (wide / 2 - 0.06);

    blot([at, z], [0.5, 0.5], 0.4);
    m.cyl(0.15, 0.05, HOUSE.frame, { at: [at, 0.025, z], sides: 10 });
    m.bar([at, 0, z], [at, y + 0.42, z], 0.032, ink, { sides: 6 });
    m.ball(0.055, ink, { at: [at, y + 0.44, z], rings: 4, sides: 7 });
  }

  nameBox(name, { at: [x, y, z + 0.05], ink: suite.blind, isLit, wide });
};

const archLamp = (
  { blot, halo, lamp, m }: HouseKit,
  foot: Vec3,
  over: Vec3,
  ink: number,
  radius: number
) => {
  const high = over[1] + 0.62;
  const steps = 10;

  const at = (part: number) =>
    [
      foot[0] + (over[0] - foot[0]) * (1 - Math.cos((part * PI) / 2)) ** 1.1,
      high * Math.sin((part * PI) / 2) ** 0.8,
      foot[2] + (over[2] - foot[2]) * (1 - Math.cos((part * PI) / 2)) ** 1.1,
    ] satisfies Vec3;

  blot([foot[0], foot[2]], [1.1, 1.1], 0.55);
  m.cyl(0.36, 0.1, HOUSE.frame, { at: [foot[0], 0.05, foot[2]], sides: 20 });
  m.cyl(0.3, 0.04, HOUSE.brass, { at: [foot[0], 0.12, foot[2]], sides: 20 });

  for (let step = 0; step < steps; step += 1) {
    m.bar(at(step / steps), at((step + 1) / steps), 0.042, HOUSE.brass, {
      sides: 7,
    });
  }

  m.bar(
    [over[0], high, over[2]],
    [over[0], over[1] + 0.3, over[2]],
    0.012,
    HOUSE.coal,
    {
      sides: 3,
    }
  );
  m.lathe(
    [
      [radius, 0],
      [radius * 0.94, radius * 0.24],
      [radius * 0.66, radius * 0.5],
      [radius * 0.2, radius * 0.62],
      [0.02, radius * 0.7],
    ],
    20,
    ink,
    { at: over, glow: 0.55, isFlat: true }
  );
  m.lathe(
    [
      [radius * 1.015, -0.05],
      [radius * 1.015, 0.012],
    ],
    20,
    HOUSE.brass,
    { at: over, glow: 0.3, isFlat: true, isOpen: true }
  );
  m.ball(radius * 0.5, HOUSE.lit, {
    at: [over[0], over[1] + 0.02, over[2]],
    rings: 5,
    shine: 0.95,
    sides: 10,
  });
  halo([over[0], over[1] - 0.05, over[2] + 0.2], radius * 7.5, WARM, 0.4);
  lamp([over[0], over[2]], 3.4, WARM, 1.1);
};

const ringTable = (kit: HouseKit, team: Team) => {
  const { blot, chair, m, plant } = kit;
  const { suite } = team;
  const [from, to] = [1.02, 1.66];

  roundRug(kit, 2.5, suite.floor);
  blot([0, 0], [3.8, 3.8], 0.45);
  m.lathe(
    [
      [from, TABLE - 0.09],
      [to, TABLE - 0.09],
      [to, TABLE],
      [from, TABLE],
      [from, TABLE - 0.09],
    ],
    34,
    HOUSE.oak,
    {
      arc: PI * 1.72,
      isFlat: true,
      isOpen: true,
      paint: (up) => (up > 0.5 && up < 0.75 ? HOUSE.oakPale : HOUSE.oak),
      turn: [0, PI * 0.14, 0],
    }
  );
  m.lathe(
    [
      [to + 0.012, TABLE - 0.075],
      [to + 0.012, TABLE - 0.02],
    ],
    34,
    suite.blind,
    { arc: PI * 1.72, glow: 0.5, isOpen: true, turn: [0, PI * 0.14, 0] }
  );

  for (const end of [0.14, 1.86]) {
    const turn = PI * end;

    m.box([0.05, 0.1, to - from], HOUSE.oakDark, {
      at: [Math.sin(turn) * 1.34, TABLE - 0.045, Math.cos(turn) * 1.34],
      turn: [0, turn + 0, 0],
    });
  }

  for (let leg = 0; leg < 9; leg += 1) {
    const turn = PI * (0.2 + (leg / 8) * 1.6);

    for (const radius of [from + 0.1, to - 0.1]) {
      m.bar(
        [Math.sin(turn) * radius, 0, Math.cos(turn) * radius],
        [Math.sin(turn) * radius, TABLE - 0.08, Math.cos(turn) * radius],
        0.028,
        HOUSE.frame
      );
    }
  }

  plant([0, 0.02, 0], 1.3, {
    ink: HOUSE.leaf,
    kind: 2,
    potInk: HOUSE.cream,
    seed: 4,
  });

  for (const { x, yaw, z } of placesAt("ring", 8)) {
    chair(
      [x - Math.sin(yaw) * 0.05, 0.02, z - Math.cos(yaw) * 0.05],
      suite.blind,
      yaw
    );
  }

  for (const [index, angle] of [0.42, 0.78, 1.18, 1.52].entries()) {
    const turn = PI * angle;

    const at = [
      Math.sin(turn) * 1.16,
      TABLE,
      Math.cos(turn) * 1.16,
    ] satisfies Vec3;

    if (index % 2 === 0) {
      mug(kit, at, index === 0 ? HOUSE.marigold : HOUSE.aqua);
    } else {
      papers(kit, at, turn);
    }
  }

  archLamp(kit, [-2.15, 0, -1.5], [0, 2.02, 0], suite.blind, 0.46);
  nameStand(kit, team);
};

const hungFrom = (
  { m }: HouseKit,
  [x, y, z]: Vec3,
  wide: number,
  up: number
) => {
  for (const side of [-1, 1]) {
    m.bar(
      [x + side * wide * 0.36, y + 0.3, z],
      [x + side * wide * 0.36, y + 0.3 + up, z],
      0.012,
      HOUSE.coal,
      { sides: 3 }
    );
  }
};

const longTable = (kit: HouseKit, team: Team) => {
  const { blot, chair, halo, lamp, m, nameBox } = kit;
  const { isFirst, isLit, name, seats, suite } = team;
  const more = longerBy(seats);
  const out = 2.06 + more / 2;
  const back = -1.72;

  squareRug(kit, [4.4 + more, 3.1], suite.floor);
  blot([0, 0], [4.1 + more, 1.6], 0.5);
  m.box([3.5 + more, 0.09, 1.08], HOUSE.oakPale, {
    at: [0.1, TABLE - 0.045, 0],
    bevel: 0.025,
    front: HOUSE.oak,
  });
  m.box([3.5 + more, 0.006, 0.14], suite.blind, {
    at: [0.1, TABLE + 0.004, 0],
  });

  for (const side of [-1, 1]) {
    m.group({ at: [0.1 + side * (1.35 + more / 2), 0, 0] }, () => {
      m.bar([0, 0, -0.42], [0, TABLE - 0.08, 0.34], 0.045, HOUSE.oakDark, {
        sides: 4,
      });
      m.bar([0, 0, 0.42], [0, TABLE - 0.08, -0.34], 0.045, HOUSE.oakDark, {
        sides: 4,
      });
    });
  }

  m.bar(
    [-1.25 - more / 2, 0.32, 0],
    [1.45 + more / 2, 0.32, 0],
    0.03,
    HOUSE.brass
  );

  for (const { x, yaw, z } of placesAt("long", seats)) {
    chair(
      [x - Math.sin(yaw) * 0.05, 0.02, z - Math.cos(yaw) * 0.05],
      HOUSE.oak,
      yaw
    );
  }

  mug(kit, [-0.7, TABLE, -0.16], HOUSE.cream);
  mug(kit, [0.62, TABLE, 0.2], HOUSE.marigold);
  papers(kit, [1.36, TABLE, 0.25], 0.4);
  papers(kit, [-0.2, TABLE, 0.18], 1.1);
  m.cyl(0.14, 0.2, HOUSE.aqua, {
    at: [0.24, TABLE + 0.1, -0.02],
    end: 0.1,
    sides: 10,
  });

  for (let index = 0; index < 5; index += 1) {
    m.bar(
      [0.24, TABLE + 0.18, -0.02],
      [
        0.24 + Math.sin(index * 1.3) * 0.12,
        TABLE + 0.42 + (index % 2) * 0.06,
        -0.02 + Math.cos(index * 1.3) * 0.09,
      ],
      0.012,
      index % 2 === 0 ? HOUSE.leafPale : HOUSE.leaf
    );
  }

  for (const side of [-1, 1]) {
    const x = side * out;

    blot([x, back], [0.6, 0.9], 0.45);
    m.box([0.14, 0.08, 0.9], HOUSE.frame, { at: [x, 0.05, back], bevel: 0.02 });
    m.bar([x, 0.05, back - 0.36], [x, 2.62, back], 0.034, HOUSE.brass, {
      sides: 6,
    });
    m.bar([x, 0.05, back + 0.36], [x, 2.62, back], 0.034, HOUSE.brass, {
      sides: 6,
    });
    m.ball(0.075, HOUSE.brass, { at: [x, 2.64, back], rings: 5, sides: 8 });

    const arm = side * (1.95 + more / 2);

    m.bar([arm, 2.62, back], [arm, 2.7, 0], 0.028, HOUSE.brass, { sides: 6 });
    m.bar(
      [arm, 2.7, 0],
      [side * (1.45 + more / 2), 2.36, 0],
      0.012,
      HOUSE.coal,
      { sides: 3 }
    );
  }

  m.bar([-out, 2.62, back], [out, 2.62, back], 0.04, HOUSE.brass, {
    sides: 7,
  });
  m.box([3 + more, 0.06, 0.1], suite.blind, {
    at: [0, 2.35, 0],
    bevel: 0.02,
    glow: 0.6,
  });
  m.box([2.9 + more, 0.03, 0.07], HOUSE.lit, { at: [0, 2.31, 0], shine: 0.95 });

  if (isFirst) {
    const [x, y, z] = FORMS.long.sign;

    hungFrom(kit, [x, y, z], 2.3, 0.28);
    nameBox(name, { at: [x, y, z], ink: suite.blind, isLit });
  }

  for (let x = -1.1 - more / 2; x < 1.4 + more / 2; x += 1.2) {
    halo([x, 2.25, 0.1], 1.9, WARM, 0.3);
    lamp([x, 0], 2.1, WARM, 0.72);
  }
};

const highTable = (kit: HouseKit, team: Team) => {
  const { blot, halo, lamp, m } = kit;
  const { suite } = team;
  const top = 0.98;

  squareRug(kit, [2.5, 1.9], suite.floor, 0.12);
  blot([0, 0], [2, 1.2], 0.5);
  m.box([1.9, 0.08, 0.72], HOUSE.oakPale, {
    at: [0, top - 0.04, 0],
    bevel: 0.03,
    front: HOUSE.oak,
  });

  for (const side of [-1, 1]) {
    m.box([0.1, top - 0.08, 0.56], HOUSE.frame, {
      at: [side * 0.68, (top - 0.08) / 2, 0],
      bevel: 0.02,
    });
  }

  m.box([1.3, 0.3, 0.42], HOUSE.oakDark, { at: [0, 0.24, 0] });

  for (let index = 0; index < 7; index += 1) {
    m.box(
      [0.1, 0.2 + (index % 3) * 0.03, 0.05],
      [HOUSE.cream, HOUSE.aqua, HOUSE.marigold, HOUSE.oakPale][index % 4] ??
        HOUSE.cream,
      { at: [-0.5 + index * 0.16, 0.24, 0.22] }
    );
  }

  for (const { x, z } of placesAt("high", 3)) {
    blot([x, z], [0.6, 0.6], 0.4);
    m.cyl(0.19, 0.07, suite.blind, { at: [x, 0.52, z], sides: 14 });
    m.bar([x, 0.05, z], [x, 0.5, z], 0.035, HOUSE.steel);
    m.cyl(0.17, 0.03, HOUSE.steel, { at: [x, 0.03, z], sides: 12 });
    m.cyl(0.13, 0.02, HOUSE.brass, { at: [x, 0.24, z], sides: 10 });
  }

  m.group({ at: [-0.3, top, 0.02], turn: [0, 2.6, 0] }, () => {
    m.box([0.46, 0.03, 0.3], HOUSE.steel, { at: [0, 0.015, 0], bevel: 0.01 });
    m.box([0.46, 0.02, 0.3], HOUSE.steel, { at: [0, 0.045, 0], bevel: 0.01 });
  });
  m.group({ at: [0.55, top + 0.01, 0], turn: [0, 0.5, 0] }, () => {
    m.box([0.5, 0.02, 0.5], HOUSE.oakDark, { at: [0, 0.01, 0] });

    for (let index = 0; index < 16; index += 1) {
      const x = -0.18 + (index % 4) * 0.12;
      const z = -0.18 + Math.floor(index / 4) * 0.12;

      if ((index + Math.floor(index / 4)) % 2 === 0) {
        m.box([0.12, 0.022, 0.12], HOUSE.cream, { at: [x, 0.012, z] });
      }

      if (index % 5 === 1) {
        m.cyl(0.035, 0.1, index > 8 ? HOUSE.cream : HOUSE.coal, {
          at: [x, 0.07, z],
          end: 0.02,
          sides: 7,
        });
      }
    }
  });

  const [x, z] = [1.35, -0.55];
  const at = [x, 1.95, z] as const;

  for (let leg = 0; leg < 3; leg += 1) {
    const turn = (leg / 3) * PI * 2 + 0.4;

    m.bar(
      [x + Math.sin(turn) * 0.46, 0, z + Math.cos(turn) * 0.46],
      [x, 1.55, z],
      0.032,
      HOUSE.oakPale
    );
  }

  blot([x, z], [1, 1], 0.35);
  m.bar([x, 1.5, z], at, 0.035, HOUSE.brass);
  m.group({ at, turn: [0.62, -1.05, 0] }, () => {
    m.cyl(0.24, 0.42, suite.blind, {
      end: 0.34,
      sides: 14,
      turn: [PI / 2, 0, 0],
    });
    m.cyl(0.3, 0.02, HOUSE.lit, {
      at: [0, 0, 0.215],
      shine: 0.9,
      sides: 14,
      turn: [PI / 2, 0, 0],
    });

    for (const side of [-1, 1]) {
      m.box([0.03, 0.3, 0.32], HOUSE.frame, {
        at: [side * 0.42, 0, 0.32],
        turn: [0, side * 0.5, 0],
      });
      m.box([0.56, 0.03, 0.26], HOUSE.frame, {
        at: [0, side * 0.36, 0.3],
        turn: [side * -0.5, 0, 0],
      });
    }
  });
  halo([x - 0.2, 1.9, z + 0.3], 2.2, WARM, 0.55);
  lamp([0.1, 0], 2.2, WARM, 0.95);

  nameStand(kit, team, 2);
};

const workBench = (kit: HouseKit, team: Team) => {
  const { blot, chair, halo, lamp, m } = kit;
  const { suite } = team;
  const back = -1.08;

  squareRug(kit, [2.7, 2], suite.floor, -0.06);
  blot([0, 0.05], [2.7, 1], 0.5);
  m.box([2.5, 0.1, 0.78], HOUSE.oakPale, {
    at: [0, TABLE - 0.05, 0.05],
    bevel: 0.025,
    front: HOUSE.oak,
  });

  for (const side of [-1, 1]) {
    m.box([0.62, TABLE - 0.12, 0.62], HOUSE.frame, {
      at: [side * 0.86, (TABLE - 0.12) / 2, 0.05],
      bevel: 0.025,
    });

    for (let drawer = 0; drawer < 2; drawer += 1) {
      m.box([0.52, 0.18, 0.03], drawer === 0 ? suite.blind : HOUSE.oak, {
        at: [side * 0.86, 0.17 + drawer * 0.23, 0.37],
        bevel: 0.01,
      });
      m.box([0.16, 0.025, 0.03], HOUSE.brass, {
        at: [side * 0.86, 0.2 + drawer * 0.23, 0.395],
      });
    }
  }

  m.box([2.3, 1, 0.06], HOUSE.oak, { at: [0, 1.05, back], bevel: 0.02 });
  m.box([2.2, 0.9, 0.07], shade(HOUSE.oakPale, 0.94), { at: [0, 1.05, back] });

  for (const [index, [x, y, wide, high]] of [
    [-0.92, 1.22, 0.07, 0.36],
    [-0.72, 1.16, 0.05, 0.46],
    [-0.5, 1.26, 0.18, 0.18],
    [0.34, 1.2, 0.06, 0.4],
    [0.58, 1.28, 0.22, 0.14],
    [0.88, 1.18, 0.08, 0.44],
  ].entries()) {
    const ink = [HOUSE.steel, HOUSE.marigold, HOUSE.frame][index % 3];

    m.box([wide ?? 0, high ?? 0, 0.05], ink ?? HOUSE.steel, {
      at: [x ?? 0, y ?? 0, back + 0.06],
      bevel: 0.012,
    });
    m.box([(wide ?? 0) + 0.05, 0.08, 0.055], HOUSE.oakDark, {
      at: [x ?? 0, (y ?? 0) - (high ?? 0) / 2, back + 0.06],
      bevel: 0.01,
    });
  }

  for (const { x, yaw, z } of placesAt("bench", 3)) {
    chair([x, 0.02, z - 0.05], HOUSE.oak, yaw);
  }

  mug(kit, [-1.08, TABLE, 0.12], HOUSE.aqua);
  papers(kit, [0.42, TABLE, 0.2], 0.4);
  m.box([0.36, 0.16, 0.24], HOUSE.marigold, {
    at: [1, TABLE + 0.08, 0.06],
    bevel: 0.02,
  });
  m.bar(
    [0.87, TABLE + 0.24, 0.06],
    [1.13, TABLE + 0.24, 0.06],
    0.018,
    HOUSE.coal
  );

  for (const x of [-0.7, 0.7]) {
    m.bar([x, 1.55, back], [x, 2, back + 0.3], 0.02, HOUSE.brass, { sides: 5 });
    m.bar([x, 2, back + 0.3], [x, 1.94, -0.2], 0.02, HOUSE.brass, { sides: 5 });
    m.cyl(0.13, 0.12, suite.blind, {
      at: [x, 1.86, -0.16],
      end: 0.05,
      glow: 0.4,
      sides: 10,
    });
    m.ball(0.06, HOUSE.lit, { at: [x, 1.8, -0.16], rings: 4, shine: 0.9 });
    halo([x, 1.76, -0.1], 1.3, WARM, 0.45);
    lamp([x, 0.1], 1.9, WARM, 0.8);
  }

  nameStand(kit, team, 2.1);
};

const freeDesk = (kit: HouseKit, team: Team) => {
  const { chair, m, plant } = kit;
  const { suite } = team;

  squareRug(kit, [3, 2.4], suite.floor);
  m.box([1.9, 0.09, 0.86], HOUSE.oakPale, {
    at: [0, TABLE - 0.045, 0],
    bevel: 0.025,
    front: HOUSE.oak,
  });

  for (const side of [-1, 1]) {
    m.box([0.08, TABLE - 0.08, 0.7], HOUSE.frame, {
      at: [side * 0.82, (TABLE - 0.08) / 2, 0],
      bevel: 0.02,
    });
  }

  chair([0.5, 0.02, -0.82], suite.blind, -0.6);
  mug(kit, [0.58, TABLE, 0.16], HOUSE.marigold);
  m.box([0.5, 0.03, 0.34], HOUSE.steel, {
    at: [0, TABLE + 0.015, 0.02],
    bevel: 0.01,
  });
  m.box([0.5, 0.34, 0.025], HOUSE.steel, {
    at: [0, TABLE + 0.19, 0.2],
    bevel: 0.01,
    turn: [0.24, 0, 0],
  });
  plant([-0.66, TABLE, 0.1], 0.5, { kind: 2, potInk: HOUSE.cream, seed: 3 });
  m.box([0.16, 0.05, 0.03], HOUSE.marigold, {
    at: [-0.66, TABLE + 0.07, 0.2],
    bevel: 0.01,
  });
  archLamp(kit, [-1.3, 0, -0.9], [-0.35, 1.7, 0], suite.blind, 0.34);
  nameStand(kit, { ...team, name: WORDS.free }, 2.4);
};

const sheet = (
  { blot, m }: HouseKit,
  [x, z]: readonly [number, number],
  [wide, high, deep]: Vec3,
  seed: number
) => {
  const ink = HOUSE.cream;
  const sides = 26;

  const edge = (index: number, up: number) => {
    const turn = (index / sides) * PI * 2;
    const [sin, cos] = [Math.sin(turn), Math.cos(turn)];
    const square = Math.max(Math.abs(sin), Math.abs(cos)) ** -0.62;

    const fold =
      1 +
      (1 - up) * (0.1 + 0.07 * (index % 2 === 0 ? 1 : -1)) +
      (chance(index + seed) - 0.5) * 0.05;

    return [
      x + sin * square * (wide / 2) * fold,
      up * high,
      z + cos * square * (deep / 2) * fold,
    ] satisfies Vec3;
  };

  blot([x, z], [wide * 1.35, deep * 1.5], 0.55);

  for (let index = 0; index < sides; index += 1) {
    const next = (index + 1) % sides;
    const by = index % 2 === 0 ? 0.8 : 0.94;

    m.face(
      [
        edge(index, 0.01),
        edge(next, 0.01),
        edge(next, 0.94),
        edge(index, 0.94),
      ],
      shade(ink, by)
    );
    m.face(
      [
        edge(index, 0.94),
        edge(next, 0.94),
        [
          x + (edge(next, 0.94)[0] - x) * 0.9,
          high,
          z + (edge(next, 0.94)[2] - z) * 0.9,
        ],
        [
          x + (edge(index, 0.94)[0] - x) * 0.9,
          high,
          z + (edge(index, 0.94)[2] - z) * 0.9,
        ],
      ],
      ink
    );
  }

  m.face(
    Array.from({ length: sides }, (_, index) => {
      const [ex, , ez] = edge(index, 0.94);

      return [x + (ex - x) * 0.9, high, z + (ez - z) * 0.9] satisfies Vec3;
    }),
    shade(ink, 1.02)
  );
};

const asleep = (kit: HouseKit, { name, suite }: Team) => {
  const { m, mover, nameBox } = kit;

  squareRug(kit, [2.4, 2], mix(suite.floor, HOUSE.slate, 0.6));
  sheet(kit, [-0.05, -0.2], [1.75, 0.82, 0.8], 2);
  sheet(kit, [-0.62, 0.62], [0.5, 0.62, 0.5], 7);
  sheet(kit, [0.98, -0.55], [0.42, 1.7, 0.42], 5);
  m.box([0.52, 0.34, 0.03], HOUSE.cream, {
    at: [-0.05, 0.98, -0.25],
    turn: [-0.2, 0, 0],
  });
  sheet(kit, [-0.05, -0.3], [0.62, 1.16, 0.34], 9);
  mover(breathes(-0.4), [0.42, 0.05, 0.55], () => {
    m.ball(1, 0x5c_54_58, {
      at: [0, 0.1, 0],
      rings: 5,
      scale: [0.24, 0.12, 0.17],
      sides: 10,
    });
    m.ball(0.1, 0x5c_54_58, { at: [0.2, 0.13, 0.08], rings: 5, sides: 8 });

    for (const side of [-1, 1]) {
      m.cyl(0.035, 0.08, 0x5c_54_58, {
        at: [0.2 + side * 0.05, 0.23, 0.07],
        end: 0.004,
        sides: 4,
      });
    }

    m.bar([-0.2, 0.05, 0], [0.02, 0.04, 0.2], 0.03, 0x4a_44_48);
  });
  m.bar([-1.08, 0, -0.85], [-1.08, 2.25, -0.85], 0.03, HOUSE.slate);
  m.bar([-1.08, 2.25, -0.85], [0.95, 2.25, -0.85], 0.028, HOUSE.slate);
  m.cyl(0.2, 0.05, HOUSE.frame, { at: [-1.08, 0.03, -0.85], sides: 12 });
  m.group({ at: [0, 1.8, -0.85], turn: [0, 0, -0.1] }, () => {
    hungFrom(kit, [0, 0, 0], 1.7, 0.16);
    nameBox(name, {
      at: [0, 0, 0],
      ink: suite.blind,
      isLit: false,
      wide: 1.75,
    });
  });
};

const BUILDS = {
  bench: workBench,
  dust: asleep,
  free: freeDesk,
  high: highTable,
  long: longTable,
  ring: ringTable,
} satisfies Record<FormId, (kit: HouseKit, team: Team) => void>;

/** One table of a machine: its rug, its lamp and, on the first, its name. */
export const teamPiece = (team: Team, at: number) => {
  const { d, form, isLit, name, seats, w, x, z } = team;

  return {
    d,
    w,
    build: (kit) => {
      shifted(kit, [x, 0, z], (own) => {
        BUILDS[form](own, team);
      });
    },
    key: `lot:${name}:${at}:${form}:${seats}:${isLit}`,
    x: x - w / 2,
    z: z - d / 2,
  } satisfies Piece<HouseKit>;
};
