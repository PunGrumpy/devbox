/** What a page that is too slow goes without, one after the other. */
export const STEPS = ["whole", "no shadows", "half", "slow"] as const;

export type Step = (typeof STEPS)[number];

const SLOW_MS = 34;
const LOOKS_MS = 3000;
const LEAST_FRAMES = 6;

const SLEPT_MS = 1000;

/**
 * Watches how long the frames of a page take. When half of them are slow for three seconds the page
 * goes down a step, and never up again. A gap of a second is no slow frame but a tab that slept.
 */
export const createWatch = (onStep: (step: Step) => void) => {
  let all = 0;
  let at = 0;
  let slow = 0;
  let spent = 0;

  const forget = () => {
    all = 0;
    slow = 0;
    spent = 0;
  };

  return {
    forget,
    frame: (ms: number) => {
      if (ms > SLEPT_MS) {
        forget();

        return;
      }

      all += 1;
      slow += Number(ms > SLOW_MS);
      spent += ms;

      if (spent < LOOKS_MS) {
        return;
      }

      const step = STEPS[at + 1];

      if (step !== undefined && all >= LEAST_FRAMES && slow * 2 >= all) {
        at += 1;
        onStep(step);
      }

      forget();
    },
  };
};
