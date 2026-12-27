import { setImmediate as settled } from "node:timers/promises";

import { act } from "react";

/** Runs `run` and waits for React to show what it changed. */
export const step = async (run: () => void) => {
  await act(async () => {
    run();
    await Promise.resolve();
  });
};

/** A `step` that also waits for what the answers to its requests change. */
export const settledStep = async (run?: () => void) => {
  await act(async () => {
    run?.();
    await settled();
  });
};
