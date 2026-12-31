import { smooth } from "@/world/engine/motion";
import type { Vec3 } from "@/world/engine/types";
import { BEAT, tossAt } from "@/world/kitchen/dishes";
import type { DishId } from "@/world/kitchen/dishes";
import { COUNTER } from "@/world/kitchen/floor";
import type { House, Stove } from "@/world/kitchen/floor";
import { beside, hands, hop, letterOf, wave } from "@/world/town/poses";
import type { Acts, Moment } from "@/world/town/poses";

const TOP = COUNTER.high;
const SMOKE = 5;
const EVERY = 1.8;
const LEAST = 0.001;

interface Tool {
  readonly at: Vec3;
  readonly size?: number;
  readonly turn?: Vec3;
}

const holds = (
  { actor, crowd }: Moment,
  name: string,
  { at, size = 1.3, turn = [0, 0, 0] }: Tool
) => {
  crowd.prop(name, { at, size, turn }, undefined, actor.here);
};

const tosses = ({ figure, now }: Moment, stove: Stove) => {
  const up = tossAt(now.idle);
  const side = Math.sign(figure.x - stove.x);

  hands(figure, -1.18 - 0.44 * up, -0.2);
  figure.lean = 0.1 - 0.16 * up;
  figure.yaw -= side * 0.42;
  figure.squash = 1 + 0.03 * up;
  figure.face = up > 0.2 ? "glad" : figure.face;
};

const pounds = (moment: Moment, { x, z }: Stove) => {
  const { figure, now } = moment;
  const part = (now.idle % BEAT.pound) / BEAT.pound;
  const up = part < 0.6 ? smooth(0, 0.6, part) : 1 - smooth(0.6, 0.72, part);

  hands(figure, -1.3 - 0.66 * up, -0.34);
  figure.lean = 0.14 - 0.08 * up;
  figure.yaw -= Math.sign(figure.x - x) * 0.4;
  holds(moment, "pestle", {
    at: [x + 0.06, TOP + 0.62 + 0.34 * up, z + COUNTER.z - 0.1],
    turn: [0.1, 0, Math.sign(x - figure.x) * -0.2],
  });
};

const fans = (moment: Moment) => {
  const { actor, figure, now } = moment;
  const swing = wave(now.idle, BEAT.fan);
  const [x, z] = beside(moment, -0.1, 0.42);

  hands(figure, -0.8, 0.1);
  figure.armRight = -1.4;
  figure.outRight = -0.2 + 0.2 * swing;
  figure.lean = 0.12;
  holds(moment, "fan", {
    at: [x + 0.08 * swing, actor.y + 0.86, z],
    turn: [0.5, figure.yaw, 0.5 + 0.55 * swing],
  });
};

const stirs = (moment: Moment) => {
  const { actor, figure, own } = moment;
  const [across, front] = [wave(own, 1.9), wave(own, 1.9, 0.25)];
  const side = actor.seed < 0.5 ? 1 : -1;

  const [x, z] = beside(
    moment,
    side * 0.18 + 0.12 * across,
    0.62 + 0.08 * front
  );

  hands(figure, -0.7, 0.14);

  if (side > 0) {
    figure.armRight = -1.36 - 0.08 * front;
    figure.outRight = -0.08 + 0.12 * across;
  } else {
    figure.armLeft = -1.36 - 0.08 * front;
    figure.outLeft = -0.08 - 0.12 * across;
  }

  figure.lean = 0.13;
  figure.roll = 0.03 * across;
  holds(moment, "ladle", {
    at: [x, TOP + 0.46, z],
    turn: [-0.42 + 0.1 * front, figure.yaw, 0.16 * across],
  });
};

const ladles = (moment: Moment) => {
  const { figure, own } = moment;
  const part = (own % 2.6) / 2.6;
  const up = smooth(0.1, 0.4, part) * (1 - smooth(0.7, 0.95, part));
  const [x, z] = beside(moment, 0.24, 0.58 - 0.12 * up);

  hands(figure, -0.9, -0.1);
  figure.armRight = -1.25 - 0.75 * up;
  figure.lean = 0.16 - 0.14 * up;
  holds(moment, "ladle", {
    at: [x, TOP + 0.36 + 0.62 * up, z],
    turn: [-0.5 + 0.2 * up, figure.yaw, 0.5 * up],
  });
};

const flips = (moment: Moment) => {
  const { figure, own } = moment;
  const part = (own % 2.2) / 2.2;
  const up = smooth(0.3, 0.45, part) * (1 - smooth(0.55, 0.75, part));
  const [x, z] = beside(moment, 0.16, 0.6);

  hands(figure, -1, -0.1);
  figure.armRight = -1.25 - 0.5 * up;
  figure.lean = 0.16 - 0.1 * up;
  holds(moment, "spatula", {
    at: [x, TOP + 0.38 + 0.3 * up, z],
    turn: [-0.7 + 0.9 * up, figure.yaw, 0.1],
  });
};

const chops = (moment: Moment) => {
  const { figure, own } = moment;
  const quick = own % 5 < 3.6 ? 0.36 : 0.9;
  const up = Math.abs(wave(own, quick * 2));
  const [x, z] = beside(moment, 0.1, 0.56);

  hands(figure, -1.02, -0.3);
  figure.armRight = -1.16 - 0.34 * up;
  figure.lean = 0.17;
  holds(moment, "cleaver", {
    at: [x, TOP + 0.34 + 0.2 * up, z],
    turn: [-0.3 * up, figure.yaw - 0.2, 0],
  });
};

const pulls = (moment: Moment) => {
  const { actor, crowd, figure, now } = moment;
  const part = (now.idle % BEAT.pull) / BEAT.pull;
  const up = smooth(0.08, 0.36, part) * (1 - smooth(0.66, 0.8, part));
  const [highX, highZ] = beside(moment, 0.34, 0.4);
  const [lowX, lowZ] = beside(moment, -0.26, 0.5);
  const high = actor.y + 1.02 + 0.92 * up;
  const low = actor.y + 0.92;

  figure.armRight = -1.3 - 1.42 * up;
  figure.outRight = 0.14;
  figure.armLeft = -1.12;
  figure.outLeft = -0.06;
  figure.lean = 0.06 - 0.1 * up;
  figure.roll = -0.05 * up;
  figure.face = up > 0.8 ? "glad" : figure.face;
  holds(moment, "mug", { at: [highX, high, highZ], turn: [0.2, 0, 1.2 * up] });
  holds(moment, "mug", { at: [lowX, low, lowZ] });

  if (up > 0.7) {
    const long = high - low - 0.16;

    crowd.prop(
      "stream",
      {
        at: [(highX + lowX) / 2, low + 0.12 + long / 2, (highZ + lowZ) / 2],
        size: long,
        turn: [0, 0, Math.atan2(lowX - highX, long)],
      },
      undefined,
      actor.here
    );
  }
};

type Does = (moment: Moment, stove: Stove) => void;

const COOKS = {
  curry: [stirs, ladles],
  grill: [flips, fans],
  mortar: [pounds, chops],
  noodles: [ladles, stirs],
  roti: [flips, ladles],
  steamer: [fans, stirs],
  tea: [pulls, stirs],
  wok: [tosses, ladles],
} satisfies Record<DishId, readonly [Does, Does]>;

const works = (moment: Moment, { stoves }: House) => {
  const { actor, crowd, figure, isBlinking, own } = moment;
  const { folk, seed, x, yaw } = actor;
  const stove = stoves.find(({ name }) => name === folk.machine);

  figure.face = isBlinking ? "blink" : "busy";
  figure.y += folk.isHelper ? 0.26 : 0;

  if (stove === undefined) {
    return;
  }

  const off = x - stove.x;
  const [first, second] = COOKS[stove.dish];

  if (Math.abs(off) > 1.2) {
    (off < 0 ? chops : ladles)(moment);
  } else {
    (off > 0 ? first : second)(moment, stove);
  }

  crowd.parcel(
    {
      at: [x + (off > 0 ? 0.42 : -0.42), TOP, stove.z + COUNTER.z + 0.24],
      size: 1.02,
      turn: [0, yaw + 0.05 * wave(own, 7 + seed), 0],
    },
    letterOf(folk.project),
    actor.here
  );
};

const waits = (moment: Moment) => {
  const { actor, crowd, figure, now, own, size } = moment;
  const up = hop(own, EVERY) * 0.7;
  const swing = 0.08 * wave(own, EVERY);

  crowd.crate({
    size,
    at: [actor.x, actor.y, actor.z],
    turn: [0, now.yaw + 0.1, 0],
  });
  figure.armLeft = -2.86;
  figure.armRight = -2.86;
  figure.outLeft = 0.14 + 0.08 * up;
  figure.outRight = 0.14 + 0.08 * up;
  figure.face = "ask";
  figure.legLeft = -0.2 * up;
  figure.legRight = 0.16 * up;
  figure.roll = swing * 0.5;
  figure.squash = 1 + up * 0.05;
  figure.y += 0.31 * size + up * 0.18;
  figure.yaw = now.yaw;

  if (actor.asks === 0) {
    figure.armLeft = -0.3;
    figure.outLeft = 0.3;

    return;
  }

  const [x, z] = beside(moment, -Math.sin(swing) * 0.4, 0.2);

  crowd.ask(
    {
      at: [x, figure.y + 1.34 * size, z],
      size: 0.86 * size * Math.max(0.01, actor.here),
      turn: [0.04, figure.yaw, swing],
    },
    actor.asks
  );
};

const fails = (moment: Moment) => {
  const { actor, crowd, figure, now, own, size } = moment;
  const breath = wave(own, 3.4);
  const here = Math.max(0.01, actor.here);
  const peeks = own % 6 < 1.6 ? 0.07 : 0;

  figure.yaw = now.yaw * 0.7;
  figure.face = "hurt";
  hands(figure, -1.2, -0.12);
  figure.lean = 0.05 + breath * 0.02;
  figure.roll = 0.05 + peeks;
  figure.squash = 0.96 + breath * 0.012;

  const [panX, panZ] = beside(moment, -0.72, 0.3);
  const [lidX, lidZ] = beside(moment, 0.1, 0.42);

  crowd.tear({
    at: [panX, actor.y, panZ],
    size: 0.98 * size * here,
    turn: [0, figure.yaw + 0.24, 0],
  });
  crowd.broke({
    at: [lidX, actor.y + 0.32 * size, lidZ],
    size: 0.92 * size * here,
    turn: [0, figure.yaw, -0.06 - peeks],
  });

  for (let index = 0; index < SMOKE; index += 1) {
    const part = (own * 0.2 + index / SMOKE) % 1;
    const large = (0.05 + part * 0.2) * smooth(1, 0.72, part) * here;
    const drift = 0.12 * wave(index * 0.37 + part, 1.3) - 0.34 * part;

    holds(moment, "puff", {
      at: [
        panX + drift * size,
        actor.y + (0.44 + part * 1.05) * size,
        panZ + 0.1 * wave(index, 2.7),
      ],
      size: Math.max(LEAST, large * size),
      turn: [index, index * 2 + part, 0],
    });
  }
};

const rests = (moment: Moment) => {
  const { actor, figure, isBlinking, own, size } = moment;
  const breath = wave(own, 4.6);
  const cycle = (own + actor.seed * 19) % 23;
  const isAwake = cycle < 15;
  const sips = smooth(3, 3.6, cycle) * (1 - smooth(5.4, 6, cycle));
  const open = isBlinking ? "blink" : "calm";

  hands(figure, -0.7, 0.06);
  figure.face = isAwake ? open : "asleep";
  figure.lean = isAwake ? 0.02 : 0.16 + breath * 0.02;
  figure.legLeft = -1.42 + 0.1 * wave(own, 2.6);
  figure.legRight = -1.36 - 0.1 * wave(own, 2.6);
  figure.roll = 0.04 * wave(own, 6);
  figure.squash = 0.98 + breath * 0.015;
  figure.y -= 0.12 * size;

  if (!isAwake) {
    return;
  }

  figure.armRight = -0.95 - 1.05 * sips;
  figure.lean -= 0.1 * sips;

  const [x, z] = beside(moment, 0.24 - 0.12 * sips, 0.38 - 0.02 * sips);

  holds(moment, "glass", {
    at: [x, figure.y + (0.42 + 0.34 * sips) * size, z],
    turn: [-0.4 * sips, figure.yaw, 0],
  });
};

/** How the crew of the restaurant does what the people of other towns do in their own way. */
export const crewActs = (town: House) =>
  ({
    blocked: waits,
    failed: fails,
    idle: rests,
    working: (moment) => {
      works(moment, town);
    },
  }) satisfies Acts;
