import { fewOf, kindOf, placesFor, PLACES } from "@/world/engine/few";
import type { Folk, Layout, Pose, SeatKind, Seats } from "@/world/engine/types";

/** Where somebody belongs: the place `at` in the row of its kind on its machine. */
export interface Post {
  readonly at: number;
  readonly kind: SeatKind;
  readonly machine: string;
}

const nameOf = ({ at, kind, machine }: Post) =>
  [machine, kind, String(at)].join("\n");

const stays = ({ machine, status }: Folk, post: Post | undefined) =>
  post !== undefined &&
  post.machine === machine &&
  post.kind === kindOf(status) &&
  placesFor(status).includes(post.at);

/**
 * A place for each of `folks` that is drawn, and none for the others. Whoever is `wanted` is drawn
 * before anybody else, and who needs the same kind of place as before keeps the one it `had`, so nobody
 * gets up without a reason.
 */
export const seated = (
  folks: readonly Folk[],
  { seats }: Pick<Layout, "seats">,
  had: ReadonlyMap<string, Post>,
  wanted: ReadonlySet<string> = new Set()
) => {
  const taken = new Set<string>();
  const posts = new Map<string, Post>();

  const few = fewOf(
    folks,
    (folk) =>
      Number(!wanted.has(folk.key)) * 2 +
      Number(!stays(folk, had.get(folk.key)))
  );

  const sit = (key: string, post: Post) => {
    const { at, kind, machine } = post;

    if (
      seats.get(machine)?.[kind][at] === undefined ||
      taken.has(nameOf(post))
    ) {
      return false;
    }

    taken.add(nameOf(post));
    posts.set(key, post);

    return true;
  };

  for (const folk of few) {
    const post = had.get(folk.key);

    if (post !== undefined && stays(folk, post)) {
      sit(folk.key, post);
    }
  }

  for (const { key, machine, status } of few) {
    if (!posts.has(key)) {
      const kind = kindOf(status);

      placesFor(status).some((at) => sit(key, { at, kind, machine }));
    }
  }

  return posts;
};

/** Where `post` is in `layout`. */
export const poseAt = ({ door, seats }: Layout, post: Post) =>
  (seats.get(post.machine)?.[post.kind][post.at] ?? door) satisfies Pose;

const KINDS = ["bench", "front", "rest"] as const satisfies readonly SeatKind[];

/** Whether `seats` has a place for each of `folks` that is drawn. */
export const holds = (seats: Seats | undefined, folks: readonly Folk[]) =>
  folks.length === 0 ||
  KINDS.every((kind) => (seats?.[kind].length ?? 0) >= PLACES[kind]);
