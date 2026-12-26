/** How long the release that is live rests on screen before the next one starts. */
export const REST_MS = 3600;

const STEP_ENDS_MS = [5400, 6400, 8600, 9400, 10_400] as const;

const SWITCH_STEP = 3;

const LOOP_MS = 10_400;

const FIRST_RELEASE = 14;

/** One moment of the story. */
export interface Deploy {
  /** How many steps of the deploy are done, all of them while it rests. */
  readonly done: number;
  /** The newest release: live while it rests, and on its way before that. */
  readonly release: number;
  /** The release visitors get. */
  readonly visitors: number;
}

/**
 * The deploy at a time into the story. One release goes live, rests, and the next push starts the
 * next one, so the numbers only ever go up and nothing on screen is taken back.
 */
export const deployAt = (elapsed: number) => {
  const passed = Math.floor(elapsed / LOOP_MS);
  const into = elapsed - passed * LOOP_MS;
  const live = FIRST_RELEASE + passed;

  if (into < REST_MS) {
    return {
      done: STEP_ENDS_MS.length,
      release: live,
      visitors: live,
    } satisfies Deploy;
  }

  const done = STEP_ENDS_MS.filter((end) => end <= into).length;

  return {
    done,
    release: live + 1,
    visitors: done > SWITCH_STEP ? live + 1 : live,
  } satisfies Deploy;
};

/** The moment the page's HTML shows, and the one a person who asks for less motion keeps. */
export const RESTING = deployAt(0);
