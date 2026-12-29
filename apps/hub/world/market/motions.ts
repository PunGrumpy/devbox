import type { Motion } from "@/world/town/kit";

const GONE = 1e-4;

/** The blades of a fan that looks to `turn`. */
export const spins = (turn: number) =>
  (({ idle }) => ({ turn: [0, turn, idle * 17] })) satisfies Motion;

/** Somebody asleep, whose side goes up and down. */
export const breathes = (turn: number) =>
  (({ idle }) => ({
    size: [1, 1 + Math.sin(idle * 1.8) * 0.035, 1],
    turn: [0, turn, 0],
  })) satisfies Motion;

/** What is there by day alone. */
export const isByDay: Motion = ({ night }) => {
  const by = Math.max(GONE, 1 - night);

  return { size: [by, by, by], turn: [0, 0, 0] };
};

/** What turns round and round to keep the flies away. */
export const chases: Motion = ({ idle }) => ({ turn: [0, idle * 5.2, 0] });

/** The needle of the scale. */
export const weighs: Motion = ({ kick }) => ({ turn: [0, 0, -kick] });

/** The tail of a cat that sleeps with one eye open. */
export const wags = (turn: number) =>
  (({ idle }) => {
    const calm = Math.sin(idle * 0.37) > 0 ? 1 : 0.25;
    const by = Math.sin(idle * 1.1) * 0.35 * calm;

    return { turn: [0, turn + Math.PI * 0.78 + by, 0] };
  }) satisfies Motion;

/** The head of a hen that looks up, and now and then pecks. */
export const pecks = (turn: number) =>
  (({ idle }) => {
    const part = idle % 5.2;
    const down = part < 1.5 ? Math.max(0, Math.sin(part * 12.6)) : 0;

    return { turn: [0, turn + Math.sin(idle * 0.6) * 0.3, -down * 1.1] };
  }) satisfies Motion;
