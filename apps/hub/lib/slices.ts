const SLICE_MS = 10;

/**
 * Runs `work` to its end and gives what it made to `onMade`. Where the browser can put a task
 * after what a person does, the work leaves room for that every few milliseconds, and `isAtOnce`
 * says whether it was done before the first time. The function that comes back stops the work.
 */
export const inSlices = <Made>(
  work: Generator<unknown, Made>,
  onMade: (made: Made, isAtOnce: boolean) => void
) => {
  let isStopped = false;

  const run = (isAtOnce: boolean) => {
    const until =
      globalThis.scheduler === undefined
        ? Infinity
        : performance.now() + SLICE_MS;

    if (isStopped) {
      return;
    }

    let step = work.next();

    while (step.done !== true && performance.now() < until) {
      step = work.next();
    }

    if (step.done === true) {
      onMade(step.value, isAtOnce);
    } else {
      void globalThis.scheduler.postTask(() => {
        run(false);
      });
    }
  };

  run(true);

  return () => {
    isStopped = true;
  };
};
