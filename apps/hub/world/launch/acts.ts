import { smooth } from "@/world/engine/motion";
import { PORT } from "@/world/launch/palette";
import { beside, hands, wave } from "@/world/town/poses";
import type { Acts, Moment } from "@/world/town/poses";

const PUFFS = 5;
const SPARK = 0xbc_e4_ff;

const heldAt = (moment: Moment, right: number, front: number, up: number) => {
  const { figure, size } = moment;
  const [x, z] = beside(moment, right, front);

  return [x, figure.y + up * size, z] as const;
};

const welds = (moment: Moment) => {
  const { actor, crowd, figure, own, size } = moment;
  const burns = own % 5.2 < 3.7;
  const shiver = burns ? 0.02 * wave(own, 0.09) : 0;
  const along = 0.1 * wave(own, 5.2);

  hands(figure, -1.18, -0.3);
  figure.armRight += shiver;
  figure.outRight = -0.3 - along;
  figure.lean = 0.2;
  crowd.prop(
    "torch",
    {
      size,
      at: heldAt(moment, 0.1 + along, 0.42, 0.42),
      turn: [1.05, figure.yaw, 0],
    },
    undefined,
    actor.here
  );

  if (!burns) {
    return;
  }

  const at = heldAt(moment, 0.1 + along, 0.8, 0.56);
  const flicker = 0.75 + 0.25 * wave(own, 0.13) * wave(own, 0.31);

  crowd.prop(
    "spark",
    {
      at,
      size: 0.52 * flicker * size,
      turn: [0, moment.now.yaw, own * 9],
    },
    undefined,
    actor.here
  );
  crowd.halos.add([at[0], at[1], at[2]], {
    always: true,
    hex: SPARK,
    power: 0.7 * flicker * actor.here,
    size: 1.9,
  });
};

const paints = (moment: Moment) => {
  const { actor, crowd, figure, own, size } = moment;
  const up = wave(own, 1.5);

  hands(figure, -1.2, -0.12);
  figure.armRight = -1.4 - 0.42 * up;
  figure.armLeft = -0.7;
  figure.lean = 0.12 - 0.05 * up;
  crowd.prop(
    "roller",
    {
      size,
      at: heldAt(moment, 0.16, 0.4, 0.46 + 0.16 * up),
      turn: [0.66, figure.yaw, 0],
    },
    PORT.amber,
    actor.here
  );
};

const turns = (moment: Moment) => {
  const { actor, crowd, figure, own, size } = moment;
  const at = own % 2.1;
  const pull = smooth(0, 1, at) * (1 - smooth(1.3, 1.9, at));

  hands(figure, -1.3, -0.34);
  figure.armRight -= 0.5 * pull;
  figure.armLeft -= 0.32 * pull;
  figure.lean = 0.2 - 0.14 * pull;
  figure.roll = 0.07 * pull;
  crowd.prop(
    "wrench",
    {
      size,
      at: heldAt(moment, 0.06, 0.46, 0.42 + 0.1 * pull),
      turn: [0.7 - 0.5 * pull, figure.yaw, 0.7 - 1.1 * pull],
    },
    undefined,
    actor.here
  );
};

const WORK = [welds, turns, paints, welds, paints] as const;

const works = (moment: Moment) => {
  const { actor, figure, isBlinking, own } = moment;
  const cycle = own % 12;
  const up = smooth(10.2, 10.6, cycle) * (1 - smooth(11.3, 11.8, cycle));

  figure.face = isBlinking ? "blink" : "busy";
  figure.y += actor.folk.isHelper ? 0.24 : 0;
  figure.yaw += 0.08 * wave(own, 6.1);

  if (up > 0) {
    hands(figure, -1.1 - 1.7 * up, 0.24 * up);
    figure.face = "glad";
    figure.y += 0.12 * up * Math.abs(wave(own, 0.7));

    return;
  }

  WORK[Math.floor(actor.seed * 97) % WORK.length]?.(moment);
};

const fails = (moment: Moment) => {
  const { actor, crowd, figure, now, own, size } = moment;
  const here = Math.max(0.01, actor.here);
  const breath = wave(own, 3.4);
  const [bagX, bagZ] = beside(moment, 0.08, 0.52);
  const [standX, standZ] = beside(moment, -0.7, 0.04);
  const shiver = 0.03 * wave(own, 0.17) * (own % 3 < 1.1 ? 1 : 0.2);

  crowd.broke({
    at: [bagX, actor.y, bagZ],
    size: size * here * 0.92,
    turn: [0, now.yaw, 0],
  });
  crowd.tear({
    at: [standX, actor.y, standZ],
    size: size * here * 0.98,
    turn: [0, now.yaw * 0.9 + shiver, shiver],
  });

  for (let index = 0; index < PUFFS; index += 1) {
    const part = (own * 0.42 + index / PUFFS) % 1;
    const large = 0.2 * Math.sin(Math.min(1, part * 1.3) * Math.PI) * here;

    if (large > 0.02) {
      crowd.prop("puff", {
        at: [
          standX - (0.1 + part * 0.34) * size,
          actor.y + (0.12 + part * 0.62) * size,
          standZ + 0.16 * size * Math.sin(index * 2.4),
        ],
        size: large * size,
        turn: [index, index * 2, 0],
      });
    }
  }

  hands(figure, -2.5, -0.32);
  figure.face = "hurt";
  figure.lean = 0.12 + breath * 0.02;
  figure.legLeft = -1.5;
  figure.legRight = -1.42;
  figure.roll = 0.05 * Math.sin(own * 1.1);
  figure.squash = 0.97 + breath * 0.012;
  figure.y -= 0.12 * size;
  figure.yaw = now.yaw * 0.8;
};

const rests = ({ actor, figure, isBlinking, own, size }: Moment) => {
  const breath = wave(own, 4.6);
  const isAwake = (own + actor.seed * 19) % 23 < 12;
  const open = isBlinking ? "blink" : "calm";

  hands(figure, -0.7, 0.2);
  figure.face = isAwake ? open : "asleep";
  figure.lean = -0.2 + breath * 0.015;
  figure.legLeft = -1.3 + 0.08 * wave(own, 2.8);
  figure.legRight = -1.24 - 0.08 * wave(own, 2.8);
  figure.roll = 0.04 * wave(own, 6);
  figure.squash = 0.98 + breath * 0.014;
  figure.y += 0.13 * size;
};

/** How the crew does what the people of other towns do in their own way. */
export const crewActs = () =>
  ({
    failed: fails,
    idle: rests,
    unknown: ({ actor, figure }) => {
      figure.face = "blank";
      figure.here = 2 + actor.here;
      figure.lean = 0.05;
      figure.yaw += (actor.seed - 0.5) * 0.4;
    },
    working: works,
  }) satisfies Acts;
