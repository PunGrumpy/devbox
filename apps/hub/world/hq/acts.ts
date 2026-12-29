import { smooth } from "@/world/engine/motion";
import { deskAt, POOL, restAt } from "@/world/hq/floor";
import type { RestId } from "@/world/hq/floor";
import { HOUSE } from "@/world/hq/palette";
import { beside, hands, wave } from "@/world/town/poses";
import type { Acts, Moment } from "@/world/town/poses";

const REACH = 0.6;
const BAGS = [HOUSE.teal, HOUSE.marigold, HOUSE.oakPale] as const;
const FLOATS = [HOUSE.marigold, HOUSE.cream, HOUSE.leafPale] as const;
const SMOKE = 0x8c_90_a4;

const smokes = (
  { actor, crowd, own }: Moment,
  [x, y, z]: readonly [number, number, number],
  {
    count,
    every,
    high,
    size,
  }: Record<"count" | "every" | "high" | "size", number>
) => {
  for (let index = 0; index < count; index += 1) {
    const part = (own / every + index / count) % 1;
    const large = smooth(0, 0.3, part) * (1 - smooth(0.62, 1, part));

    crowd.prop(
      "puff",
      {
        at: [
          x + Math.sin(own * 0.9 + index * 2.1) * 0.09 * part * 2,
          y + part * high,
          z,
        ],
        size: Math.max(0.01, large * size * (0.6 + part * 0.9) * actor.here),
        turn: [0, index * 2 + own * 0.3, part],
      },
      SMOKE
    );
  }
};

/** The point so far to the right and to the front of where somebody belongs. */
const before = (
  { actor: { x, yaw, z } }: Moment,
  right: number,
  front: number
) =>
  [
    x + Math.cos(yaw) * right + Math.sin(yaw) * front,
    z - Math.sin(yaw) * right + Math.cos(yaw) * front,
  ] as const;

const typesOn = (moment: Moment, y: number) => {
  const { actor, crowd, figure, own } = moment;
  const quick = own % 6 < 4.4;
  const beat = quick ? 1 : 0.15;
  const [x, z] = before(moment, 0, REACH);

  hands(figure, -1.06, -0.24);
  figure.armLeft += 0.13 * wave(own, 0.31) * beat;
  figure.armRight -= 0.13 * wave(own, 0.27) * beat;
  figure.roll = 0.03 * wave(own, 2.9);
  crowd.prop(
    "laptop",
    { at: [x, y, z], size: 0.96, turn: [0, actor.yaw, 0] },
    undefined,
    actor.here
  );
  crowd.halos.add([x, y + 0.24, z], {
    hex: 0x9c_dc_ff,
    power: 0.34 * actor.here,
    size: 0.95,
  });
};

const drawsOn = (moment: Moment, y: number) => {
  const { actor, crowd, figure, own } = moment;
  const across = 0.17 * wave(own, 2.3) + 0.05 * wave(own, 0.7);
  const down = 0.07 * wave(own, 1.7);
  const [x, z] = before(moment, 0, REACH + 0.04);
  const [penX, penZ] = before(moment, 0.12 + across, REACH - down);

  hands(figure, -1, -0.1);
  figure.armRight = -1.2 + down;
  figure.outRight = -0.2 - across;
  figure.lean = 0.2;
  figure.yaw += across * 0.3;
  crowd.prop(
    "draft",
    { at: [x, y, z], size: 1.02, turn: [0, actor.yaw + 0.08, 0] },
    undefined,
    actor.here
  );
  crowd.prop(
    "pencil",
    { at: [penX, y + 0.02, penZ], size: 1.15, turn: [0, actor.yaw, 0] },
    undefined,
    actor.here
  );
};

const solders = (moment: Moment, y: number) => {
  const { actor, crowd, figure, own } = moment;
  const every = 3.2;
  const part = (own % every) / every;
  const touch = smooth(0.12, 0.2, part) * (1 - smooth(0.62, 0.7, part));
  const [x, z] = before(moment, 0, REACH);
  const [toolX, toolZ] = before(moment, 0.06, REACH - 0.02);
  const up = y + 0.12 + 0.12 * (1 - touch);

  hands(figure, -1.12, -0.26);
  figure.armRight = -1.16 - 0.18 * (1 - touch);
  figure.lean = 0.16 + 0.06 * touch;
  crowd.prop(
    "board",
    { at: [x, y, z], size: 1.2, turn: [0, actor.yaw + 0.2, 0] },
    undefined,
    actor.here
  );
  crowd.prop(
    "iron",
    { at: [toolX, up, toolZ], size: 1.25, turn: [0, actor.yaw, 0] },
    undefined,
    actor.here
  );

  if (touch > 0.4) {
    crowd.halos.add([toolX, up - 0.05, toolZ], {
      hex: 0xff_e0_90,
      power: (0.7 + 0.3 * Math.sin(own * 41)) * touch * actor.here,
      size: 0.62 + 0.14 * Math.sin(own * 29),
    });
    smokes(moment, [toolX, up + 0.06, toolZ], {
      count: 2,
      every: 1.6,
      high: 0.42,
      size: 0.32,
    });
  }
};

const WORK = [typesOn, drawsOn, typesOn, solders] as const;

const works = (moment: Moment) => {
  const { actor, figure, isBlinking, own } = moment;
  const cycle = own % 11;
  const up = smooth(9.1, 9.5, cycle) * (1 - smooth(10.3, 10.8, cycle));

  figure.face = isBlinking ? "blink" : "busy";
  figure.lean = 0.12;
  figure.legLeft = -1.35;
  figure.legRight = -1.35;
  figure.y += actor.folk.isHelper ? 0.2 : 0.06;

  WORK[Math.floor(actor.seed * 97) % WORK.length]?.(
    moment,
    actor.y + deskAt([actor.x, actor.z])
  );

  if (up > 0) {
    figure.armLeft -= 1.7 * up;
    figure.armRight -= 1.7 * up;
    figure.face = "glad";
    figure.lean -= 0.24 * up;
    figure.outLeft += 0.7 * up;
    figure.outRight += 0.7 * up;
  }
};

const RAINS = 7;

/** Under a cloud of its own, wet through, with the thing that did it before it. */
const fails = (moment: Moment) => {
  const { actor, crowd, figure, now, own, size } = moment;
  const breath = wave(own, 3.4);
  const here = Math.max(0.01, actor.here);
  const drift = 0.05 * wave(own, 5.2);
  const over = actor.y + 0.98 * size + 0.03 * wave(own, 3.1);

  crowd.broke({
    at: [actor.x + drift, over, actor.z - 0.02],
    size: 1.08 * size * here,
    turn: [0, now.yaw, 0],
  });

  for (let index = 0; index < RAINS; index += 1) {
    const part = (own * 1.5 + index * 0.37) % 1;
    const round = index * 2.4;

    crowd.prop(
      "drop",
      {
        at: [
          actor.x + drift + Math.sin(round) * 0.36 * size,
          over + 1.05 * size - part * 1.9 * size,
          actor.z + Math.cos(round) * 0.26 * size,
        ],
        size: here * size,
        turn: [0, 0, 0],
      },
      HOUSE.aqua
    );
  }

  crowd.prop(
    "puddle",
    {
      at: [actor.x, actor.y, actor.z + 0.1],
      size: size * here,
      turn: [0, 0, 0],
    },
    undefined,
    actor.here
  );

  const [tornX, tornZ] = beside(moment, 0.52, 0.3);

  crowd.tear({
    at: [tornX, actor.y, tornZ],
    size: 1.05 * size * here,
    turn: [0, now.yaw - 0.2, 0],
  });

  hands(figure, -1.2, -0.5);
  figure.face = "hurt";
  figure.lean = 0.14 + breath * 0.02;
  figure.legLeft = -1.5;
  figure.legRight = -1.4;
  figure.roll = Math.sin(own * 1.1) * 0.03;
  figure.squash = 0.96 + breath * 0.012;
  figure.y -= 0.12 * size;
  figure.yaw = now.yaw * 0.8;
};

const sleeps = ({ figure, isBlinking, own }: Moment, isAwake: boolean) => {
  const breath = wave(own, 4.6);

  figure.face = isAwake ? (isBlinking ? "blink" : "calm") : "asleep";
  figure.squash = 0.98 + breath * 0.015;

  return breath;
};

/** Flat on its back, with its feet to its front. */
const lies = (moment: Moment, lean: number, up: number) => {
  const { figure } = moment;
  const [x, z] = before(moment, 0, 0.44);
  const breath = sleeps(moment, false);

  hands(figure, -2.75, 0.62);
  figure.lean = lean + breath * 0.015;
  figure.legLeft = -0.12;
  figure.legRight = 0.1;
  figure.x = x;
  figure.y += up;
  figure.z = z;
};

const sips = (moment: Moment) => {
  const { actor, crowd, figure, own, size } = moment;
  const cycle = own % 7;
  const up = smooth(3.4, 4, cycle) * (1 - smooth(5.4, 6, cycle));

  figure.armRight = -1.1 - 0.75 * up;
  figure.outRight = -0.28 - 0.1 * up;

  const [x, z] = beside(moment, 0.14, 0.34 - 0.04 * up);

  crowd.prop(
    "cup",
    {
      size,
      at: [x, figure.y + (0.4 + 0.2 * up) * size, z],
      turn: [-0.5 * up, figure.yaw, 0],
    },
    undefined,
    actor.here
  );
};

const RESTS = {
  bag: (moment) => {
    const { actor, crowd, figure, size } = moment;

    crowd.prop(
      "bag",
      {
        at: [actor.x, actor.y, actor.z],
        size: 0.94 * size,
        turn: [0, actor.yaw, 0],
      },
      BAGS[Math.floor(actor.seed * 53) % BAGS.length],
      actor.here
    );
    sleeps(moment, true);
    hands(figure, -0.75, 0.05);
    figure.lean = -0.3;
    figure.legLeft = -1.15;
    figure.legRight = -1.05;
    figure.y += 0.06;
    sips(moment);
  },
  hammock: (moment) => {
    lies(moment, -1.3, 0.12);
    moment.figure.roll = 0.05 * wave(moment.own, 4);
  },
  lounger: (moment) => {
    lies(moment, -1.12, 0.24);
  },
  mat: (moment) => {
    const { figure, own } = moment;

    sleeps(moment, own % 19 < 16);
    hands(figure, -0.9, 0.3);
    figure.lean = -0.06;
    figure.legLeft = -1.5;
    figure.legRight = -1.4;
    figure.roll = 0.04 * wave(own, 5);
    figure.y -= 0.16;
    sips(moment);
  },
  nap: (moment) => {
    lies(moment, -1.42, 0.2);
  },
  ring: (moment) => {
    const { actor, crowd, figure, own } = moment;
    const bob = 0.02 * wave(own, 3.3);
    const x = actor.x + 0.04 * wave(own, 9);
    const z = actor.z + 0.04 * wave(own, 7, 0.3);
    const y = actor.y + 0.27 + bob;

    crowd.prop(
      "float",
      { at: [x, y, z], size: 1, turn: [0.03 * wave(own, 4), actor.yaw, 0] },
      FLOATS[
        Math.floor(Math.abs(actor.x - POOL.x) * 10 + Math.abs(actor.z) * 3) %
          FLOATS.length
      ],
      actor.here
    );
    sleeps(moment, false);
    hands(figure, -0.5, 1.05);
    figure.lean = -0.38;
    figure.legLeft = -1.5;
    figure.legRight = -1.4;
    figure.x = x;
    figure.y = y - 0.24;
    figure.z = z;
  },
  step: (moment) => {
    const { figure, own } = moment;

    sleeps(moment, own % 23 < 15);
    hands(figure, -0.55, 0.12);
    figure.lean = 0.02;
    figure.legLeft = -1.35 + 0.12 * wave(own, 2.6);
    figure.legRight = -1.3 - 0.12 * wave(own, 2.6);
    figure.roll = 0.06 * wave(own, 6);
  },
} satisfies Record<RestId, (moment: Moment) => void>;

const rests = (moment: Moment) => {
  const { actor } = moment;

  RESTS[restAt([actor.x, actor.z])](moment);
};

/** How the staff of the headquarters does what the people of other towns do in their own way. */
export const HOUSE_ACTS = {
  failed: fails,
  idle: rests,
  unknown: ({ actor, figure }) => {
    figure.face = "blank";
    figure.here = 2 + actor.here;
    figure.lean = 0.05;
    figure.legLeft = -1.35;
    figure.legRight = -1.35;
    figure.y += 0.06;
  },
  working: works,
} satisfies Acts;
