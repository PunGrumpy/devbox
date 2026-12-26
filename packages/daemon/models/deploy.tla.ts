import { askedFor, givenUp, settled, stepOf } from "../src/deploy/steps.ts";
import type { Deployment } from "../src/deploy/steps.ts";

type Release = "a" | "b" | "c";

interface Decided {
  do: string;
  release: string | null;
}

const MOST_STEPS = 16;

let live: string | null = null;
let kept: string | null = null;
let next: string | null = null;

let built: string[] = [];
let running: string[] = [];
let proxied: string | null = null;

let passed: string | null = null;
let decided: Decided | null = null;

let troubles = 2;
let asks = 3;
let quiet = 0;

let everPassed: string[] = [];
let stoppedServing = false;
let keptWaiting = false;

const without = (releases: string[], release: string) =>
  releases.filter((each) => each !== release);

const withOne = (releases: string[], release: string) =>
  [...without(releases, release), release].toSorted();

const remember = (deployment: Deployment) => {
  ({ kept, live, next } = deployment);
};

const goesWrong = () => {
  troubles -= 1;
  quiet = 0;
};

/**
 * Someone asks for a deploy, or for a rollback to a release that was live before.
 *
 * This file is every order in which one project's deploys, failures and daemon crashes can fall,
 * over the real `src/deploy/steps.ts`. `bun run verify` checks it. Looking at the machine and acting
 * on what was seen are two steps, since a crash, an exit or a new request can fall between them. At
 * most two things go wrong, and three deploys are asked for. Left out: a build's own steps, and two
 * projects on one machine.
 */
export const ask = (release: Release) => {
  const asked = asks === 0 ? null : askedFor({ live, kept, next }, release);

  if (asked === null) {
    return;
  }

  asks -= 1;
  quiet = 0;
  remember(asked);
};

const isLost = () => {
  if (proxied === null || proxied === live) {
    return false;
  }

  return proxied !== next || !running.includes(proxied);
};

/** devboxd looks at the machine and decides one step. */
export const look = () => {
  if (decided !== null) {
    return;
  }

  const step = stepOf(
    { live, kept, next },
    { built, running, proxied, passed }
  );

  if (step === null) {
    return;
  }

  keptWaiting ||= isLost() && step.do !== "switch";
  decided = step;
  quiet += 1;
};

const change = (step: string, release: string, isHealthy: boolean) => {
  if (step === "build") {
    built = withOne(built, release);
  } else if (step === "start") {
    running = withOne(running, release);
  } else if (step === "check") {
    if (isHealthy && running.includes(release)) {
      passed = release;
      everPassed = withOne(everPassed, release);
    } else {
      remember(givenUp({ live, kept, next }));
    }
  } else if (step === "settle") {
    remember(settled({ live, kept, next }));
  } else {
    stoppedServing ||= proxied === release || live === release;
    running = without(running, release);
    passed = passed === release ? null : passed;
  }
};

const act = (isHealthy: boolean) => {
  if (decided === null) {
    return;
  }

  const { do: step, release } = decided;
  decided = null;

  if (step === "switch") {
    proxied = release;
  } else if (release !== null) {
    change(step, release, isHealthy);
  }
};

/** devboxd does what it decided, and it works. */
export const actWell = () => {
  if (decided === null) {
    return;
  }

  act(true);
  quiet += 1;
};

/** A check fails, whatever the reason. */
export const actBadly = () => {
  if (troubles === 0 || decided?.do !== "check") {
    return;
  }

  act(false);
  goesWrong();
};

/** The daemon stops and starts again: it forgets what only its memory held. */
export const crash = () => {
  if (troubles === 0) {
    return;
  }

  passed = null;
  decided = null;
  goesWrong();
};

/** A release exits on its own, live or not. */
export const exits = (release: Release) => {
  if (troubles === 0 || !running.includes(release)) {
    return;
  }

  running = without(running, release);
  passed = passed === release ? null : passed;
  goesWrong();
};

/** devboxd never stops the live release, nor the one visitors are being sent to. */
export const neverStopsWhatServes = () => !stoppedServing;

/**
 * When the release visitors reach has exited or was given up, sending them elsewhere comes before
 * anything slower, such as a build.
 */
export const neverKeepsVisitorsWaiting = () => !keptWaiting;

/** Visitors are only ever sent to a release that passed its check, and only one becomes live. */
export const servesOnlyWhatPassed = () =>
  [proxied, live].every(
    (release) => release === null || everPassed.includes(release)
  );

/** Once things stop going wrong, devboxd has nothing left to do within `MOST_STEPS` looks and acts. */
export const comesToRest = () => quiet <= MOST_STEPS;

/** With nothing left to do, visitors reach the live release, and it alone runs. */
export const restsAsRecorded = () => {
  const seen = { built, running, proxied, passed };

  if (decided !== null || stepOf({ live, kept, next }, seen) !== null) {
    return true;
  }

  const alone = live === null ? [] : [live];

  return (
    next === null &&
    proxied === live &&
    running.length === alone.length &&
    alone.every((release) => running.includes(release))
  );
};
