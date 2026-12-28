/**
 * What devboxd remembers of one project between steps. It writes this down before it acts on it, so
 * a daemon that stops anywhere reads it back and goes on.
 */
export interface Deployment {
  /** The release visitors get, or null before the first one is up. */
  readonly live: string | null;
  /** The release before `live`, kept stopped so a rollback does not build it again. */
  readonly kept: string | null;
  /** The release on its way to `live`, or null when nothing is being deployed. */
  readonly next: string | null;
}

/** What devboxd sees of one project on the machine, read again before every step. */
export interface Seen {
  /** The releases whose image is on the machine. */
  readonly built: readonly string[];
  /** The releases with a running container. */
  readonly running: readonly string[];
  /** The release the proxy sends visitors to, or null when it sends them to none. */
  readonly proxied: string | null;
  /**
   * Whether the project's site file names `proxied` too. A daemon that stopped before the proxy read
   * the file leaves them apart, and the next reload, for any project, would follow the file.
   */
  readonly isFiled: boolean;
  /**
   * The release whose container passed its health check and has not started again since. Only the
   * daemon's memory holds this, so a daemon that restarts checks again.
   */
  readonly passed: string | null;
}

/** One thing devboxd does to the machine. A switch to null sends visitors to nothing. */
export type Step =
  | { readonly do: "build"; readonly release: string }
  | { readonly do: "start"; readonly release: string }
  | { readonly do: "check"; readonly release: string }
  | { readonly do: "switch"; readonly release: string | null }
  | { readonly do: "settle"; readonly release: string }
  | { readonly do: "stop"; readonly release: string };

/** A step of a deploy, or one that puts the live release back. */
export type Deploying = Exclude<Step, { readonly do: "stop" }>;

const towards: (release: string, seen: Seen) => Step = (release, seen) => {
  if (!seen.built.includes(release)) {
    return { do: "build", release };
  }

  if (!seen.running.includes(release)) {
    return { do: "start", release };
  }

  if (seen.passed !== release) {
    return { do: "check", release };
  }

  return seen.proxied === release
    ? { do: "settle", release }
    : { do: "switch", release };
};

const isRunning = (release: string | null, { running }: Seen) =>
  release !== null && running.includes(release);

const isServed = ({ live, next }: Deployment, seen: Seen) =>
  seen.isFiled &&
  (seen.proxied === live || (seen.proxied === next && isRunning(next, seen)));

/**
 * The one thing to do now, or null when the machine is as `deployment` says. It reads the machine
 * and not a list of what was done, so a step that was cut off is found undone and done again.
 *
 * Visitors go to `live`, or to `next` while it runs. `live` keeps running until `next` is settled,
 * so when `next` exits or fails they go back to it before anything slower happens. A release that is
 * neither then stops before anything is built or started, since a build may take minutes.
 */
export const stepOf: (deployment: Deployment, seen: Seen) => Step | null = (
  deployment,
  seen
) => {
  const { live, next } = deployment;

  if (!isServed(deployment, seen)) {
    return { do: "switch", release: live };
  }

  const stray = seen.running.find(
    (release) => release !== live && release !== next
  );

  if (stray !== undefined) {
    return { do: "stop", release: stray };
  }

  if (next !== null) {
    return towards(next, seen);
  }

  return live === null || seen.running.includes(live)
    ? null
    : { do: seen.built.includes(live) ? "start" : "build", release: live };
};

/** `deployment` once someone asks for `release`, or null when it is refused. */
export const askedFor = (deployment: Deployment, release: string) =>
  deployment.next !== null || deployment.live === release
    ? null
    : ({ ...deployment, next: release } satisfies Deployment);

/** `deployment` once visitors reach `next` and it still passes. */
export const settled = (deployment: Deployment) =>
  deployment.next === null
    ? deployment
    : ({
        live: deployment.next,
        kept: deployment.live,
        next: null,
      } satisfies Deployment);

/** `deployment` once `next` failed to build, start or pass its check. `live` stays as it was. */
export const givenUp = (deployment: Deployment) =>
  ({ ...deployment, next: null }) satisfies Deployment;
