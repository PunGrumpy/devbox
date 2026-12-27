/**
 * What devboxd remembers of one database between steps. It writes this down before it acts on it, so
 * a daemon that stops anywhere reads it back and goes on. An image is named by its digest.
 */
export interface Standing {
  /** The image the database runs, or null before it first worked. */
  readonly live: string | null;
  /** The image on its way to `live`, or null when none is, or none was found yet. */
  readonly next: string | null;
  /** Whether someone asked for the newest image and that has not ended. */
  readonly asked: boolean;
  /** Whether its volume never held a database that worked, so nobody has anything in it. */
  readonly fresh: boolean;
  /** Whether it begins as what a dump holds, and not empty. */
  readonly filled: boolean;
}

/** What devboxd sees of one database on the machine, read again before every step. */
export interface Seen {
  /** The images that are on the machine, of those the database needs. */
  readonly here: readonly string[];
  /** The image of its one container, or null while that does not run. */
  readonly running: string | null;
  /**
   * The image whose container answered and has not started again since. Only the daemon's memory
   * holds this, so a daemon that restarts checks again.
   */
  readonly passed: string | null;
  /** The image whose container has all of the dump in it and has not started again since, as `passed` says it. */
  readonly restored: string | null;
}

/** One thing devboxd does to the machine. A start that `wipes` gives the database an empty volume. */
export type Step =
  | { readonly do: "find" }
  | { readonly do: "pull"; readonly image: string }
  | { readonly do: "stop"; readonly image: string }
  | { readonly do: "start"; readonly image: string; readonly wipes: boolean }
  | { readonly do: "check"; readonly image: string }
  | { readonly do: "restore"; readonly image: string }
  | { readonly do: "settle"; readonly image: string };

const towards = (image: string, { fresh }: Standing, seen: Seen) => {
  if (!seen.here.includes(image)) {
    return { image, do: "pull" } satisfies Step;
  }

  return seen.running === null
    ? ({ image, do: "start", wipes: fresh } satisfies Step)
    : ({ do: "stop", image: seen.running } satisfies Step);
};

/**
 * The one thing to do now, or null when the machine is as `standing` says. It reads the machine and
 * not a list of what was done, so a step that was cut off is found undone and done again.
 *
 * Two servers on one volume break it, so the one that runs stops before another starts, and it runs
 * on until the image that takes its place is on the machine. When `next` is given up, `live` starts
 * again on the same volume.
 *
 * PostgreSQL that is cut off while it makes its first files takes the half of them for whole at its
 * next start, and says it is ready. So a start wipes the volume until the database first worked, and
 * never after that.
 *
 * A dump goes into a server that answers and holds nothing of anyone's yet, so only before the
 * database first worked. One that was cut off is read in again from its beginning.
 */
export const stepOf: (standing: Standing, seen: Seen) => Step | null = (
  standing,
  seen
) => {
  const { asked, live, next } = standing;

  if (asked && next === null) {
    return { do: "find" };
  }

  const image = next ?? live;

  if (image === null) {
    return seen.running === null ? null : { do: "stop", image: seen.running };
  }

  if (seen.running !== image) {
    return towards(image, standing, seen);
  }

  if (next === null) {
    return null;
  }

  if (seen.passed !== image) {
    return { image, do: "check" };
  }

  return standing.fresh && standing.filled && seen.restored !== image
    ? { image, do: "restore" }
    : { image, do: "settle" };
};

/** `standing` once someone asks for the newest image, or null while that is on its way already. */
export const askedAgain = (standing: Standing) =>
  standing.asked
    ? null
    : ({ ...standing, asked: true, next: null } satisfies Standing);

/** `standing` once the newest image was found to be `image`. */
export const found = (standing: Standing, image: string) =>
  ({ ...standing, next: image }) satisfies Standing;

/** `standing` once `next` answers. */
export const settled = (standing: Standing) =>
  standing.next === null
    ? standing
    : ({
        ...standing,
        live: standing.next,
        next: null,
        asked: false,
        fresh: false,
      } satisfies Standing);

/** `standing` once what was asked for failed at any step. `live` stays as it was. */
export const givenUp = (standing: Standing) =>
  ({ ...standing, asked: false, next: null }) satisfies Standing;
