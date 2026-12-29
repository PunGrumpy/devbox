import type { AgentStatus } from "@/lib/agents";
import type { Folk, Layout, Pose, SeatKind, Seats } from "@/world/engine/types";

/** Where somebody belongs: the place `at` in the row of its kind on its machine. */
export interface Post {
  readonly at: number;
  readonly kind: SeatKind;
  readonly machine: string;
}

const KIND = {
  blocked: "front",
  done: "bench",
  failed: "front",
  idle: "rest",
  unknown: "bench",
  working: "bench",
} satisfies Record<AgentStatus, SeatKind>;

/** The kind of place that somebody in `status` belongs at, on a machine with these `seats`. */
export const kindOf = (status: AgentStatus, seats?: Seats): SeatKind =>
  status === "failed" && seats?.broke !== undefined ? "broke" : KIND[status];

type Taken = ReadonlySet<string>;

const nameOf = ({ at, kind, machine }: Post) =>
  [machine, kind, String(at)].join("\n");

const isOwn = (seats: Seats | undefined, { host }: Folk, post: Post) => {
  const seat = seats?.[post.kind]?.[post.at];

  return seat !== undefined && (seat.host === null || seat.host === host);
};

const firstFree = (seats: Seats | undefined, folk: Folk, taken: Taken) => {
  const kind = kindOf(folk.status, seats);
  const { machine } = folk;
  let free: Post | null = null;

  for (const at of (seats?.[kind] ?? []).keys()) {
    const post = { at, kind, machine };

    if (!taken.has(nameOf(post))) {
      if (isOwn(seats, folk, post)) {
        return post;
      }

      free ??= post;
    }
  }

  return free ?? { at: 0, kind, machine };
};

/**
 * A place for each of `folks`. Who needs the same kind of place as before keeps the one it `had`, so
 * nobody gets up without a reason.
 */
export const seated = (
  folks: readonly Folk[],
  { seats }: Pick<Layout, "seats">,
  had: ReadonlyMap<string, Post>
) => {
  const taken = new Set<string>();
  const posts = new Map<string, Post>();

  const sit = (key: string, post: Post) => {
    taken.add(nameOf(post));
    posts.set(key, post);
  };

  const stays = (folk: Folk, post: Post) =>
    post.machine === folk.machine &&
    post.kind === kindOf(folk.status, seats.get(folk.machine)) &&
    isOwn(seats.get(folk.machine), folk, post);

  for (const folk of folks) {
    const post = had.get(folk.key);

    if (post !== undefined && stays(folk, post) && !taken.has(nameOf(post))) {
      sit(folk.key, post);
    }
  }

  for (const folk of folks) {
    if (!posts.has(folk.key)) {
      sit(folk.key, firstFree(seats.get(folk.machine), folk, taken));
    }
  }

  return posts;
};

/** Where `post` is in `layout`. */
export const poseAt = ({ door, seats }: Layout, post: Post) =>
  (seats.get(post.machine)?.[post.kind]?.[post.at] ?? door) satisfies Pose;

/** Whether `seats` has a place of the right kind for each of `folks`, at the bench of its own app. */
export const holds = (seats: Seats | undefined, folks: readonly Folk[]) => {
  if (folks.length === 0) {
    return true;
  }

  if (seats === undefined) {
    return false;
  }

  const spare = new Map<string, number>();

  const add = (name: string, by: number) => {
    const left = (spare.get(name) ?? 0) + by;

    spare.set(name, left);

    return left >= 0;
  };

  for (const { host } of seats.bench) {
    add(`bench ${host ?? ""}`, 1);
  }

  add("broke", seats.broke?.length ?? 0);
  add("front", seats.front.length);
  add("rest", seats.rest.length);

  return folks.every(({ host, status }) => {
    const kind = kindOf(status, seats);

    return kind === "bench"
      ? add(`bench ${host}`, -1) || add("bench ", -1)
      : add(kind, -1);
  });
};
