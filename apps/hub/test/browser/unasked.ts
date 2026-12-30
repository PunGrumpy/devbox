const ANSWERED_MS = 1000;

const DEEDS = [
  "click",
  "hashchange",
  "keydown",
  "keyup",
  "paste",
  "pointerdown",
  "pointermove",
  "popstate",
] as const;

const arrivals: string[] = [];
let held: Element | null = null;
let deedAt: number | null = null;

const canHold = (element: Element) =>
  element.isConnected &&
  element.checkVisibility({ visibilityProperty: true }) &&
  !element.matches(":disabled, [inert] *");

const isNothing = () =>
  document.activeElement === null || document.activeElement === document.body;

const wasAsked = () =>
  deedAt === null || performance.now() - deedAt < ANSWERED_MS;

/** From now on the page is open, and focus may only follow what a person does. */
export const endOpening = () => {
  deedAt ??= performance.now();
};

/** Notes what a person did that the page itself hears nothing of, as going to another tab. */
export const onDeed = () => {
  if (deedAt !== null) {
    deedAt = performance.now();
  }
};

/** Each time focus came to something since the page opened that nobody sent it to. */
export const unasked = () => arrivals;

/**
 * Follows focus for as long as the page is open. It may move soon after a person does something,
 * go back to what had it, or go on from what can hold it no longer. `aboutOf` names what took it
 * otherwise.
 */
export const followFocus = (aboutOf: (element: Element) => string) => {
  for (const deed of DEEDS) {
    window.addEventListener(deed, onDeed, true);
  }

  document.addEventListener("focusout", ({ target }) => {
    queueMicrotask(() => {
      if (held === target && isNothing() && held !== null && canHold(held)) {
        held = null;
      }
    });
  });

  document.addEventListener("focusin", ({ target }) => {
    if (!(target instanceof Element)) {
      return;
    }

    const isFollowing =
      held === target || (held !== null && !canHold(held)) || wasAsked();

    if (!isFollowing) {
      arrivals.push(
        `focus came unasked to ${aboutOf(target)} from ${held === null ? "nothing" : aboutOf(held)}`
      );
    }

    held = target;
  });
};
