const reportTo = (value: typeof reportError) => {
  Object.defineProperty(globalThis, "reportError", {
    value,
    configurable: true,
    writable: true,
  });
};

/** What a page tells the browser went wrong while `run` runs. At any other time that fails a test. */
export const errorsIn = async (run: () => Promise<void>) => {
  const { reportError: own } = globalThis;
  const errors: unknown[] = [];

  reportTo((...told) => {
    errors.push(...told);
  });

  try {
    await run();
  } finally {
    reportTo(own);
  }

  return errors;
};
