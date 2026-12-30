import { goalsFor, tasksFor } from "@/world/engine/errands";
import type { Goal, Task } from "@/world/engine/errands";
import {
  clamp,
  goneAfter,
  mixed,
  seedOf,
  smooth,
  stepOn,
  turned,
} from "@/world/engine/motion";
import { createPiles } from "@/world/engine/piles";
import { poseAt, seated } from "@/world/engine/seating";
import type { Post } from "@/world/engine/seating";
import type {
  Actor,
  Folk,
  Layout,
  Parcel,
  Pose,
  Scene,
} from "@/world/engine/types";

const GLIDE = 0.7;
const COMES = 0.45;
const GOES = 0.3;
const TURNS = 11;
const CLIMBS = 18;
const HANDS = 1.25;

interface Mind {
  readonly actor: Actor;
  from: Pose;
  goals: readonly Goal[];
  hides: boolean;
  leaves: boolean;
  post: Post;
  spent: number;
  tasks: readonly Task[];
}

const poseOf = ({ x, y, yaw, z }: Pose) => ({ x, y, yaw, z }) satisfies Pose;

const byKey = ({ parcels }: Scene) =>
  new Map(parcels.map((parcel) => [parcel.key, parcel]));

const NOBODY: ReadonlySet<string> = new Set();

const needsYou = ({ status }: Folk) =>
  status === "blocked" || status === "failed";

const isAtHome = ({ goals }: Mind) => goals.length === 0;

const LOOKS = 8;
const TURN = 0.382;

const nearest = (seed: number, others: readonly number[]) =>
  Math.min(
    ...others.map((other) => {
      const off = Math.abs(seed - other);

      return Math.min(off, 1 - off);
    })
  );

const face = (actor: Actor, yaw: number, dt: number) => {
  actor.yaw = turned(actor.yaw, yaw, 1 - Math.exp(-dt * TURNS));
};

const climb = (actor: Actor, y: number, dt: number) => {
  actor.y = mixed(actor.y, y, 1 - Math.exp(-dt * CLIMBS));
};

const drawn = ({ folks }: Scene, posts: ReadonlyMap<string, Post>) =>
  folks.flatMap((folk) => {
    const post = posts.get(folk.key);

    return post === undefined ? [] : [[folk, post] as const];
  });

/** How a scene is shown: with everybody at once where they belong, or with the pieces in `walks` brought there. */
export type Change = "cut" | { readonly walks: ReadonlySet<string> };

/**
 * Who is where, and how they get there. It is told what is true and where the places are, and has
 * people walk there from what was true before. Only a few of each machine are in it, and among them
 * always whoever brings work and whoever a person `wants` to see. `homeOf` is where somebody is once it
 * has done all it is out to do.
 */
export const createCast = (ride: {
  readonly away: number;
  readonly boards: number;
}) => {
  const minds = new Map<string, Mind>();
  const piles = createPiles();
  let actors: readonly Actor[] = [];
  let laid: { readonly layout: Layout; readonly scene: Scene } | null = null;
  let parcels: ReadonlyMap<string, Parcel> = new Map();
  let rideFrom = Number.NEGATIVE_INFINITY;
  let settling = GLIDE;
  let time = 0;
  let wanted = NOBODY;

  const settled = () => smooth(0, GLIDE, settling);

  const does = (actor: Actor, act: Actor["act"]) => {
    if (actor.act !== act) {
      actor.act = act;
      actor.changed = time;
    }
  };

  const plan = (own: Layout, mind: Mind, goals: readonly Goal[]) => {
    const { actor, post } = mind;
    const [goal] = goals;

    mind.goals = goals;
    mind.spent = 0;
    mind.hides = false;

    if (goal?.do === "bring") {
      actor.carry = goal.parcel;
    }

    mind.tasks =
      goal === undefined
        ? []
        : tasksFor(own, goal, actor, {
            home: poseAt(own, post),
            isLoaded: actor.carry !== null,
          });
  };

  const settle = (own: Layout, mind: Mind) => {
    const { actor, post } = mind;

    Object.assign(actor, poseOf(poseAt(own, post)));
    actor.carry = null;
    mind.from = poseOf(actor);
    plan(own, mind, []);
    does(actor, "act");
  };

  const seedFor = ({ app, key, machine }: Folk) => {
    const beside = [...minds.values()].flatMap(({ actor: { folk, seed } }) =>
      folk.machine === machine && folk.app === app ? [seed] : []
    );

    const own = seedOf(key);

    const tries = Array.from(
      { length: LOOKS * 2 },
      (_, index) => (own + index * TURN) % 1
    );

    return (
      tries.find((seed) => nearest(seed, beside) >= 1 / LOOKS) ??
      tries.toSorted(
        (one, other) => nearest(other, beside) - nearest(one, beside)
      )[0] ??
      own
    );
  };

  const born = (own: Layout, folk: Folk, post: Post) => {
    const { x, y, yaw, z } = own.door;

    const actor: Actor = {
      folk,
      x,
      y,
      yaw,
      z,
      act: "walk",
      asks: 0,
      carry: null,
      changed: time,
      here: 0,
      isPointed: false,
      key: folk.key,
      seed: seedFor(folk),
      walked: 0,
    };

    const mind: Mind = {
      actor,
      post,
      from: poseOf(own.door),
      goals: [],
      hides: false,
      leaves: false,
      spent: 0,
      tasks: [],
    };

    minds.set(folk.key, mind);

    return mind;
  };

  const awaited = () => {
    const brought = new Set<string>();
    const fetched = new Set<string>();

    for (const { goals, leaves } of minds.values()) {
      for (const goal of leaves ? [] : goals) {
        if (goal.do === "bring") {
          brought.add(goal.parcel.key);
        } else if (goal.do === "fetch") {
          fetched.add(goal.key);
        }
      }
    }

    return { brought, fetched };
  };

  const list = () => {
    actors = [...minds.values()].map(({ actor }) => actor);
  };

  const cut = (own: Layout, scene: Scene, posts: ReadonlyMap<string, Post>) => {
    for (const key of minds.keys()) {
      if (!posts.has(key)) {
        minds.delete(key);
      }
    }

    for (const [folk, post] of drawn(scene, posts)) {
      const mind = minds.get(folk.key) ?? born(own, folk, post);

      mind.post = post;
      mind.leaves = false;
      mind.actor.folk = folk;
      mind.actor.here = 1;
      settle(own, mind);
    }

    rideFrom = Number.NEGATIVE_INFINITY;
    settling = GLIDE;
    piles.clear();
    piles.match(own, parcels, awaited(), { time, here: 1 });
  };

  const hold = (own: Layout, posts: ReadonlyMap<string, Post>) => {
    settling = 0;
    piles.hold();

    for (const [key, mind] of minds) {
      const post = posts.get(key);

      if (post?.kind === mind.post.kind) {
        mind.post = post;
      }

      if (isAtHome(mind)) {
        mind.from = poseOf(mind.actor);
      } else {
        plan(own, mind, mind.goals);
      }
    }
  };

  const claims = (before: ReadonlyMap<string, Parcel>) => {
    const left = [...before.values()].filter(
      ({ at, key }) => at === "board" && !parcels.has(key)
    );

    return ({ machine, title }: Folk) => {
      const at = left.findIndex(
        (task) => task.machine === machine && task.title === title
      );

      return at === -1 ? null : (left.splice(at, 1)[0]?.key ?? null);
    };
  };

  const act = (
    own: Layout,
    scene: Scene,
    posts: ReadonlyMap<string, Post>,
    {
      before,
      walks,
    }: {
      readonly before: ReadonlyMap<string, Parcel>;
      readonly walks: ReadonlySet<string>;
    }
  ) => {
    const claimOf = claims(before);

    for (const [key, mind] of minds) {
      mind.leaves = !posts.has(key);
    }

    const tell = (folk: Folk, post: Post) => {
      const { key } = folk;
      const isNew = !minds.has(key);
      const mind = minds.get(key) ?? born(own, folk, post);
      const { actor } = mind;
      const now = parcels.get(key) ?? null;
      const was = before.get(key)?.at ?? null;
      const isChanged = isNew || actor.folk.status !== folk.status;
      const isSent = isNew || was !== (now?.at ?? null);
      const isMoved = mind.post.kind !== post.kind || mind.post.at !== post.at;
      const isUp = isSent || isMoved;
      const claim = isChanged ? claimOf(folk) : null;

      mind.post = post;
      actor.folk = folk;

      if (claim !== null || (isUp && (!isSent || walks.has(key)))) {
        const isInHand = actor.carry?.key === key;

        plan(own, mind, goalsFor({ claim, isInHand, key, now, was }));
      } else if (isUp) {
        plan(own, mind, [{ do: "vanish" }]);
      } else if (isChanged && isAtHome(mind)) {
        actor.changed = time;
      }
    };

    for (const [folk, post] of drawn(scene, posts)) {
      tell(folk, post);
    }

    piles.match(own, parcels, awaited(), { time, here: 0 });

    if (time - rideFrom < ride.boards && !piles.hasSent(rideFrom)) {
      rideFrom = Number.NEGATIVE_INFINITY;
    }
  };

  const isRideAway = () => {
    const since = time - rideFrom;

    return since > ride.boards && since < ride.boards + ride.away;
  };

  const put = (own: Layout, actor: Actor, parcel: Parcel) => {
    const from = [actor.x, actor.y + HANDS, actor.z] as const;

    if (parcel.at === "merged") {
      if (isRideAway()) {
        return false;
      }

      if (time - rideFrom > ride.boards) {
        rideFrom = time;
      }

      piles.send(parcel, from, time);
    } else {
      piles.lay(own, parcel, { from, time, here: 1 });
    }

    actor.carry = null;
    actor.changed = time;

    return true;
  };

  const timed = (mind: Mind, lasts: number, dt: number) => {
    mind.spent += dt;

    return mind.spent < lasts ? null : mind.spent - lasts;
  };

  const run = (own: Layout, mind: Mind, task: Task, dt: number) => {
    const { actor } = mind;

    switch (task.do) {
      case "face": {
        does(actor, "stand");
        face(actor, task.yaw, dt);

        return timed(mind, task.lasts, dt);
      }

      case "hide": {
        mind.hides = actor.here > 0;

        return mind.hides ? null : dt;
      }

      case "put": {
        does(actor, "stand");

        return put(own, actor, task.parcel) ? dt : null;
      }

      case "sit": {
        settle(own, mind);

        return dt;
      }

      case "take": {
        actor.carry =
          parcels.has(task.key) && task.key !== actor.key
            ? null
            : piles.take(task.key);

        return dt;
      }

      case "wait": {
        does(actor, "stand");

        return timed(mind, task.lasts, dt);
      }

      case "walk": {
        const { lasts, track } = task;
        const had = goneAfter(track.long, mind.spent, lasts);
        const left = timed(mind, lasts, dt);
        const gone = goneAfter(track.long, mind.spent, lasts);
        const { x, yaw, z } = stepOn(track, gone);

        does(actor, "walk");
        actor.walked += gone - had;
        actor.x = x;
        actor.z = z;
        climb(actor, own.ground(x, z), dt);
        face(actor, yaw ?? actor.yaw, dt);

        return left;
      }

      default: {
        return task satisfies never;
      }
    }
  };

  const go = (own: Layout, mind: Mind, dt: number) => {
    let left: number | null = dt;

    while (left !== null && left > 0 && mind.tasks[0] !== undefined) {
      left = run(own, mind, mind.tasks[0], left);

      if (left !== null && mind.tasks.length > 0) {
        mind.tasks = mind.tasks.slice(1);
        mind.spent = 0;

        if (mind.tasks.length === 0) {
          plan(own, mind, mind.goals.slice(1));
        }
      }
    }
  };

  const stay = (own: Layout, { actor, from, post }: Mind, dt: number) => {
    const seat = poseAt(own, post);
    const part = settled();

    actor.x = mixed(from.x, seat.x, part);
    actor.z = mixed(from.z, seat.z, part);
    climb(actor, seat.y, dt);
    face(actor, seat.yaw, dt);
  };

  const raise = ({ folks }: Scene) => {
    const needs = Map.groupBy(folks.filter(needsYou), ({ machine }) => machine);

    const waiting = [...minds.values()].filter(
      ({ actor, leaves }) => !leaves && actor.folk.status === "blocked"
    );

    const holders = new Map<string, Mind>();

    for (const mind of waiting.toSorted(
      (one, other) =>
        Number(other.actor.asks > 0) - Number(one.actor.asks > 0) ||
        one.post.at - other.post.at
    )) {
      const { machine } = mind.actor.folk;

      if (!holders.has(machine)) {
        holders.set(machine, mind);
      }
    }

    for (const mind of minds.values()) {
      const { actor } = mind;
      const { machine } = actor.folk;

      actor.asks =
        holders.get(machine) === mind ? (needs.get(machine)?.length ?? 0) : 0;
    }
  };

  const show = (scene: Scene, own: Layout, change: Change) => {
    const before = parcels;
    const isMoved = laid !== null && laid.layout !== own;
    const walks = change === "cut" ? NOBODY : change.walks;

    const posts = seated(
      scene.folks,
      own,
      new Map(
        [...minds].flatMap(([key, { leaves, post }]) =>
          leaves ? [] : [[key, post] as const]
        )
      ),
      wanted.union(walks)
    );

    laid = { layout: own, scene };
    parcels = byKey(scene);

    if (change === "cut") {
      cut(own, scene, posts);
    } else {
      if (isMoved) {
        hold(own, posts);
      }

      act(own, scene, posts, { before, walks });
    }

    raise(scene);
    list();
  };

  return {
    settled,
    show,
    actors: () => actors,
    gone: piles.gone,
    homeOf: (key: string) => {
      const mind = minds.get(key);

      return laid === null || mind === undefined
        ? null
        : poseAt(laid.layout, mind.post);
    },
    isBusy: () =>
      settling < GLIDE ||
      time - rideFrom < ride.boards + ride.away ||
      piles.isBusy(time) ||
      minds
        .values()
        .some((mind) => !isAtHome(mind) || mind.leaves || mind.actor.here < 1),
    lying: piles.lying,
    rideFrom: () => rideFrom,
    step: (dt: number) => {
      if (laid === null) {
        return;
      }

      const { layout } = laid;

      time += dt;
      settling = Math.min(GLIDE, settling + dt);
      piles.step(layout, dt, settled());

      for (const [key, mind] of minds) {
        const { actor, hides, leaves } = mind;
        const by = hides || leaves ? -dt / GOES : dt / COMES;

        actor.here = clamp(actor.here + by, 0, 1);

        if (!leaves) {
          if (isAtHome(mind)) {
            stay(layout, mind, dt);
          } else {
            go(layout, mind, dt);
          }
        }

        if (leaves && actor.here === 0) {
          minds.delete(key);
          list();
        }
      }
    },
    time: () => time,
    want: (keys: ReadonlySet<string>, isStill: boolean) => {
      const isNew = [...keys].some(
        (key) =>
          minds.get(key)?.leaves !== false &&
          laid?.scene.folks.some((folk) => folk.key === key) === true
      );

      wanted = keys;

      if (isNew && laid !== null) {
        show(laid.scene, laid.layout, isStill ? "cut" : { walks: NOBODY });
      }
    },
  };
};

export type Cast = ReturnType<typeof createCast>;
