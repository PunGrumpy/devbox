import { deg } from "@/world/control/frame";
import { onArc } from "@/world/control/kit";
import type { ControlKit, Own } from "@/world/control/kit";
import { blinks } from "@/world/control/motions";
import { ROOM } from "@/world/control/palette";
import type { Suite } from "@/world/control/palette";
import type { Desk } from "@/world/control/site";
import { both, mix, shade } from "@/world/town/ink";
import { chance } from "@/world/town/kit";

const { PI } = Math;
const ROUND = PI * 2;
const TOP = { back: 0.5, front: 0.66 };
const LAMP = { foot: 2.35, high: 0.72 };

const rug = ({ arc }: ControlKit, r: number, ink: number) => {
  const disc = { from: 0, inner: 0, steps: 44, to: ROUND };

  arc({ ...disc, outer: r }, [0, 0.022], { outside: ink, top: ink });
  arc({ ...disc, inner: r - 0.24, outer: r - 0.14 }, [0.026, 0.026], {
    top: mix(ink, 0xff_ff_ff, 0.55),
  });
};

/** The lamp of a machine, with its name round the shade: what one finds a machine by. */
const lampOf = (
  kit: ControlKit,
  own: Own,
  name: string,
  { lamp }: Suite,
  { at: [x, z], isLit, r }: { at: readonly [number, number]; isLit: boolean; r: number }
) => {
  const { atlas, m, wrap } = kit;
  const { foot, high } = LAMP;
  const ink = isLit ? lamp : mix(lamp, ROOM.darker, 0.72);
  const glow = isLit ? 0.62 : 0;

  m.cyl(0.3, 0.07, ROOM.brass, { at: [x, 0.035, z - 0.1], sides: 14 });
  m.bar([x, 0.05, z - 0.1], [x, foot + high + 0.2, z - 0.1], 0.045, ROOM.brass, {
    sides: 7,
  });
  m.group({ at: [x, foot, z] }, () => {
    m.lathe(
      [
        [r, 0],
        [r * 0.9, high],
      ],
      30,
      ink,
      { isOpen: true, shine: glow }
    );
    m.cyl(r * 0.9, 0.02, mix(ink, 0xff_ff_ff, 0.3), {
      at: [0, high, 0],
      shine: glow,
      sides: 30,
    });

    for (const [y, far] of [
      [0.02, r + 0.015],
      [high, r * 0.9 + 0.015],
    ] as const) {
      m.cyl(far, 0.05, ROOM.brass, { at: [0, y, 0], sides: 30 });
    }

    m.ball(0.07, ROOM.brass, { at: [0, high + 0.1, 0], rings: 4, sides: 8 });

    const print = atlas.letters(name, true);
    const tall = Math.min(0.68, (r * 2.1) / print.ratio);
    const half = (tall * print.ratio) / r / 2;
    const middle = high / 2;

    wrap(
      print,
      [r * 0.965 + 0.03, half],
      [middle - tall / 2, middle + tall / 2],
      isLit ? 0x12_30_3c : 0x9c_b0_b8,
      {},
      14
    );
  });

  if (isLit) {
    own.halo([x, foot + high / 2, z + r * 0.4], r * 4, lamp, 0.42);
  }
};

const KNOBS = [ROOM.amber, ROOM.ivory, ROOM.mint, 0x8c_d0_ff, ROOM.ivory] as const;

const deskTop = (kit: ControlKit, desk: Desk) => {
  const { atlas, m } = kit;
  const { half, r } = desk;
  const [near, far] = [r - 1.02, r - 0.4];
  const reach = half + deg(9);
  const count = Math.max(4, Math.round((reach * 2 * near) / 0.62));

  for (let part = 0; part < count; part += 1) {
    const angle = -reach + ((part + 0.5) * reach * 2) / count;
    const kind = Math.floor(chance(part * 17 + r * 7) * 4);

    // one screen or one row of switches for whoever sits there, in the slope that one sees
    m.group(
      {
        at: onArc((near + far) / 2, angle, (TOP.back + TOP.front) / 2 + 0.014),
        turn: [0, -angle, 0],
      },
      () => {
        m.group({ turn: [-PI / 2 - 0.25, 0, 0] }, () => {
          if (kind === 0) {
            m.box([0.44, 0.36, 0.03], ROOM.coal, { bevel: 0.01 });
            m.sign(0.38, 0.3, atlas.picture(part % 2 === 0 ? "waves" : "bars"), {
              at: [0, 0, 0.02],
              shine: 0.75,
            });
          } else {
            for (let row = 0; row < 3; row += 1) {
              for (let column = 0; column < 4; column += 1) {
                const seed = part * 31 + row * 7 + column;
                const ink = KNOBS[Math.floor(chance(seed) * 5)] ?? ROOM.amber;

                m.box([0.065, 0.075, 0.05], ink, {
                  at: [-0.17 + column * 0.113, -0.14 + row * 0.13, 0.02],
                  shine: chance(seed + 3) > 0.4 ? 0.75 : 0,
                });
              }
            }
          }
        });
      }
    );
  }
};

const consoleOf = (kit: ControlKit, desk: Desk, suite: Suite) => {
  const { arc, atlas, bow, m, slope } = kit;
  const { half, r } = desk;
  const [near, far] = [r - 1.02, r - 0.4];
  const reach = half + deg(9);
  const steps = Math.max(12, Math.round((reach * 2 * far) / 0.3));
  const shape = { from: -reach, steps, to: reach };

  arc({ ...shape, inner: near + 0.05, outer: far - 0.05 }, [0, TOP.back], {
    ends: ROOM.walnutDark,
    inside: ROOM.walnutDark,
    outside: ROOM.walnut,
    top: ROOM.walnut,
  });
  arc({ ...shape, inner: near + 0.02, outer: near + 0.08 }, [0.1, TOP.back], {
    inside: ROOM.sage,
    top: ROOM.sage,
  });
  slope(shape, [near, TOP.back], [far, TOP.front], ROOM.ivory);
  arc({ ...shape, inner: far, outer: far + 0.05 }, [TOP.back - 0.06, TOP.front], {
    ends: ROOM.walnutPale,
    outside: ROOM.walnutPale,
    top: ROOM.walnutPale,
  });
  arc({ ...shape, inner: near - 0.02, outer: near }, [TOP.back - 0.07, TOP.back + 0.01], {
    ends: ROOM.walnutPale,
    inside: ROOM.walnutPale,
    top: ROOM.walnutPale,
  });
  bow(shape, [near, 0.09], 0.025, suite.lamp, { shine: 0.8 });

  for (const side of [-1, 1]) {
    const angle = side * reach;
    const at = onArc((near + far) / 2, angle, 0);

    m.group({ at, turn: [0, -angle, 0] }, () => {
      m.box([0.07, 0.68, 0.74], ROOM.walnutPale, {
        at: [side * 0.03, 0.34, 0.02],
        bevel: 0.03,
      });
    });
  }

  const panels = Math.max(3, Math.floor((reach * 2 * near) / 0.62));

  for (let part = 0; part < panels; part += 1) {
    const angle = -reach + ((part + 0.5) * reach * 2) / panels;

    m.group(
      { at: onArc(near + 0.005, angle, 0.28), turn: [0, -angle, 0] },
      () => {
        m.box([0.5, 0.2, 0.03], ROOM.coal, { bevel: 0.01 });
        m.sign(0.46, 0.16, atlas.picture(part % 2 === 0 ? "panel1" : "panel2"), {
          at: [0, 0, 0.02],
          shine: 0.7,
        });
      }
    );
  }

  deskTop(kit, desk);
};

const duck = ({ m }: ControlKit, at: readonly [number, number, number]) => {
  m.group({ at, turn: [0, 0.6, 0] }, () => {
    m.ball(1, 0xff_d8_30, { rings: 5, scale: [0.09, 0.07, 0.12], sides: 9 });
    m.ball(0.065, 0xff_d8_30, { at: [0, 0.1, 0.06], rings: 5, sides: 8 });
    m.box([0.05, 0.02, 0.05], 0xf0_84_20, { at: [0, 0.09, 0.13] });
  });
};

const large = (kit: ControlKit, own: Own, desk: Desk, suite: Suite) => {
  const { r, room } = desk;

  rug(kit, r + 0.42, suite.rug);
  consoleOf(kit, desk, suite);
  lampOf(kit, own, room.name, suite, {
    at: [0, -r - 0.62],
    isLit: true,
    r: Math.min(1.45, r * 0.56 + 0.25),
  });
  own.lamp([0, -r * 0.35], r * 1.5, suite.lamp, 1.15);
  own.lamp([0, 0.2], r * 1.05, 0xff_dc_a0, 0.85);
  own.blot([0, 0.15], [r * 0.6, r * 0.5], 0.22, 0.03);
  duck(kit, onArc(r - 0.5, desk.half * 0.42, TOP.front + 0.06));
};

const single = (kit: ControlKit, desk: Desk, suite: Suite) => {
  const { atlas, m } = kit;

  rug(kit, 1.02, suite.rug);
  m.box([1.36, 0.52, 0.52], ROOM.walnut, { at: [0, 0.26, -0.18], bevel: 0.03 });
  m.box([1.2, 0.3, 0.03], ROOM.coal, { at: [0, 0.28, 0.085] });
  m.group({ at: [0, 0.58, -0.02], turn: [0.5, 0, 0] }, () => {
    m.box([1.32, 0.09, 0.4], ROOM.ivory, { bevel: 0.02 });
  });
  m.box([1.24, 0.72, 0.34], ROOM.sage, { at: [0, 0.94, -0.3], bevel: 0.04 });

  return { atlas, desk };
};

const small = (kit: ControlKit, own: Own, desk: Desk, suite: Suite) => {
  const { m, picture } = kit;
  const isOff = desk.standing === "off";

  single(kit, desk, suite);
  lampOf(kit, own, desk.room.name, suite, {
    at: [0, -0.95],
    isLit: !isOff,
    r: 0.82,
  });

  if (isOff) {
    const cloth = both(0xe4_dc_cc, 0x8c_9c_a4);

    m.box([1.44, 0.98, 0.72], cloth, { at: [0, 0.86, -0.18], bevel: 0.16 });

    for (let fold = 0; fold < 9; fold += 1) {
      const x = -0.64 + fold * 0.16;

      m.bar([x, 1.05, 0.16], [x * 1.06, 0.3, 0.26 + (fold % 2) * 0.05], 0.07, shade(cloth, 0.95 + (fold % 2) * 0.07), {
        end: 0.1,
        sides: 6,
      });
    }

    picture("offline", [0.86, 0.25], { at: [0, 0.86, 0.28], turn: [-0.08, 0, 0.05] });

    return;
  }

  picture("waves", [0.5, 0.42], { at: [-0.3, 0.98, -0.12], shine: 0.7 });
  picture("bars", [0.5, 0.42], { at: [0.3, 0.98, -0.12], shine: 0.7 });
  picture("panel1", [1.12, 0.24], { at: [0, 0.28, 0.105], shine: 0.6 });

  for (let index = 0; index < 8; index += 1) {
    m.box([0.08, 0.05, 0.08], KNOBS[index % 5] ?? ROOM.amber, {
      at: [-0.5 + index * 0.143, 0.645, 0.02],
      shine: index % 3 === 0 ? 0 : 0.7,
      turn: [0.5, 0, 0],
    });
  }

  // a chair that waits for somebody
  m.group({ at: [0.1, 0, 0.82], turn: [0, 2.7, 0] }, () => {
    m.cyl(0.24, 0.05, ROOM.coal, { at: [0, 0.04, 0], sides: 10 });
    m.cyl(0.04, 0.32, ROOM.steel, { at: [0, 0.2, 0], sides: 7 });
    m.cyl(0.27, 0.1, ROOM.amber, { at: [0, 0.4, 0], sides: 14 });
    m.box([0.46, 0.4, 0.09], ROOM.amber, { at: [0, 0.74, -0.24], bevel: 0.04 });
  });
  own.lamp([0, 0.3], 1.9, suite.lamp, 0.9);
};

/** The console of one machine, on a rug of its colour and under a lamp with its name. */
export const buildConsole = (kit: ControlKit, desk: Desk, suite: Suite) => {
  kit.stand({ turn: -desk.turn, u: desk.u, v: desk.v }, (own) => {
    if (desk.isLarge) {
      large(kit, own, desk, suite);
    } else {
      small(kit, own, desk, suite);
    }

    own.mover(blinks(1.4, desk.u), [0, 0.02, -desk.r - 0.62], () => {
      kit.m.ball(0.04, ROOM.amber, { shine: 1, sides: 6 });
    });
  });
};
