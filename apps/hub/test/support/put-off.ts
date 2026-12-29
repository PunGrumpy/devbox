/**
 * Lets the page put a task off, as a browser does and the window of a test does not. `once` runs
 * the tasks that wait, and `finish` runs them until none is left.
 */
export const puttingOff = () => {
  let waiting: (() => void)[] = [];

  Object.defineProperty(globalThis, "scheduler", {
    configurable: true,
    value: {
      postTask: async (task: () => void) => {
        waiting.push(task);
        await Promise.resolve();
      },
    },
  });

  const once = () => {
    const tasks = waiting;

    waiting = [];

    for (const task of tasks) {
      task();
    }
  };

  return {
    once,
    finish: () => {
      while (waiting.length > 0) {
        once();
      }
    },
    left: () => waiting.length,
    stop: () => {
      Reflect.deleteProperty(globalThis, "scheduler");
    },
  };
};
