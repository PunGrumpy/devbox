import { BEATS, RESTING, covers } from "@/lib/story";

const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";
const COPIED_MS = 1600;
const SETTLED_MS = 280;
const PRESS_MS = 130;
const SEEN_SHARE = 0.2;
const COPIED = "Copied the install command";
const NOT_COPIED = "Could not copy. Select the command and copy it.";

const copyText = async (text: string) => {
  try {
    await navigator.clipboard.writeText(text);

    return true;
  } catch {
    return false;
  }
};

const copies = (box: HTMLElement) => {
  const said = box.querySelector("output");
  const command = box.querySelector("[data-command]")?.textContent ?? "";
  let timer = 0;

  const say = (state: "copied" | "failed" | "nothing", words: string) => {
    box.dataset.said = state;

    if (said !== null) {
      said.textContent = words;
    }
  };

  const copy = async () => {
    if (box.dataset.said === "failed") {
      say("nothing", "");
    }

    const done = await copyText(command);

    clearTimeout(timer);

    if (done) {
      say("copied", COPIED);
      timer = window.setTimeout(say, COPIED_MS, "nothing", "");
    } else {
      say("failed", NOT_COPIED);
    }
  };

  box.querySelector("button")?.addEventListener("click", () => {
    void copy();
  });
  box.dataset.ready = "";
};

const show = (stage: HTMLElement, beat: number) => {
  stage.dataset.beat = BEATS[beat]?.name;

  for (const part of stage.querySelectorAll<HTMLElement>("[data-beats]")) {
    const [from = 0, to = 0] = (part.dataset.beats ?? "")
      .split(" ")
      .map(Number);

    part.toggleAttribute("data-on", covers(from, to, beat));
  }
};

const pointAt = (stage: HTMLElement, name: string) => {
  const cursor = stage.querySelector<HTMLElement>("[data-cursor]");
  const target = stage.querySelector(`[data-target="${name}"]`);

  if (cursor === null || target === null) {
    return;
  }

  const from = stage.getBoundingClientRect();
  const { height, left, top, width } = target.getBoundingClientRect();
  const x = Math.round(left - from.left + width * 0.82);
  const y = Math.round(top - from.top + height * 0.66);

  cursor.style.translate = `${x}px ${y}px`;
  cursor.dataset.shown = "";
};

const press = (stage: HTMLElement, name: string | null) => {
  for (const part of stage.querySelectorAll<HTMLElement>("[data-pressed]")) {
    delete part.dataset.pressed;
  }

  if (name !== null) {
    for (const part of stage.querySelectorAll<HTMLElement>(
      `[data-target="${name}"], [data-cursor]`
    )) {
      part.dataset.pressed = "";
    }
  }
};

const hideCursor = (stage: HTMLElement) => {
  delete stage.querySelector<HTMLElement>("[data-cursor]")?.dataset.shown;
};

interface Watched {
  readonly lessMotion: boolean;
  readonly onScreen: boolean;
  readonly tabHidden: boolean;
}

/**
 * Plays the hero's story in `picture` while somebody can see it, has not paused it and has not asked
 * for less motion. Otherwise no timer runs at all. Call what it returns whenever one of those changes.
 */
export const playerOf = (picture: HTMLElement) => {
  const stage = picture.querySelector<HTMLElement>("[data-stage]");
  const toggle = picture.querySelector<HTMLButtonElement>("[data-play]");

  if (stage === null || toggle === null) {
    throw new Error("The picture has no stage or no button.");
  }

  let watched: Watched = {
    lessMotion: false,
    onScreen: false,
    tabHidden: false,
  };

  let beat: number = RESTING;
  let paused = false;
  let timers: number[] = [];

  const stop = () => {
    for (const timer of timers) {
      clearTimeout(timer);
    }

    timers = [];
  };

  const step = () => {
    const { cursor, ms } = BEATS[beat] ?? BEATS[RESTING];

    stop();
    press(stage, null);
    show(stage, beat);

    if (cursor === null) {
      hideCursor(stage);
    } else {
      timers.push(
        window.setTimeout(pointAt, SETTLED_MS, stage, cursor),
        window.setTimeout(press, ms - PRESS_MS, stage, cursor)
      );
    }

    timers.push(
      window.setTimeout(() => {
        beat = (beat + 1) % BEATS.length;
        step();
      }, ms)
    );
  };

  const settle = () => {
    const { lessMotion, onScreen, tabHidden } = watched;
    const runs = onScreen && !paused && !lessMotion && !tabHidden;

    toggle.hidden = lessMotion;
    stage.toggleAttribute("data-held", !runs);

    if (runs) {
      step();

      return;
    }

    stop();

    if (lessMotion) {
      beat = RESTING;
      press(stage, null);
      show(stage, beat);
      hideCursor(stage);
    }
  };

  toggle.addEventListener("click", () => {
    paused = !paused;
    toggle.setAttribute(
      "aria-label",
      paused ? "Play the picture" : "Pause the picture"
    );
    toggle.toggleAttribute("data-paused", paused);
    settle();
  });

  return (change: Partial<Watched>) => {
    watched = { ...watched, ...change };
    settle();
  };
};

/** Whether the picture is on screen now. A busy browser reports several changes at once, oldest first. */
export const isOnScreen = (
  entries: readonly Pick<IntersectionObserverEntry, "isIntersecting">[]
) => entries.at(-1)?.isIntersecting ?? false;

const plays = (picture: HTMLElement) => {
  const change = playerOf(picture);
  const motion = window.matchMedia(REDUCED_MOTION);

  change({ lessMotion: motion.matches, tabHidden: document.hidden });

  motion.addEventListener("change", ({ matches }) => {
    change({ lessMotion: matches });
  });
  document.addEventListener("visibilitychange", () => {
    change({ tabHidden: document.hidden });
  });

  new IntersectionObserver(
    (entries) => {
      change({ onScreen: isOnScreen(entries) });
    },
    { threshold: SEEN_SHARE }
  ).observe(picture);
};

/**
 * Everything on the page that needs script. A copy button says in a live region what the copy did, so
 * a screen reader hears it, and a failure stays until the next press.
 */
export const behave = () => {
  for (const box of document.querySelectorAll<HTMLElement>("[data-copy]")) {
    copies(box);
  }

  for (const picture of document.querySelectorAll<HTMLElement>(
    "[data-picture]"
  )) {
    plays(picture);
  }
};
