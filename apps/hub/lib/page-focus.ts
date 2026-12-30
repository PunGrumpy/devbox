/**
 * Gives focus to the page itself, where what had it is gone and nothing better can take it, or to
 * the dialog that is open over it, since nothing under that can have focus.
 */
export const focusPage = () => {
  const over = [...document.querySelectorAll<HTMLElement>("dialog[open]")].at(
    -1
  );

  const place = over ?? document.querySelector<HTMLElement>("#content");

  place?.focus({ preventScroll: true });
};

/**
 * Whether the browser dropped focus to nothing, as it does when what has it goes or is disabled. It
 * says so a moment late for what is in a dialog that has just closed.
 */
export const isFocusLost = () =>
  document.activeElement === null ||
  document.activeElement === document.body ||
  document.activeElement.matches(":disabled") ||
  document.activeElement.closest("dialog:not([open])") !== null;

/**
 * Whether an answer may move focus: it is on nothing, or on the page or a list, which hold it only
 * until there is something better.
 */
export const isFocusFree = () =>
  isFocusLost() || document.activeElement?.matches("main, section") === true;

/**
 * Gives focus to `element` when an answer comes, where it is free. Nobody is moved off a field they
 * type in.
 */
export const catchFocus = (element: HTMLElement | null) => {
  if (isFocusFree()) {
    element?.focus({ preventScroll: true });
  }
};

let left: string | null = null;

/** Notes the machine whose page a person is on, for the list they may go back to. */
export const noteMachine = (name: string | null) => {
  left = name;
};

/** The machine whose page a person has just left, or null when they came from elsewhere. */
export const leftMachine = () => left;

const SETTLED_MS = 100;

const DRAWN_MS = 1000;

const isGone = (element: Element) =>
  !element.isConnected || element.closest("[hidden]") !== null;

const isOff = (element: Element) =>
  isGone(element) || element.matches(":disabled, [inert] *");

let watched: Document | null = null;
let held: Element | null = null;

const onFocus = ({ target }: FocusEvent) => {
  held = target instanceof Element ? target : null;
};

const onLeave = ({ target }: FocusEvent) => {
  queueMicrotask(() => {
    if (held === target && isFocusLost() && held !== null && !isOff(held)) {
      held = null;
    }
  });
};

/** Follows where the person has focus from now on, once for each document. */
export const followFocus = () => {
  if (watched === document) {
    return;
  }

  watched = document;
  held = isFocusLost() ? null : document.activeElement;
  document.addEventListener("focusin", onFocus);
  document.addEventListener("focusout", onLeave);
};

/**
 * Gives focus back to what the browser took it from, as it does when it disables a button, or to
 * `next` when that is gone. The page takes it when that is still disabled. Does nothing when the
 * person never had focus on anything, has it elsewhere, or let go of it with a click beside it.
 */
export const giveFocusBack = (next: HTMLElement | null) => {
  if (!isFocusLost() || held === null) {
    return;
  }

  const back = isGone(held) ? next : held;

  if (back instanceof HTMLElement) {
    back.focus({ preventScroll: true });

    if (isFocusLost()) {
      focusPage();
    }
  }
};

/** What had focus until it left the page, for whoever knows a better place than the page, or null. */
export const goneFocus = () =>
  held !== null && isFocusLost() && isGone(held) ? held : null;

/**
 * Gives focus to the page when what had it leaves, as a row does with its machine, or is hidden, as
 * a tab's panel is. It waits a moment, so whoever knows a better place puts focus there first.
 * Returns how to stop.
 */
export const keepFocus = () => {
  let seen: Element | null = null;
  let soon: ReturnType<typeof setTimeout> | undefined;

  followFocus();

  const watch = new MutationObserver(() => {
    if (held === null || held === seen || !isGone(held)) {
      return;
    }

    seen = held;
    clearTimeout(soon);
    soon = setTimeout(() => {
      seen = null;

      if (isFocusLost()) {
        focusPage();
      }
    }, SETTLED_MS);
  });

  watch.observe(document.body, {
    attributeFilter: ["hidden"],
    childList: true,
    subtree: true,
  });

  return () => {
    clearTimeout(soon);
    watch.disconnect();
  };
};

const linkTo = (href: string) =>
  document.querySelector<HTMLElement>(`#content a[href="${CSS.escape(href)}"]`);

/**
 * Gives focus to the page, and to its link to `href` as soon as that is there: a long list draws the
 * rows below the first screen a moment late. Nobody who has gone on meanwhile is moved. Returns how
 * to stop.
 */
export const focusLinkTo = (href: string) => {
  const found = linkTo(href);

  if (found !== null) {
    found.focus();

    return () => null;
  }

  focusPage();

  const watch = new MutationObserver(() => {
    const link = linkTo(href);

    if (link === null && isFocusFree()) {
      return;
    }

    watch.disconnect();

    if (isFocusFree()) {
      link?.focus();
    }
  });

  const late = setTimeout(() => {
    watch.disconnect();
  }, DRAWN_MS);

  watch.observe(document.body, { childList: true, subtree: true });

  return () => {
    clearTimeout(late);
    watch.disconnect();
  };
};
