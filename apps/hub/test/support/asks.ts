/** A hub that answers all it is asked with `answer`, and what it was `asked`. */
export const hub = (answer: Response) => {
  const asked: unknown[] = [];

  return {
    asked,
    request: async (url: string, init?: RequestInit) => {
      const { body: sent = null, method = "GET" } = init ?? {};

      asked.push([method, url, sent]);
      await Promise.resolve();

      return answer.clone();
    },
  };
};

/** A hub that does not answer in time. */
export const late = async () => {
  await Promise.resolve();
  throw new DOMException("late", "TimeoutError");
};
