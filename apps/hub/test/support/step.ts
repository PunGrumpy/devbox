import {
  setTimeout as passed,
  setImmediate as settled,
} from "node:timers/promises";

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

const sealing = new Set<unknown>();

const watched =
  <Args extends readonly unknown[], Made>(
    make: (...args: Args) => Promise<Made>
  ) =>
  async (...args: Args) => {
    const work = make(...args);

    sealing.add(work);

    try {
      return await work;
    } finally {
      sealing.delete(work);
    }
  };

const { subtle } = crypto;

Object.defineProperties(subtle, {
  deriveBits: { value: watched(subtle.deriveBits.bind(subtle)) },
  deriveKey: { value: watched(subtle.deriveKey.bind(subtle)) },
  digest: { value: watched(subtle.digest.bind(subtle)) },
  encrypt: { value: watched(subtle.encrypt.bind(subtle)) },
  exportKey: { value: watched(subtle.exportKey.bind(subtle)) },
  generateKey: { value: watched(subtle.generateKey.bind(subtle)) },
  importKey: { value: watched(subtle.importKey.bind(subtle)) },
});

const TURNS = 6;

/**
 * Waits until the page has shown what an address, an answer or a seal changes, however slow the
 * machine is. It counts turns of the event loop, in which every timer of no length and every answer
 * of a test comes, and starts to count again after a seal, which another thread makes.
 */
export const settle: (turns?: number) => Promise<void> = async (
  turns = TURNS
) => {
  const isSealing = sealing.size > 0;

  await act(async () => {
    await Promise.allSettled(sealing);
    await passed(1);
    await settled();
  });

  if (isSealing || turns > 1) {
    await settle(isSealing ? TURNS : turns - 1);
  }
};
