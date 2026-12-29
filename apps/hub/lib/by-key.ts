let byKey = false;

const onKey = () => {
  byKey = true;
};

const onPointer = () => {
  byKey = false;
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
