import { smooth } from "@/world/engine/motion";
import { HOUSE } from "@/world/hq/palette";
import { beside, hands, wave } from "@/world/town/poses";
import type { Acts, Moment } from "@/world/town/poses";

const DESK = 0.49;
const BAGS = [HOUSE.teal, HOUSE.marigold, HOUSE.sky, HOUSE.leafPale] as const;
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

const typesOn = (moment: Moment, y: number) => {
  const { actor, crowd, figure, own } = moment;
  const quick = own % 6 < 4.4;
  const beat = quick ? 1 : 0.15;

  hands(figure, -1.02, -0.24);
  figure.armLeft += 0.13 * wave(own, 0.31) * beat;
  figure.armRight -= 0.13 * wave(own, 0.27) * beat;
  figure.roll = 0.03 * wave(own, 2.9);
  crowd.prop(
    "laptop",
    { at: [actor.x, y, actor.z + 0.5], size: 0.96, turn: [0, 0, 0] },
    undefined,
    actor.here
  );
  crowd.halos.add([actor.x, y + 0.24, actor.z + 0.36], {
    hex: 0x9c_dc_ff,
    power: 0.28 * actor.here,
    size: 0.9,
  });
};

const drawsOn = (moment: Moment, y: number) => {
  const { actor, crowd, figure, own } = moment;
  const across = 0.17 * wave(own, 2.3) + 0.05 * wave(own, 0.7);
  const down = 0.07 * wave(own, 1.7);

  hands(figure, -0.95, -0.1);
  figure.armRight = -1.16 + down;
  figure.outRight = -0.2 - across;
  figure.lean = 0.2;
  figure.yaw += across * 0.3;
  crowd.prop(
    "draft",
    { at: [actor.x, y, actor.z + 0.57], size: 1.06, turn: [0, 0.08, 0] },
    undefined,
    actor.here
  );
  crowd.prop(
    "pencil",
    {
      at: [actor.x + 0.12 + across, y + 0.02, actor.z + 0.52 + down],
      size: 1.15,
      turn: [0, 0, 0],
    },
    undefined,
    actor.here
  );
};

const solders = (moment: Moment, y: number) => {
  const { actor, crowd, figure, own } = moment;
  const every = 3.2;
  const part = (own % every) / every;
  const touch = smooth(0.12, 0.2, part) * (1 - smooth(0.62, 0.7, part));

  const at = [
    actor.x + 0.06,
    y + 0.12 + 0.12 * (1 - touch),
    actor.z + 0.5,
  ] as const;

  hands(figure, -1.08, -0.26);
  figure.armRight = -1.12 - 0.18 * (1 - touch);
  figure.lean = 0.16 + 0.06 * touch;
  crowd.prop(
    "board",
    { at: [actor.x - 0.02, y, actor.z + 0.52], size: 1.2, turn: [0, 0.2, 0] },
    undefined,
    actor.here
  );
  crowd.prop(
    "iron",
    { at, size: 1.25, turn: [0, 0, 0] },
    undefined,
    actor.here
  );

  if (touch > 0.4) {
    crowd.halos.add([at[0] - 0.04, at[1] - 0.05, at[2] + 0.04], {
      hex: 0xff_e0_90,
      power: (0.7 + 0.3 * Math.sin(own * 41)) * touch * actor.here,
      size: 0.62 + 0.14 * Math.sin(own * 29),
    });
    smokes(moment, [at[0], at[1] + 0.06, at[2]], {
      count: 2,
      every: 1.6,
      high: 0.42,
      size: 0.32,
    });
  }
};

const WORK = [typesOn, drawsOn, typesOn, solders] as const;

const works = (moment: Moment) => {
  const { actor, crowd, figure, isBlinking, own } = moment;
  const cycle = own % 11;
  const up = smooth(9.1, 9.5, cycle) * (1 - smooth(10.3, 10.8, cycle));

  figure.face = isBlinking ? "blink" : "busy";
  figure.lean = 0.12;
  figure.legLeft = -1.3;
  figure.legRight = -1.3;
  figure.y += 0.14;

  if (actor.folk.isHelper) {
    crowd.crate({
      at: [actor.x, actor.y, actor.z - 0.04],
      size: 0.9,
      turn: [0, 0, 0],
    });
    figure.y += 0.16;
  }

  WORK[Math.floor(actor.seed * 97) % WORK.length]?.(moment, actor.y + DESK);

  if (up > 0) {
    figure.armLeft -= 1.7 * up;
    figure.armRight -= 1.7 * up;
    figure.face = "glad";
    figure.lean -= 0.24 * up;
    figure.outLeft += 0.7 * up;
    figure.outRight += 0.7 * up;
  }
};

const fails = (moment: Moment) => {
  const { actor, crowd, figure, now, own, size } = moment;
  const breath = wave(own, 3.4);
  const here = Math.max(0.01, actor.here);
  const [atX, atZ] = beside(moment, -0.34, -0.12);
  const [tornX, tornZ] = beside(moment, 0.3, 0.3);

  crowd.broke({
    at: [atX, actor.y, atZ],
    size: 1.04 * size * here,
    turn: [0, now.yaw * 0.7, 0],
  });
  smokes(moment, [atX, actor.y + 1.24 * size, atZ - 0.05], {
    count: 5,
    every: 3.4,
    high: 1.05,
    size: 1.15,
  });
  crowd.tear({
    at: [tornX, actor.y, tornZ],
    size: 0.95 * size * here,
    turn: [0, now.yaw, 0],
  });

  hands(figure, -2.3, -0.42);
  figure.face = "hurt";
  figure.lean = 0.2 + breath * 0.02;
  figure.legLeft = -1.42;
  figure.legRight = -1.3;
  figure.roll = 0.1 + Math.sin(own * 1.1) * 0.03;
  figure.squash = 0.97 + breath * 0.012;
  figure.x += 0.36 * size;
  figure.y -= 0.13 * size;
  figure.yaw = now.yaw * 0.6;
  figure.z += 0.16 * size;
};

const naps = ({ actor, figure, own }: Moment) => {
  const breath = wave(own, 4.6);

  hands(figure, -0.7, 0.1);
  figure.face = "asleep";
  figure.lean = -0.5 + breath * 0.02;
  figure.roll = (actor.seed - 0.5) * 0.4 + breath * 0.015;
  figure.squash = 0.98 + breath * 0.015;
  figure.z += 0.12;
};

const sips = (moment: Moment) => {
  const { actor, crowd, figure, isBlinking, own, size } = moment;
  const cycle = own % 7;
  const up = smooth(3.4, 4, cycle) * (1 - smooth(5.4, 6, cycle));

  hands(figure, -0.75, 0.05);
  figure.armRight = -1.1 - 0.75 * up;
  figure.outRight = -0.28 - 0.1 * up;
  figure.face = isBlinking || up > 0.8 ? "blink" : "calm";
  figure.lean = -0.18 - 0.06 * up;
  figure.roll = 0.03 * wave(own, 5);
  figure.z += 0.06;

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

const rests = (moment: Moment) => {
  const { actor, crowd, figure, size } = moment;
  const turn = (actor.seed - 0.5) * 0.9;

  crowd.prop(
    "bag",
    {
      at: [actor.x, actor.y, actor.z],
      size: 0.92 * size,
      turn: [0, turn, 0],
    },
    BAGS[Math.floor(actor.seed * 53) % BAGS.length],
    actor.here
  );
  figure.legLeft = -1.15;
  figure.legRight = -1.05;
  figure.y += 0.06;
  figure.yaw = turn;

  if (Math.floor(actor.seed * 89) % 4 === 0) {
    sips(moment);
  } else {
    naps(moment);
  }
};

/** How the staff of the headquarters does what the people of other towns do in their own way. */
export const HOUSE_ACTS = {
  failed: fails,
  idle: rests,
  working: works,
} satisfies Acts;
