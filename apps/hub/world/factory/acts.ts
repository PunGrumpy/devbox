import { smooth } from "@/world/engine/motion";
import { LAMP } from "@/world/factory/cell";
import { BELT } from "@/world/factory/floor";
import type { Hall } from "@/world/factory/floor";
import { ALARM } from "@/world/town/ink";
import { beside, hands, hop, letterOf, wave } from "@/world/town/poses";
import type { Acts, Moment } from "@/world/town/poses";

const REACH = 0.9;
const SMOKE = 6;
const EVERY = 1.9;

/** The colour of each machine, by its name. */
export type Inks = ReadonlyMap<string, number>;

const before = (
  { actor: { x, yaw, z } }: Moment,
  right: number,
  front: number
) =>
  [
    x + Math.cos(yaw) * right + Math.sin(yaw) * front,
    z - Math.sin(yaw) * right + Math.cos(yaw) * front,
  ] as const;

const hammers = (moment: Moment) => {
  const { actor, crowd, figure, own, size } = moment;
  const part = (own % 1.15) / 1.15;
  const up = part < 0.62 ? smooth(0, 0.62, part) : 1 - smooth(0.62, 0.74, part);
  const [x, z] = before(moment, 0.36, 0.5);

  hands(figure, -1.05, -0.3);
  figure.armRight = -1.1 - 1.15 * up;
  figure.lean = 0.16 - 0.1 * up;
  crowd.prop(
    "hammer",
    {
      at: [x, actor.y + (0.68 + 0.5 * up) * size, z - 0.12 * up],
      size: 1.25,
      turn: [1.15 - 1.4 * up, actor.yaw, 0.12],
    },
    undefined,
    actor.here
  );
};

const PAINTS = [0x3c_90_d0, 0x34_a4_8c, 0xff_c8_1c] as const;

const paints = (moment: Moment) => {
  const { actor, crowd, figure, own } = moment;
  const across = 0.2 * wave(own, 1.5);
  const [x, z] = before(moment, 0.1 + across, REACH - 0.12);

  hands(figure, -1.1, -0.24);
  figure.armRight = -1.32;
  figure.outRight = -0.16 - across;
  figure.lean = 0.16;
  figure.yaw += across * 0.35;
  crowd.prop(
    "brush",
    {
      at: [x, actor.y + BELT.high + 0.34, z],
      size: 1.35,
      turn: [-0.5, actor.yaw, -0.3 - across],
    },
    PAINTS[Math.floor(actor.seed * 311) % PAINTS.length],
    actor.here
  );
};

const tightens = (moment: Moment) => {
  const { actor, crowd, figure, own } = moment;
  const part = (own % 1.7) / 1.7;
  const turn = 1.1 * smooth(0, 0.55, part) * (1 - smooth(0.6, 0.95, part));
  const [x, z] = before(moment, 0.24, REACH - 0.24);

  hands(figure, -1.18, -0.3);
  figure.armRight = -1.32 + 0.24 * turn;
  figure.outRight = 0.12 - 0.36 * turn;
  figure.lean = 0.12 + 0.05 * turn;
  figure.roll = -0.05 * turn;
  crowd.prop(
    "spanner",
    {
      at: [x, actor.y + BELT.high + 0.2, z],
      size: 1.25,
      turn: [0.2, actor.yaw, 0.9 - turn * 1.5],
    },
    undefined,
    actor.here
  );
};

const WORK = [hammers, paints, tightens] as const;

const works = (moment: Moment) => {
  const { actor, crowd, figure, isBlinking, own } = moment;
  const { folk, seed, yaw } = actor;
  const [x, z] = before(moment, 0, REACH);

  figure.face = isBlinking ? "blink" : "busy";

  if (folk.isHelper) {
    figure.y += 0.3;
  }

  WORK[Math.floor(seed * 97) % WORK.length]?.(moment);
  crowd.parcel(
    {
      at: [x, actor.y + BELT.high - 0.06, z],
      size: folk.isHelper ? 0.9 : 1.15,
      turn: [0, yaw + 0.07 * wave(own, 7), 0],
    },
    letterOf(folk.project),
    actor.here
  );
};

const stands = ({ actor, crowd }: Moment, inks: Inks) => {
  crowd.prop(
    "mat",
    { at: [actor.x, 0, actor.z], size: 1, turn: [0, 0, 0] },
    inks.get(actor.folk.machine),
    actor.here
  );
};

const waits = (moment: Moment, town: Hall) => {
  const { actor, crowd, figure, now, own, size } = moment;
  const up = hop(own, EVERY) * 0.6;
  const swing = 0.07 * wave(own, EVERY);

  crowd.crate({
    size,
    at: [actor.x, actor.y, actor.z],
    turn: [0, now.yaw + 0.12, 0],
  });
  figure.face = "ask";
  figure.legLeft = -0.2 * up;
  figure.legRight = 0.16 * up;
  figure.roll = swing * 0.5;
  figure.squash = 1 + up * 0.05;
  figure.y += 0.31 * size + up * 0.16;
  figure.yaw = now.yaw;
  figure.armLeft = -0.5 - 0.2 * up;
  figure.outLeft = 0.6;
  figure.armRight = -1.85;
  figure.outRight = 0.3;

  if (actor.asks === 0) {
    figure.armRight = -0.4;

    return;
  }

  const [x, z] = beside(moment, 0.42, 0.2);

  crowd.ask(
    {
      at: [x, figure.y + 1.36 * size, z],
      size: 0.84 * size * Math.max(0.01, actor.here),
      turn: [0.03, figure.yaw, swing - 0.05],
    },
    actor.asks
  );

  const cell = town.cells.find(({ name }) => name === actor.folk.machine);

  if (cell === undefined || now.settled < 1) {
    return;
  }

  const at = [cell.x + LAMP.x, LAMP.y, cell.z + LAMP.z] as const;

  crowd.prop("beacon", { at, size: 1, turn: [0, 0, 0] }, undefined, actor.here);
  crowd.halos.add(at, {
    always: true,
    hex: ALARM.signal,
    power: 0.55 + 0.25 * wave(own, 1.5),
    size: 2.2,
  });
};

const fails = (moment: Moment) => {
  const { actor, crowd, figure, now, own, size } = moment;
  const breath = wave(own, 3.4);
  const here = Math.max(0.01, actor.here);

  figure.yaw = now.yaw * 0.7;
  figure.face = "hurt";
  figure.lean = 0.2 + breath * 0.02;
  figure.legLeft = -1.5;
  figure.legRight = -0.5;
  figure.squash = 0.97 + breath * 0.012;
  figure.y -= 0.1 * size;
  figure.armLeft = -1.15 + 0.08 * wave(own, 2.7);
  figure.outLeft = 0.2;
  figure.armRight = -0.7;
  figure.outRight = 0.3;

  const [tornX, tornZ] = beside(moment, -0.46, 0.44);
  const [signX, signZ] = beside(moment, 0.5, -0.12);
  const [handX, handZ] = beside(moment, -0.3, 0.3);

  crowd.tear({
    at: [tornX, actor.y, tornZ],
    size: 1.05 * size * here,
    turn: [0, figure.yaw + 0.3, 0],
  });
  crowd.broke({
    at: [signX, actor.y, signZ],
    size: size * here,
    turn: [0, figure.yaw, -0.05],
  });
  crowd.prop(
    "torch",
    {
      at: [handX, actor.y + 0.62 * size, handZ],
      size: 1.2,
      turn: [0.9, figure.yaw - 0.5, 0],
    },
    undefined,
    actor.here
  );
  crowd.halos.add([tornX, actor.y + 0.4, tornZ], {
    always: true,
    hex: 0xff_ea_b0,
    power: 0.4,
    size: 1.3,
  });

  for (let index = 0; index < SMOKE; index += 1) {
    const part = (own * 0.24 + index / SMOKE) % 1;
    const large = (0.045 + part * 0.11) * smooth(1, 0.7, part) * here;

    crowd.prop(
      "puff",
      {
        at: [
          tornX + 0.14 * wave(own + index * 1.7, 4.2) * part,
          actor.y + 0.5 + part * 1.7,
          tornZ,
        ],
        size: Math.max(0.001, large * size),
        turn: [0, index, 0],
      },
      undefined,
      actor.here
    );
  }
};

const rests = (moment: Moment) => {
  const { actor, crowd, figure, isBlinking, own, size } = moment;
  const breath = wave(own, 4.6);
  const cycle = (own + actor.seed * 19) % 23;
  const isAwake = cycle < 14;
  const sips = smooth(3, 3.6, cycle) * (1 - smooth(5.2, 5.8, cycle));
  const open = isBlinking ? "blink" : "calm";

  hands(figure, -0.7, 0.06);
  figure.face = isAwake ? open : "asleep";
  figure.lean = isAwake ? 0.02 : 0.15 + breath * 0.02;
  figure.legLeft = -1.42 + 0.08 * wave(own, 2.6);
  figure.legRight = -1.36 - 0.08 * wave(own, 2.6);
  figure.roll = 0.04 * wave(own, 6);
  figure.squash = 0.98 + breath * 0.015;
  figure.y -= 0.14 * size;

  if (!isAwake) {
    return;
  }

  figure.armRight = -0.9 - 1.05 * sips;
  figure.lean -= 0.1 * sips;

  const [x, z] = beside(moment, 0.24 - 0.12 * sips, 0.38 - 0.04 * sips);

  crowd.prop(
    "cup",
    {
      at: [x, figure.y + (0.5 + 0.4 * sips) * size, z],
      size: 1.25,
      turn: [-0.5 * sips, figure.yaw, 0],
    },
    undefined,
    actor.here
  );
};

/**
 * How the crew of the factory does what the people of other towns do in their own way. Whoever stands
 * before the belt has a mat there in the colour that their machine has in `inks`.
 */
export const worksActs = (town: Hall, inks: Inks) =>
  ({
    blocked: (moment) => {
      stands(moment, inks);
      waits(moment, town);
    },
    failed: (moment) => {
      stands(moment, inks);
      fails(moment);
    },
    idle: rests,
    working: works,
  }) satisfies Acts;
