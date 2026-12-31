import type { AgentStatus } from "@/lib/agents";
import { smooth } from "@/world/engine/motion";
import type { Actor, Body, Now } from "@/world/engine/types";
import type { Crowd, Figure } from "@/world/town/crowd";
import type { Character } from "@/world/town/trade";

const TURN = Math.PI * 2;
const LARGE = 1.33;
const HELPER = 0.7;
const STEP = 4.1;

/** Goes from -1 to 1 and back in `every` seconds. */
export const wave = (time: number, every: number, at = 0) =>
  Math.sin((time / every + at) * TURN);

/** How far up somebody is who hops twice in `every` seconds, from 0 to 1. */
export const hop = (time: number, every: number) => {
  const part = (time % every) / every;

  if (part < 0.28) {
    return Math.sin((part / 0.28) * Math.PI);
  }

  return part > 0.34 && part < 0.56
    ? 0.62 * Math.sin(((part - 0.34) / 0.22) * Math.PI)
    : 0;
};

const sizeOf = ({ asks, folk }: Actor) =>
  LARGE * (folk.isHelper && asks === 0 ? HELPER : 1);

/** The letter work of a project is marked with. */
export const letterOf = (project: string) =>
  String.fromCodePoint(project.trim().codePointAt(0) ?? 63).toUpperCase();

/** Somebody at one moment, with the figure that its pose fills in. */
export interface Moment {
  readonly actor: Actor;
  readonly character: Character;
  readonly crowd: Crowd;
  readonly figure: Figure;
  readonly isBlinking: boolean;
  readonly now: Now;
  readonly own: number;
  readonly size: number;
}

/** The point of the ground so far to the right and to the front of somebody. */
export const beside = (
  { figure, size }: Moment,
  right: number,
  front: number
) => {
  const { x, yaw, z } = figure;

  return [
    x + (Math.cos(yaw) * right + Math.sin(yaw) * front) * size,
    z + (-Math.sin(yaw) * right + Math.cos(yaw) * front) * size,
  ] as const;
};

/** Lifts both arms, and spreads them by `out`. */
export const hands = (figure: Figure, both: number, out: number) => {
  figure.armLeft = both;
  figure.armRight = both;
  figure.outLeft = out;
  figure.outRight = out;
};

const works = (moment: Moment) => {
  const { actor, crowd, figure, isBlinking, own, size } = moment;
  const kind = Math.floor(actor.seed * 97) % 3;
  const cycle = own % 7.4;
  let jump = 0;
  let turn = 0.12 * wave(own, 9);

  if (actor.folk.isHelper) {
    crowd.crate({
      at: [actor.x, actor.y, actor.z - 0.04],
      size: 0.94,
      turn: [0, actor.yaw, 0],
    });
    figure.y += 0.3;
  } else {
    figure.y += 0.1;
  }

  figure.face = isBlinking ? "blink" : "busy";
  figure.lean = 0.13;
  figure.yaw += wave(own, 5.3) * 0.1;

  if (cycle > 6.1) {
    const up = smooth(6.1, 6.5, cycle) * (1 - smooth(7, 7.35, cycle));

    hands(figure, -1.15 - 0.95 * up, -0.36);
    figure.face = "glad";
    figure.lean = 0.13 - 0.22 * up;
    jump = up * 0.62;
  } else if (kind === 0) {
    const knead = wave(own, 0.62);

    hands(figure, -1.12, -0.42);
    figure.armLeft += 0.36 * knead;
    figure.armRight -= 0.36 * knead;
    figure.y += Math.abs(wave(own, 1.24)) * 0.025;
    turn += 0.06 * knead;
  } else if (kind === 1) {
    const hit = Math.max(0, wave(own, 0.86));

    hands(figure, -1.12, -0.4);
    figure.armRight = -1 - 1.25 * hit;
    figure.lean = 0.15 - 0.08 * hit;
    jump = Math.max(0, -wave(own, 0.86, 0.08)) * 0.05;
  } else {
    const at = own % 1.9;
    const pull = smooth(0, 1.4, at) * (1 - smooth(1.45, 1.6, at));

    hands(figure, -1.22, -0.42 + 0.95 * pull);
    figure.lean = 0.12 - 0.1 * pull;
    figure.squash = 1 - 0.03 * pull;
  }

  crowd.parcel(
    {
      at: [
        actor.x + Math.sin(figure.yaw) * 0.1,
        actor.y + 0.395 + jump * size,
        actor.z + 0.62 - (jump > 0.2 ? 0.06 : 0),
      ],
      size: 0.8 * (actor.folk.isHelper ? 0.8 : 1),
      turn: [jump > 0.2 ? -0.3 * jump : 0, figure.yaw + turn, 0],
    },
    letterOf(actor.folk.project),
    actor.here
  );
};

const waits = (moment: Moment) => {
  const { actor, crowd, figure, now, own, size } = moment;
  const every = 1.7;
  const part = own % every;
  const up = hop(own, every);

  const isDown = part < 0.06 || (part > every * 0.56 && part < every * 0.64);

  const swing = 0.13 * wave(own, every);

  crowd.crate({
    size,
    at: [actor.x, actor.y, actor.z],
    turn: [0, now.yaw + 0.12, 0],
  });
  hands(figure, -2.86, 0.12 + 0.1 * up);

  if (actor.asks === 0) {
    figure.armLeft = -0.3;
    figure.outLeft = 0.3;
  }

  figure.face = "ask";
  figure.legLeft = -0.25 * up;
  figure.legRight = 0.2 * up;
  figure.roll = swing * 0.5;
  figure.squash = 1 + up * 0.07 - (isDown ? 0.09 : 0);
  figure.y += 0.315 * size + up * 0.24;
  figure.yaw = now.yaw;

  if (actor.asks > 0) {
    const [x, z] = beside(moment, -Math.sin(swing) * 0.4, 0.24);

    crowd.ask(
      {
        at: [x, figure.y + 1.32 * size, z],
        size: 0.8 * size * Math.max(0.01, actor.here),
        turn: [0.04, figure.yaw, swing],
      },
      actor.asks
    );
  }
};

const fails = (moment: Moment) => {
  const { actor, crowd, figure, now, own, size } = moment;
  const breath = wave(own, 3.4);
  const here = Math.max(0.01, actor.here);

  hands(figure, -0.5, 0.5);
  figure.face = "hurt";
  figure.lean = 0.16 + breath * 0.025;
  figure.legLeft = -1.42;
  figure.legRight = -1.3;
  figure.roll = -0.12;
  figure.squash = 0.96 + breath * 0.012;
  figure.y -= 0.15 * size;
  figure.yaw = now.yaw * 0.6;

  const [tornX, tornZ] = beside(moment, 0.18, 0.72);
  const [signX, signZ] = beside(moment, 0.4, -0.2);

  crowd.tear({
    at: [tornX, actor.y, tornZ],
    size: 0.95 * size * here,
    turn: [0, figure.yaw, 0],
  });
  crowd.broke({
    at: [signX, actor.y, signZ],
    size: size * here,
    turn: [0.03, figure.yaw, -0.1],
  });
};

const rests = ({ actor, figure, own, size }: Moment) => {
  const breath = wave(own, 4.6);
  const isAwake = own % 23 < 1.6;

  hands(figure, -0.75, -0.05);
  figure.face = isAwake ? "calm" : "asleep";
  figure.lean = isAwake ? 0.02 : 0.14 + breath * 0.03;
  figure.legLeft = -1.45;
  figure.legRight = -1.38;
  figure.roll = (actor.seed - 0.5) * 0.34 + breath * 0.02;
  figure.squash = 0.97 + breath * 0.02;
  figure.y -= 0.17 * size;
  figure.yaw += (actor.seed - 0.5) * 0.7;
};

const isDone = (moment: Moment) => {
  const { actor, crowd, figure, isBlinking, own, size } = moment;
  const sway = wave(own, 3.1);

  hands(figure, -1.5, -0.4);
  figure.face = isBlinking ? "blink" : "glad";
  figure.roll = sway * 0.05;
  figure.yaw += 0.12 * sway;

  const [x, z] = beside(moment, 0, 0.5);

  crowd.parcel(
    {
      at: [x, actor.y + 0.6 * size, z],
      size: 0.95 * size,
      turn: [0, figure.yaw, 0],
    },
    letterOf(actor.folk.project),
    actor.here
  );
};

const walks = ({ actor, figure, isBlinking }: Moment) => {
  const step = actor.walked * STEP;
  const swing = Math.sin(step);

  figure.armLeft = -swing * 0.7;
  figure.armRight = swing * 0.7;
  figure.face = isBlinking ? "blink" : "calm";
  figure.lean = 0.1;
  figure.legLeft = swing * 0.85;
  figure.legRight = -swing * 0.85;
  figure.roll = swing * 0.06;
  figure.y += Math.abs(Math.cos(step)) * 0.075;
};

/** What somebody does in a world by its status, where that is not what every town does. */
export type Acts = Partial<Record<AgentStatus, (moment: Moment) => void>>;

const acts = (moment: Moment, own: Acts) => {
  const { actor, figure } = moment;
  const does = own[actor.folk.status];

  if (does !== undefined) {
    does(moment);

    return;
  }

  switch (actor.folk.status) {
    case "blocked": {
      waits(moment);
      break;
    }

    case "done": {
      isDone(moment);
      break;
    }

    case "failed": {
      fails(moment);
      break;
    }

    case "idle": {
      rests(moment);
      break;
    }

    case "unknown": {
      figure.face = "blank";
      figure.here = 2 + actor.here;
      figure.lean = 0.05;
      figure.yaw += (actor.seed - 0.5) * 0.4;
      break;
    }

    case "working": {
      works(moment);
      break;
    }

    default: {
      actor.folk.status satisfies never;
    }
  }
};

const carries = ({
  actor,
  character,
  crowd,
  figure,
  isBlinking,
  size,
}: Moment) => {
  const { carry } = actor;

  if (carry === null) {
    return;
  }

  const top = figure.y + (Math.min(1.2, character.build.tall) + 0.02) * size;

  hands(figure, -2.72, 0.16);
  figure.face = isBlinking ? "blink" : "glad";
  figure.lean *= 0.4;
  crowd.parcel(
    {
      at: [figure.x, top, figure.z],
      size: 1.15 * size,
      turn: [figure.roll * 0.5, figure.yaw + figure.roll, 0],
    },
    letterOf(carry.project),
    actor.here
  );
  crowd.halos.add([figure.x, top + 0.25, figure.z], {
    hex: 0xff_df_9c,
    power: 0.5,
    size: 2.3,
  });
};

/**
 * Puts somebody in its pose, as the character it is cast as. Every motion is told by the clock alone, so
 * any moment can be drawn again.
 */
export const pose = (
  crowd: Crowd,
  actor: Actor,
  now: Now,
  castOf: (app: string, seed: number) => Character,
  does: Acts = {}
) => {
  const size = sizeOf(actor);
  const own = now.idle + actor.seed * 40;
  const { app, host } = actor.folk;
  const character = castOf(app, actor.seed);

  const figure: Figure = {
    size,
    armLeft: 0,
    armRight: 0,
    face: "calm",
    here: actor.here,
    lean: 0,
    legLeft: 0,
    legRight: 0,
    outLeft: 0.28,
    outRight: 0.28,
    roll: 0,
    squash: 1,
    x: actor.x,
    y: actor.y,
    yaw: actor.yaw,
    z: actor.z,
  };

  const moment: Moment = {
    actor,
    character,
    crowd,
    figure,
    now,
    own,
    size,
    isBlinking: own % 4.3 < 0.13,
  };

  if (actor.act === "act") {
    acts(moment, does);
  } else if (actor.act === "walk") {
    walks(moment);
  }

  carries(moment);

  if (actor.isPointed) {
    crowd.halos.add([actor.x, actor.y + 0.1, actor.z], {
      always: true,
      hex: 0xff_e3_ae,
      power: 0.34,
      size: 3,
    });
  }

  const isGhost = figure.here > 1.5;

  crowd.blob(
    [actor.x, actor.y, actor.z],
    [0.6 * size, 0.52 * size],
    (isGhost ? 0.25 : 0.62) * actor.here
  );
  crowd.person(figure, { app, character, host });
};

/** Where to point at somebody, and how high its name stands. */
export const bodyOf = (actor: Actor) => {
  const size = sizeOf(actor);
  const isUp = actor.act === "act" && actor.folk.status === "blocked";
  const top = isUp ? 2.62 : 1.42;

  return {
    middle: (isUp ? 1.1 : 0.6) * size,
    radius: (isUp ? 0.8 : 0.52) * size,
    top: (actor.carry === null ? top : 1.95) * size,
  } satisfies Body;
};
