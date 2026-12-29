import type { Room, Vec3 } from "@/world/engine/types";
import { formOf, longerFor } from "@/world/hq/floor";
import type { Corner, FormId } from "@/world/hq/floor";
import { shifted } from "@/world/hq/kit";
import type { HouseKit } from "@/world/hq/kit";
import { breathes } from "@/world/hq/motions";
import { HOUSE } from "@/world/hq/palette";
import type { Suite } from "@/world/hq/palette";
import { mix, shade } from "@/world/town/ink";
import { chance } from "@/world/town/kit";
import type { Piece } from "@/world/town/kit";

const { PI } = Math;
const WARM = 0xff_d6_98;
const TABLE = 0.64;

interface Team extends Corner {
  readonly room: Room;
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

const roundRug = ({ blot, m }: HouseKit, radius: number, ink: number) => {
  blot([0, 0], [radius * 2.1, radius * 2.1], 0.25);

  for (const [index, [size, by]] of [
    [1, 0.78],
    [0.94, 1.06],
    [0.72, 0.86],
    [0.68, 1.06],
  ].entries()) {
    m.cyl(radius * (size ?? 1), 0.02, shade(ink, by ?? 1), {
      at: [0, 0.012 + index * 0.004, 0],
      sides: 40,
    });
  }

  for (let index = 0; index < 48; index += 1) {
    const turn = (index / 48) * PI * 2;

    m.box([0.03, 0.012, 0.12], HOUSE.cream, {
      at: [
        Math.sin(turn) * (radius + 0.04),
        0.008,
        Math.cos(turn) * (radius + 0.04),
      ],
      turn: [0, turn, 0],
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
    m.box([w, 0.02, d], shade(ink, 0.8), { at: [0, 0.012, 0] });
    m.box([w - 0.24, 0.022, d - 0.24], shade(ink, 1.05), { at: [0, 0.014, 0] });

    for (let index = 0; index < 5; index += 1) {
      m.box([0.12, 0.024, d - 0.5], shade(ink, index % 2 === 0 ? 0.84 : 1.24), {
        at: [((index - 2) * (w - 0.8)) / 4, 0.0145, 0],
      });
    }

    for (let index = 0; index < Math.round(d / 0.11); index += 1) {
      for (const side of [-1, 1]) {
        m.box([0.12, 0.012, 0.03], HOUSE.cream, {
          at: [side * (w / 2 + 0.04), 0.008, -d / 2 + 0.05 + index * 0.11],
        });
      }
    }
  });
};

/** A round shade of cloth on a tall bent pole, with its foot off the rug. */
const archLamp = (
  { blot, halo, lamp, m }: HouseKit,
  foot: Vec3,
  over: Vec3,
  ink: number,
  radius: number
) => {
  const high = over[1] + 0.95;
  const steps = 9;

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
    [over[0], over[1] + 0.4, over[2]],
    0.014,
    HOUSE.coal
  );
  m.lathe(
    [
      [radius, 0],
      [radius * 0.94, 0.16],
      [radius * 0.72, 0.34],
      [radius * 0.36, 0.45],
      [0.07, 0.48],
    ],
    22,
    ink,
    { at: over, glow: 0.62 }
  );
  m.lathe(
    [
      [radius * 0.9, 0.1],
      [radius, 0],
    ],
    22,
    HOUSE.cream,
    { at: over, glow: 0.95, isOpen: true }
  );
  m.lathe(
    [
      [radius * 1.02, -0.02],
      [radius * 1.02, 0.045],
    ],
    22,
    HOUSE.brass,
    { at: over, isOpen: true }
  );
  m.ball(0.15, HOUSE.lit, {
    at: [over[0], over[1] + 0.06, over[2]],
    shine: 0.9,
  });
  halo([over[0], over[1] - 0.05, over[2] + 0.2], 3.4, WARM, 0.5);
  lamp([over[0], over[2]], 3.3, WARM, 1.1);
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

/** A ring of a table, open to the front, with a tree in the middle of it. */
const ringTable = (kit: HouseKit, { name, room, suite }: Team) => {
  const { blot, chair, m, nameBox, plant } = kit;
  const [from, to] = [1.02, 1.66];
  const isOpen = room.kind !== "off";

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

  plant([0, 0.02, 0], 1.5, {
    ink: HOUSE.leaf,
    kind: 2,
    potInk: HOUSE.cream,
    seed: 4,
  });

  for (const { x, yaw, z } of formOf("ring", 8)) {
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

  archLamp(kit, [-2.15, 0, -1.95], [0.05, 2.15, 0], suite.blind, 0.86);
  hungFrom(kit, [0.05, 2.9, 0.05], 2.3, 0.18);
  nameBox(name, {
    at: [0.05, 2.98, 0.1],
    ink: suite.blind,
    isLit: isOpen,
    turn: -0.2,
  });
};

/** A long table under a long lamp, which hangs in a frame over it with the name on its side. */
const longTable = (
  kit: HouseKit,
  { isFirst, name, room, seats, suite }: Team
) => {
  const more = longerFor(seats);
  const out = 2.06 + more / 2;
  const { blot, chair, halo, lamp, m, nameBox } = kit;
  const isOpen = room.kind !== "off";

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

  m.bar([-1.25, 0.32, 0], [1.45, 0.32, 0], 0.03, HOUSE.brass);

  for (const { x, yaw, z } of formOf("long", seats)) {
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

    blot([x, 0], [0.5, 1.1], 0.45);
    m.box([0.14, 0.08, 1], HOUSE.frame, { at: [x, 0.05, 0], bevel: 0.02 });
    m.bar([x, 0.05, -0.42], [x, 2.62, 0], 0.036, HOUSE.brass, { sides: 6 });
    m.bar([x, 0.05, 0.42], [x, 2.62, 0], 0.036, HOUSE.brass, { sides: 6 });
    m.ball(0.075, HOUSE.brass, { at: [x, 2.64, 0], rings: 5, sides: 8 });
  }

  m.bar([-out, 2.62, 0], [out, 2.62, 0], 0.04, HOUSE.brass, { sides: 7 });

  for (const x of [-1.2, 1.2]) {
    m.bar([x, 2.62, 0], [x, 1.98, 0], 0.012, HOUSE.coal, { sides: 3 });
  }

  m.box([3.1 + more, 0.1, 0.42], HOUSE.frame, {
    at: [0, 1.94, 0],
    bevel: 0.03,
  });
  m.box([3 + more, 0.04, 0.34], HOUSE.lit, { at: [0, 1.88, 0], shine: 0.9 });
  if (isFirst) {
    hungFrom(kit, [0, 2.22, 0.24], 2.3, 0.12);
    nameBox(name, { at: [0, 2.24, 0.26], ink: suite.blind, isLit: isOpen });
  }
  halo([0, 1.8, 0.2], 3.6, WARM, 0.42);

  for (let x = -1.1 - more / 2; x < 1.4 + more / 2; x += 1.2) {
    lamp([x, 0], 2.1, WARM, 0.72);
  }
};

/** A high table by the window, a lamp such as a film has beside it. */
const highTable = (kit: HouseKit, { name, room, suite }: Team) => {
  const { blot, halo, lamp, m, nameBox } = kit;
  const top = 0.98;
  const isOpen = room.kind !== "off";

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

  for (const { x, z } of formOf("high", 3)) {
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

  m.bar([-1.15, 0, -0.7], [-1.15, 2.5, -0.7], 0.035, HOUSE.brass);
  m.bar([-1.15, 2.5, -0.7], [0.9, 2.5, -0.7], 0.03, HOUSE.brass);
  m.cyl(0.24, 0.06, HOUSE.frame, { at: [-1.15, 0.03, -0.7], sides: 14 });
  hungFrom(kit, [0, 2.02, -0.7], 1.8, 0.18);
  nameBox(name, {
    at: [0, 2.04, -0.7],
    ink: suite.blind,
    isLit: isOpen,
    wide: 1.8,
  });
};

/** A sheet thrown over something `wide` and `high`, with folds down to the floor. */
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

/** What nobody is at: sheets over the workbench, the chairs and the lamp, and the plug beside them. */
const asleep = (kit: HouseKit, { name, suite }: Team) => {
  const { m, mover, nameBox } = kit;

  squareRug(kit, [2.4, 2], mix(suite.floor, HOUSE.floor, 0.45));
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
  bench: asleep,
  high: highTable,
  long: longTable,
  ring: ringTable,
} satisfies Record<FormId, (kit: HouseKit, team: Team) => void>;

/** The corner of one machine: its rug, its table, its lamp and its name. */
export const teamPiece = (team: Team) => {
  const { d, form, name, room, seats, w, x, z } = team;

  return {
    d,
    w,
    build: (kit) => {
      shifted(kit, [x, 0, z], (own) => {
        (room.kind === "off" ? asleep : BUILDS[form])(own, team);
      });
    },
    key: `team:${name}:${form}:${room.kind}:${seats}:${Math.round(x * 10)}:${Math.round(z * 10)}`,
    x: x - w / 2,
    z: z - d / 2,
  } satisfies Piece<HouseKit>;
};
