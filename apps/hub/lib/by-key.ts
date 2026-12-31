import { router } from "@/lib/route";

const HELD_KEYS: ReadonlySet<string> = new Set([
  "Alt",
  "AltGraph",
  "CapsLock",
  "Control",
  "Meta",
  "Shift",
]);

let byKey = false;
let isStillThere = () => false;

const onKey = ({ key, repeat }: KeyboardEvent) => {
  byKey = true;

  if (!repeat && !HELD_KEYS.has(key)) {
    isStillThere = router.stay();
  }
};

const onPointer = () => {
  byKey = false;
  isStillThere = router.stay();
};

/** Notes from now on whether a person last pressed a key or a pointer. Returns how to stop. */
export const followInput = () => {
  window.addEventListener("keydown", onKey, true);
  window.addEventListener("pointerdown", onPointer, true);

  return () => {
    window.removeEventListener("keydown", onKey, true);
    window.removeEventListener("pointerdown", onPointer, true);
  };
};

/**
 * Whether what the page does now follows a key, so that nothing may move for it. A new address comes
 * a moment after the press that asked for it, and does not say what kind of press it was.
 */
export const isByKey = () => byKey;

/**
 * Whether a person has pressed anything since the page came to its address. What the address opens
 * may come long after it, with an answer, and then takes the focus from whoever has gone on. The
 * press that led to the address does not count, since it came before.
 */
export const hasPressedHere = () => isStillThere();
