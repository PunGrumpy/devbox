const SHORT_MS = 25_000;
const LONG_MS = 90_000;
const TUNNEL_MS = 10 * 60_000;

/**
 * How long the page waits for each answer. The hub gives up on a machine or on Cloudflare by itself
 * and says which, so each wait is longer than the hub can take. The CLI's test page-waits.test.ts
 * holds them to that.
 */
export const WAIT_MS = {
  "account-sign-in": SHORT_MS,
  "agent-tokens": SHORT_MS,
  apply: SHORT_MS,
  aside: SHORT_MS,
  "backup-database": LONG_MS,
  "backup-memory": SHORT_MS,
  "backup-project": LONG_MS,
  board: SHORT_MS,
  clean: SHORT_MS,
  connect: LONG_MS,
  connections: LONG_MS,
  copy: SHORT_MS,
  database: LONG_MS,
  deploy: LONG_MS,
  disconnect: SHORT_MS,
  dotfiles: SHORT_MS,
  enroll: SHORT_MS,
  forget: SHORT_MS,
  install: SHORT_MS,
  journal: LONG_MS,
  link: SHORT_MS,
  log: SHORT_MS,
  "notice-places": SHORT_MS,
  pair: LONG_MS,
  people: SHORT_MS,
  project: LONG_MS,
  "project-log": LONG_MS,
  "project-secret": LONG_MS,
  publish: TUNNEL_MS,
  reboot: SHORT_MS,
  remove: SHORT_MS,
  "remove-database": LONG_MS,
  "remove-project": LONG_MS,
  "restart-unit": LONG_MS,
  "save-dotfiles": LONG_MS,
  setups: SHORT_MS,
  "sign-in": SHORT_MS,
  skills: SHORT_MS,
  "take-down": TUNNEL_MS,
  unpublish: TUNNEL_MS,
  update: SHORT_MS,
  updates: LONG_MS,
} as const;

// WARNING: a browser may name a timeout an AbortError, and nothing else here aborts a request.
const GAVE_UP: ReadonlySet<string> = new Set(["AbortError", "TimeoutError"]);

/** Whether a request ended because the page gave up on it. */
export const gaveUp = (cause: unknown): cause is Error =>
  cause instanceof Error && GAVE_UP.has(cause.name);

/**
 * Nothing, for the body of an answer that cannot be read. One the page gave up on half way throws
 * again, so that it counts as no answer in time.
 */
export const unreadable = (cause: unknown) => {
  if (gaveUp(cause)) {
    throw cause;
  }

  return null;
};

/**
 * What the page says once it gave up. The hub may have done what was asked all the same, which
 * `mayHave` says in the hub's own words for a machine that never answered it.
 */
export const late = (mayHave?: string) =>
  mayHave === undefined
    ? "The hub did not answer in time. Try again."
    : `The hub did not answer in time, and ${mayHave}`;

/**
 * What the page says of an answer it cannot read, as one from a proxy before the hub is. `mayHave`
 * says what may have been done all the same, as for {@link late}.
 */
export const garbled = (mayHave?: string) =>
  mayHave === undefined
    ? "The hub did not give an answer this page can read. Try again."
    : `The hub did not give an answer this page can read, and ${mayHave}`;

/** What a machine asked to start a run may have done when no answer came. */
export const mayHaveRun = (name: string) =>
  `${name} may have acted on the request. Activity on its page shows whether a run started.`;

/** What the page says when nothing answered a request, as while the hub restarts. */
export const NOT_ANSWERING =
  "The hub is not answering. What runs on your machines goes on without it. Try again.";

/** What the page says of a machine the hub answers it does not know. */
export const notListed = (name: string) =>
  `The hub no longer lists ${name}. It was removed, or has not reported since the hub started.`;

/** Why a request ended with no answer, `said` when the page gave up on it. */
export const noAnswer = (cause: unknown, said = late()) =>
  gaveUp(cause) ? said : NOT_ANSWERING;

/** What a read that the page repeats by itself says once the page gave up on it. */
export const LATE_READ = "The hub did not answer in time.";

/** What a read that the page repeats by itself says of an answer it cannot read. */
export const GARBLED_READ =
  "The hub did not give an answer this page can read.";
