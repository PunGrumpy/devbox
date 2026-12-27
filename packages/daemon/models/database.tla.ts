import {
  askedAgain,
  found,
  givenUp,
  settled,
  stepOf,
} from "../src/databases/steps.ts";
import type { Standing } from "../src/databases/steps.ts";

type Image = "a" | "b";

type Volume = "none" | "making" | "broken" | "whole";

interface Decided {
  do: string;
  image: string | null;
  wipes: boolean;
}

const MOST_STEPS = 20;

let live: string | null = null;
let next: string | null = null;
let asked = true;
let fresh = true;
let filled = false;

let here: string[] = [];
let running: string | null = null;
let volume: Volume = "none";

let passed: string | null = null;
let restored: string | null = null;
let decided: Decided | null = null;

let newest: Image = "a";
let troubles = 3;
let asks = 2;
let quiet = 0;

let everWorked = false;
let startedOver = false;
let wipedWork = false;
let stoppedEarly = false;
let trustedBroken = false;
let holdsDump = false;
let settledEmpty = false;
let restoredOver = false;

const without = (images: string[], image: string) =>
  images.filter((each) => each !== image);

const withOne = (images: string[], image: string) =>
  [...without(images, image), image].toSorted();

const remember = (standing: Standing) => {
  ({ asked, filled, fresh, live, next } = standing);
};

const goesWrong = () => {
  troubles -= 1;
  quiet = 0;
};

/**
 * Someone asks for the newest image, which is also how a first start that failed is tried again.
 *
 * This file is every order in which one database's start, its updates, failures and daemon crashes
 * can fall, over the real `src/databases/steps.ts`. `bun run verify` checks it. Looking at the
 * machine and acting on what was seen are two steps, since a crash, an exit or a new request can
 * fall between them. At most three things go wrong, and an update is asked for twice. Left out:
 * removing it, and a volume that a removed database of the same name left.
 */
export const ask = () => {
  const again =
    asks === 0 ? null : askedAgain({ asked, filled, fresh, live, next });

  if (again === null) {
    return;
  }

  asks -= 1;
  quiet = 0;
  remember(again);
};

/** The database was asked for with a dump to begin from. */
export const beginsFromDump = () => {
  const isUntouched = decided === null && here.length === 0 && running === null;

  if (isUntouched && asked && asks === 2 && troubles === 3) {
    filled = true;
  }
};

/** The registry gets a newer image of the same version. */
export const publishes = () => {
  if (newest === "a") {
    newest = "b";
  }
};

/** devboxd looks at the machine and decides one step. */
export const look = () => {
  if (decided !== null) {
    return;
  }

  const step = stepOf(
    { asked, filled, fresh, live, next },
    { here, running, passed, restored }
  );

  if (step === null) {
    return;
  }

  stoppedEarly ||= step.do === "stop" && next !== null && !here.includes(next);
  decided = {
    do: step.do,
    image: "image" in step ? step.image : null,
    wipes: "wipes" in step && step.wipes,
  };
  quiet += 1;
};

const start = (image: string, wipes: boolean) => {
  startedOver ||= running !== null;
  wipedWork ||= wipes && everWorked;

  holdsDump &&= !wipes;

  if (wipes || volume === "none") {
    volume = "making";
  } else if (volume !== "whole") {
    volume = "broken";
  }

  running = image;
};

const readsIn = () => {
  restoredOver ||= everWorked;
  holdsDump = false;
};

const change = ({ do: step, image, wipes }: Decided) => {
  if (image === null) {
    here = withOne(here, newest);
    remember(found({ asked, filled, fresh, live, next }, newest));
  } else if (step === "pull") {
    here = withOne(here, image);
  } else if (step === "start") {
    start(image, wipes);
  } else if (step === "check") {
    passed = image;
    volume = volume === "making" ? "whole" : volume;
  } else if (step === "restore") {
    readsIn();
    restored = image;
    holdsDump = true;
  } else if (step === "settle") {
    settledEmpty ||= filled && !holdsDump;
    trustedBroken ||= volume !== "whole";
    everWorked = true;
    remember(settled({ asked, filled, fresh, live, next }));
  } else {
    running = null;
    passed = null;
    restored = null;
  }
};

const isPossible = ({ do: step, image }: Decided) => {
  if (image === null) {
    return true;
  }

  if (step === "start") {
    return here.includes(image);
  }

  return !["check", "restore"].includes(step) || running === image;
};

/** devboxd does what it decided, and it works. */
export const actWell = () => {
  if (decided === null || !isPossible(decided)) {
    return;
  }

  const step = decided;
  decided = null;
  quiet += 1;
  change(step);
};

/**
 * What devboxd decided fails, whatever the reason, and changes nothing but a dump it read in halfway. An ask on its way is then
 * given up, and anything else is tried again. A check of a container that has exited always fails, as
 * does reading a dump into it, or a start of an image that is gone, and the exit or the loss was what
 * went wrong.
 */
export const actBadly = () => {
  if (decided === null) {
    return;
  }

  const isOwed = !isPossible(decided);

  if (!isOwed && troubles === 0) {
    return;
  }

  if (decided.do === "restore" && !isOwed) {
    readsIn();
  }

  if (asked) {
    remember(givenUp({ asked, filled, fresh, live, next }));
  }

  decided = null;
  quiet = isOwed ? quiet + 1 : 0;
  troubles -= isOwed ? 0 : 1;
};

/**
 * The daemon stops and starts again: it forgets what only its memory held. Where it was reading a dump
 * in, some of it is there.
 */
export const crash = () => {
  if (troubles === 0) {
    return;
  }

  if (decided?.do === "restore" && isPossible(decided)) {
    readsIn();
  }

  passed = null;
  restored = null;
  decided = null;
  goesWrong();
};

/** The container exits on its own, or the machine stops, whatever the database was doing. */
export const exits = () => {
  if (troubles === 0 || running === null) {
    return;
  }

  running = null;
  passed = null;
  restored = null;
  goesWrong();
};

/** Someone clears the images no running container uses, as `docker image prune --all` does. */
export const losesImage = (image: Image) => {
  if (troubles === 0 || !here.includes(image) || running === image) {
    return;
  }

  here = without(here, image);
  goesWrong();
};

/** devboxd never starts a second server on a volume one runs on. */
export const neverTwoServers = () => !startedOver;

/** Once a database worked, and so could be used, its volume is never wiped. */
export const neverWipesWork = () => !wipedWork;

/** A database whose first files were only half made is never called one that works. */
export const neverTrustsHalfMade = () => !trustedBroken;

/** A database that was to begin from a dump is never called one that works without all of it. */
export const neverSettlesEmpty = () => !settledEmpty;

/** Once a database worked, no dump is read into it. */
export const neverRestoresOver = () => !restoredOver;

/** The server that runs is not stopped for an image that is not on the machine yet. */
export const neverStopsEarly = () => !stoppedEarly;

/** Once things stop going wrong, devboxd has nothing left to do within `MOST_STEPS` looks and acts. */
export const comesToRest = () => quiet <= MOST_STEPS;

/** With nothing left to do, the live image runs, and nothing runs where there is none. */
export const restsAsRecorded = () => {
  const isBusy =
    decided !== null ||
    stepOf(
      { asked, filled, fresh, live, next },
      { here, running, passed, restored }
    ) !== null;

  return isBusy || (!asked && next === null && running === live);
};
