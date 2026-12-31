import { smooth } from "@/world/engine/motion";
import { DESK } from "@/world/hq/floor";
import { HOUSE } from "@/world/hq/palette";
import { beside, hands, wave } from "@/world/town/poses";
import type { Acts, Moment } from "@/world/town/poses";

const REACH = 0.8;
const RAINS = 6;
const OVER = 0.7;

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
    { at: [x, y, z], size: 1.42, turn: [0, actor.yaw, 0] },
    undefined,
    actor.here
  );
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
    { at: [x, y, z], size: 1.3, turn: [0, actor.yaw + 0.08, 0] },
    undefined,
    actor.here
  );
  crowd.prop(
    "pencil",
    { at: [penX, y + 0.02, penZ], size: 1.6, turn: [0, actor.yaw, 0] },
    undefined,
    actor.here
  );
};

const WORK = [typesOn, typesOn, drawsOn] as const;

const works = (moment: Moment) => {
  const { actor, figure, isBlinking, own } = moment;
  const cycle = own % 11;
  const up = smooth(9.1, 9.5, cycle) * (1 - smooth(10.3, 10.8, cycle));

  figure.face = isBlinking ? "blink" : "busy";
  figure.lean = 0.12;
  figure.legLeft = -1.35;
  figure.legRight = -1.35;
  figure.y += actor.folk.isHelper ? 0.34 : 0.1;

  WORK[Math.floor(actor.seed * 97) % WORK.length]?.(moment, DESK);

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
  const drift = 0.05 * wave(own, 5.2);
  const large = 0.72 * size * here;
  const over = actor.y + OVER * size + 0.03 * wave(own, 3.1);

  crowd.broke({
    at: [actor.x + drift, over, actor.z],
    size: large,
    turn: [0, now.yaw, 0],
  });

  for (let index = 0; index < RAINS; index += 1) {
    const part = (own * 1.4 + index * 0.37) % 1;
    const round = index * 2.4;

    crowd.prop(
      "drop",
      {
        at: [
          actor.x + drift + Math.sin(round) * 0.4 * size,
          over + 0.9 * large - part * 1.4 * size,
          actor.z + Math.cos(round) * 0.3 * size,
        ],
        size: here * size,
        turn: [0, 0, 0],
      },
      HOUSE.aqua
    );
  }

  const [tornX, tornZ] = beside(moment, -0.5, 0.3);

  crowd.tear({
    at: [tornX, actor.y, tornZ],
    size: size * here,
    turn: [0, now.yaw + 0.2, 0],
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

const rests = ({ actor, figure, isBlinking, own, size }: Moment) => {
  const breath = wave(own, 4.6);
  const isAwake = (own + actor.seed * 19) % 23 < 13;
  const open = isBlinking ? "blink" : "calm";

  hands(figure, -0.6, 0.1);
  figure.face = isAwake ? open : "asleep";
  figure.lean = isAwake ? -0.03 : 0.12 + breath * 0.02;
  figure.legLeft = -1.35 + 0.1 * wave(own, 2.6);
  figure.legRight = -1.3 - 0.1 * wave(own, 2.6);
  figure.roll = 0.05 * wave(own, 6);
  figure.squash = 0.98 + breath * 0.015;
  figure.y -= 0.12 * size;
};

/** How the staff of the headquarters does what the people of other towns do in their own way. */
export const houseActs = () =>
  ({
    failed: fails,
    idle: rests,
    unknown: ({ actor, figure }) => {
      figure.face = "blank";
      figure.here = 2 + actor.here;
      figure.lean = 0.05;
      figure.legLeft = -1.35;
      figure.legRight = -1.35;
      figure.y += 0.1;
    },
    working: works,
  }) satisfies Acts;
