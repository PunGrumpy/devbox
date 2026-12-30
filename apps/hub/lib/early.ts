interface Early {
  readonly answers: Map<string, Promise<Response | null>>;
  readonly at: number;
}

declare global {
  interface Window {
    devboxEarly?: Early;
  }
}

const PLACE = "devboxEarly" satisfies keyof Window;
const FRESH_MS = 10_000;
const PATHS = ["/api/machines", "/api/projects", "/api/login"];

/**
 * Asks the hub for what every page starts with before the page's own code is here, so the answer is on
 * its way while that code comes. The blocks of the page go first, since they are what a person sees
 * meanwhile. {@link takeEarly} hands each answer out.
 */
export const ASK_EARLY = `window.${PLACE}={at:Date.now(),answers:new Map(${JSON.stringify(PATHS)}.map(to=>[to,fetch(to,{cache:"no-store",priority:"low",signal:AbortSignal.timeout(${FRESH_MS})}).catch(()=>null)]))}`;

/** Forgets the answers nobody took, since a change makes them old. */
export const forgetEarly = () => {
  if ("window" in globalThis) {
    delete window.devboxEarly;
  }
};

const untilAborted = async (signal: AbortSignal) => {
  const { promise, reject } = Promise.withResolvers<null>();

  signal.addEventListener("abort", () => {
    reject(signal.reason);
  });

  return await promise;
};

/**
 * The answer the page asked for early at `path`, once and to the first who asks, or null without one.
 * It is given out in the page's first ten seconds alone, and waited for no longer than `signal` says.
 */
export const takeEarly = async (path: string, signal?: AbortSignal | null) => {
  const early = "window" in globalThis ? window.devboxEarly : undefined;
  const answer = early?.answers.get(path);

  if (early === undefined || answer === undefined) {
    return null;
  }

  early.answers.delete(path);

  if (Date.now() - early.at > FRESH_MS) {
    return null;
  }

  return await (signal ? Promise.race([answer, untilAborted(signal)]) : answer);
};
