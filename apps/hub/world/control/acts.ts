import { smooth } from "@/world/engine/motion";
import { ROOM } from "@/world/control/palette";
import { PIT } from "@/world/control/site";
import type { Figure } from "@/world/town/crowd";
import { beside, hands, wave } from "@/world/town/poses";
import type { Acts, Moment } from "@/world/town/poses";

const SMOKE = 0x9a_a2_ae;
const CUPS = [ROOM.mint, ROOM.amber, 0xf8_ee_db, 0x8c_c8_e8] as const;
const CUSHIONS = [ROOM.amber, 0x7c_c4_b4, 0xe8_9c_50, 0xf4_dc_a0] as const;

const pick = <T>(list: readonly [T, ...T[]], seed: number) =>
  list[Math.floor(seed * 53) % list.length] ?? list[0];

const smokes = (
  { actor, crowd, own }: Moment,
  [x, y, z]: readonly [number, number, number]
) => {
  const count = 7;

  for (let index = 0; index < count; index += 1) {
    const part = (own / 3.6 + index / count) % 1;
    const large = smooth(0, 0.25, part) * (1 - smooth(0.6, 1, part));

    crowd.prop(
      "puff",
      {
        at: [
          x + Math.sin(own * 0.8 + index * 2.1) * 0.2 * part,
          y + part * 1.5,
          z - part * 0.12,
        ],
        size: Math.max(0.01, large * 1.5 * (0.7 + part) * actor.here),
        turn: [0, index * 2 + own * 0.3, part],
      },
      index % 2 === 0 ? SMOKE : 0x74_7c_8c
    );
  }
};

const presses = (figure: Figure, own: number) => {
  const quick = own % 5 < 3.6 ? 1 : 0.15;

  hands(figure, -1.18, -0.12);
  figure.armLeft += 0.17 * wave(own, 0.34) * quick;
  figure.armRight -= 0.17 * wave(own, 0.29) * quick;
  figure.roll = 0.03 * wave(own, 2.9);
};

const turnsDial = (figure: Figure, own: number) => {
  const turn = wave(own, 2.6);

  hands(figure, -1.1, 0.1);
  figure.armRight = -1.34;
  figure.outRight = -0.12 + 0.24 * turn;
  figure.roll = 0.05 * turn;
  figure.yaw += 0.07 * turn;
};

const talks = (figure: Figure, own: number) => {
  const nod = wave(own, 0.9);

  hands(figure, -1.05, 0.05);
  figure.armRight = -2.42 + 0.05 * nod;
  figure.outRight = -0.34;
  figure.armLeft = -0.9 + 0.3 * wave(own, 1.6);
  figure.lean += 0.03 * nod;
  figure.roll = -0.07;
};

const readsOut = (moment: Moment) => {
  const { actor, crowd, figure, own, size } = moment;
  const [x, z] = beside(moment, 0, 0.36);

  hands(figure, -1.35, -0.3);
  figure.lean = 0.08;
  figure.yaw += 0.08 * wave(own, 4.1);
  crowd.prop(
    "paper",
    { size, at: [x, figure.y + 0.52 * size, z], turn: [0, figure.yaw, 0] },
    undefined,
    actor.here
  );
};

const works = (moment: Moment) => {
  const { actor, crowd, figure, isBlinking, own, size } = moment;
  const kind = Math.floor(actor.seed * 97) % 5;
  const cycle = own % 12.5;
  const up = smooth(10.4, 10.8, cycle) * (1 - smooth(11.8, 12.3, cycle));

  figure.face = isBlinking ? "blink" : "busy";
  figure.lean = 0.12;

  if (actor.folk.isHelper) {
    crowd.crate({
      at: [actor.x, actor.y, actor.z],
      size: 0.92,
      turn: [0, actor.yaw, 0],
    });
    figure.y += 0.3;
  }

  if (kind === 3) {
    turnsDial(figure, own);
  } else if (kind === 4) {
    talks(figure, own);
  } else if (kind === 2 && !actor.folk.isHelper) {
    readsOut(moment);
  } else {
    presses(figure, own);
  }

  if (up > 0) {
    figure.armLeft += (-2.7 - figure.armLeft) * up;
    figure.armRight += (-2.7 - figure.armRight) * up;
    figure.outLeft += 0.4 * up;
    figure.outRight += 0.4 * up;
    figure.face = "glad";
    figure.lean -= 0.14 * up;
    figure.y += Math.abs(Math.sin(own * 7)) * 0.09 * up * size;
  }
};

const fails = (moment: Moment) => {
  const { actor, crowd, figure, now, own, size } = moment;
  const breath = wave(own, 3.4);
  const here = Math.max(0.01, actor.here);
  const [atX, atZ] = beside(moment, -0.42, -0.2);
  const [tornX, tornZ] = beside(moment, -0.2, 0.5);
  const look = Math.tanh(Math.sin(own * 0.9) * 4);

  crowd.broke({
    at: [atX, actor.y, atZ],
    size: 1.02 * size * here,
    turn: [0, now.yaw * 0.8, 0],
  });
  smokes(moment, [atX, actor.y + 1.4 * size, atZ - 0.05]);
  crowd.tear({
    at: [tornX, actor.y, tornZ],
    size: size * here,
    turn: [0, now.yaw, 0],
  });

  figure.x += 0.42 * size;
  figure.z += 0.14 * size;
  figure.yaw = now.yaw + 0.05 + look * 0.16;
  figure.face = "hurt";
  figure.lean = 0.06 + breath * 0.02;
  figure.squash = 0.97 + breath * 0.012;
  figure.armLeft = -0.5;
  figure.outLeft = 0.75 + 0.1 * breath;
  figure.armRight = -1.75 + 0.06 * breath;
  figure.outRight = 0.42;

  const [x, z] = beside(moment, 0.46, 0.34);
  const [groundX, groundZ] = beside(moment, 0.52, 0.42);
  const y = figure.y + 0.66 * size;

  crowd.prop(
    "plug",
    { size: 1.15 * size, at: [x, y, z], turn: [0, figure.yaw, 0.2 * breath] },
    undefined,
    here
  );
  crowd.prop(
    "lead",
    {
      at: [groundX, actor.y, groundZ],
      size: Math.max(0.01, y - actor.y - 0.16),
      turn: [-0.12, figure.yaw, 0.1],
    },
    undefined,
    here
  );
};

const sits = (figure: Figure) => {
  figure.legLeft = -1.4;
  figure.legRight = -1.3;
  hands(figure, -0.7, 0.08);
};

const naps = ({ actor, figure, own }: Moment) => {
  const breath = wave(own, 4.6);

  figure.face = "asleep";
  figure.lean = -0.2 + breath * 0.02;
  figure.roll = (actor.seed - 0.5) * 0.7 + breath * 0.02;
  figure.squash = 0.97 + breath * 0.02;
};

const sips = (moment: Moment) => {
  const { actor, crowd, figure, isBlinking, own, size } = moment;
  const cycle = own % 7;
  const up = smooth(3.4, 4, cycle) * (1 - smooth(5.4, 6, cycle));

  figure.armRight = -1.1 - 0.75 * up;
  figure.outRight = -0.28 - 0.1 * up;
  figure.face = isBlinking || up > 0.8 ? "blink" : "glad";
  figure.lean = -0.08 * up;
  figure.roll = 0.03 * wave(own, 5);

  const [x, z] = beside(moment, 0.14, 0.4 - 0.05 * up);

  crowd.prop(
    "cup",
    {
      size: size * 1.15,
      at: [x, figure.y + (0.42 + 0.2 * up) * size, z],
      turn: [-0.5 * up, figure.yaw, 0],
    },
    pick(CUPS, actor.seed),
    actor.here
  );
};

const lies = (moment: Moment) => {
  const { actor, crowd, figure, own, size } = moment;
  const breath = wave(own, 4.8);

  crowd.prop(
    "cushion",
    {
      size,
      at: [actor.x, actor.y, actor.z],
      turn: [0, actor.yaw, 0],
    },
    pick(CUSHIONS, actor.seed),
    actor.here
  );
  figure.face = "asleep";
  figure.lean = -1.22 + breath * 0.015;
  figure.roll = 0;
  figure.squash = 0.98 + breath * 0.02;
  figure.y += 0.3 * size;
  hands(figure, -0.35, 0.55);
  figure.legLeft = -0.15;
  figure.legRight = 0.1;
};

const watches = (moment: Moment) => {
  const { actor, crowd, figure, isBlinking, own, size } = moment;

  crowd.prop(
    "stool",
    { size, at: [actor.x, actor.y, actor.z], turn: [0, actor.yaw, 0] },
    undefined,
    actor.here
  );
  sits(figure);
  figure.y += 0.12 * size;
  figure.face = isBlinking ? "blink" : "glad";
  figure.lean = -0.16;
  figure.yaw += 0.05 * wave(own, 6);

  if (actor.seed > 0.4) {
    sips(moment);
  }
};

const rests = (moment: Moment) => {
  const { actor, figure, size } = moment;
  const kind = Math.floor(actor.seed * 89) % 5;

  if (actor.y > -0.05) {
    watches(moment);

    return;
  }

  const isOnSofa = actor.y > PIT.floor + 0.1;

  sits(figure);

  if (isOnSofa) {
    figure.y -= 0.1 * size;
    figure.yaw += (actor.seed - 0.5) * 0.5;
  } else if (kind < 2) {
    lies(moment);

    return;
  } else {
    figure.y -= 0.15 * size;
  }

  if (kind % 2 === 0) {
    sips(moment);
  } else {
    naps(moment);
  }
};

/** How the staff of mission control does what the people of other towns do in their own way. */
export const CONTROL_ACTS = {
  failed: fails,
  idle: rests,
  working: works,
} satisfies Acts;
