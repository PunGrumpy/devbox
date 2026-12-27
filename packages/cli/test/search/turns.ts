/** Lets everything that waits on nothing but its turn go on. */
export const turn = async () => {
  const { promise, resolve } = Promise.withResolvers<null>();
  setImmediate(resolve, null);

  return await promise;
};

/** Waits until `is` holds, and says whether it did before `giveUpAt` on the steady clock. */
export const until: (
  is: () => boolean,
  giveUpAt: number
) => Promise<boolean> = async (is, giveUpAt) => {
  if (is()) {
    return true;
  }

  if (performance.now() > giveUpAt) {
    return false;
  }

  await turn();

  return await until(is, giveUpAt);
};
