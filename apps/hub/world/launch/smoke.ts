import type { Vec3 } from "@/world/engine/types";
import { AT, flownAt } from "@/world/launch/rocket";
import { SEA } from "@/world/launch/yard";
import { chance } from "@/world/town/kit";
import { LENS } from "@/world/town/lens";

/** One ball of smoke, by its middle, how large it is, and how much of the fire is on it, from 0 to 1. */
export interface Puff {
  readonly at: Vec3;
  readonly heat: number;
  readonly size: number;
}

const CLOUD = { count: 34, lasts: 2.4, lives: 3.2 } as const;
const COLUMN = { count: 32, lives: 3.6, step: 0.54 } as const;
const LANDING = { count: 16, lasts: 1.1, lives: 2 } as const;
const COOLS = 0.75;
const START = 0.5;
const EDGE = 2.4;

/** How many balls of smoke there are at the most. */
export const PUFFS = CLOUD.count + COLUMN.count + LANDING.count;

const grownAt = (part: number) =>
  part <= 0 || part >= 1 ? 0 : Math.min(1, part * 5) * (1 - part ** 3);

const heatAt = (age: number) => Math.max(0, 1 - age / COOLS);

const rolls = (
  [x, , z]: Vec3,
  index: number,
  age: number,
  { lives, reach }: { readonly lives: number; readonly reach: number }
) => {
  const turn = -0.35 + chance(index) * 2.15;
  const large = 0.45 + chance(index + 90) * 0.55;
  const across = Math.max(0.1, Math.cos(turn - LENS.yaw));
  const most = Math.min(reach, (EDGE - large) / across - START);
  const out = START + most * chance(index + 50) * (1 - Math.exp(-age * 1.3));
  const size = large * grownAt(age / lives);

  return {
    size,
    heat: heatAt(age),
    at: [
      x + Math.cos(turn) * out,
      SEA + 0.35 + size * 0.7 + age * 0.22,
      z + Math.sin(turn) * out,
    ],
  } satisfies Puff;
};

const timeAt = (y: number, high: number) => {
  let from: number = AT.lifts;
  let to: number = AT.gone;

  for (let step = 0; step < 12; step += 1) {
    const middle = (from + to) / 2;

    if (flownAt(middle, high).y < y) {
      from = middle;
    } else {
      to = middle;
    }
  }

  return to;
};

/**
 * The smoke `gone` seconds after the lift went up, for a rocket at `foot` that goes `high`. It rolls out over the
 * sea, to the front and as far to the right as the picture goes, where nobody stands, and none of it is left
 * once the rocket is back.
 */
export const smokeAt = (gone: number, foot: Vec3, high: number) => {
  const puffs: Puff[] = [];

  for (let index = 0; index < CLOUD.count; index += 1) {
    const age = gone - AT.lifts + 0.5 - (index / CLOUD.count) * CLOUD.lasts;

    if (age > 0 && age < CLOUD.lives) {
      puffs.push(rolls(foot, index, age, { lives: CLOUD.lives, reach: 3.7 }));
    }
  }

  for (let index = 0; index < COLUMN.count; index += 1) {
    const y = 0.4 + index * COLUMN.step;
    const age = gone - timeAt(y + 0.8, high);

    if (age > 0 && age < COLUMN.lives) {
      const turn = chance(index + 130) * Math.PI * 2;

      puffs.push({
        at: [
          foot[0] + Math.cos(turn) * 0.22 + age * 0.2,
          foot[1] + y - age * 0.1,
          foot[2] + Math.sin(turn) * 0.22,
        ],
        heat: heatAt(age),
        size:
          (0.58 + chance(index + 170) * 0.4) *
          grownAt(age / COLUMN.lives) *
          (1 + age * 0.2),
      });
    }
  }

  for (let index = 0; index < LANDING.count; index += 1) {
    const age = gone - AT.down + 0.8 - (index / LANDING.count) * LANDING.lasts;

    if (age > 0 && age < LANDING.lives) {
      puffs.push(
        rolls(foot, index + 7, age, { lives: LANDING.lives, reach: 2.6 })
      );
    }
  }

  return puffs;
};
