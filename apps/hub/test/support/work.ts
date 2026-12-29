import type { Machine, OtherAgents } from "@/lib/machines";

import type { Random } from "../../../../packages/cli/test/search/search";
import { machine } from "./machine";

type Sent<Whole> = Exclude<Whole, undefined>;

/** A thread in T3 Code, as a machine sends it. */
export type Thread = Sent<Machine["t3Work"]>["threads"][number];

type Other = OtherAgents["agents"][number];

/** When the machines of a test say they were read. */
export const READ_AT = "2026-12-02T10:00:00Z";

/** A thread that works, changed by `over`. */
export const thread = (id: string, over: Partial<Thread> = {}) =>
  ({
    account: null,
    id,
    model: null,
    parent: null,
    project: "devbox",
    pullRequest: null,
    status: "running",
    title: `Work ${id}`,
    updatedAt: "2026-12-02T09:00:00Z",
    ...over,
  }) satisfies Thread;

/** An agent outside T3 Code that works in herdr, changed by `over`. */
export const other = (id: string, over: Partial<Other> = {}) =>
  ({
    account: null,
    agent: "claude",
    app: "herdr",
    id,
    place: "Checkout",
    project: "shop",
    status: "running",
    title: `Work ${id}`,
    updatedAt: "2026-12-02T09:00:00Z",
    ...over,
  }) satisfies Other;

/** A machine with T3 Code, whose threads have an address, and with agents in other apps. */
export const atWork = (
  name: string,
  threads: readonly Thread[],
  others: readonly Other[] = [],
  over: Partial<Machine> = {}
) =>
  machine(name, {
    otherAgents: { agents: [...others], more: 0 },
    t3: {
      environmentId: `env-${name}`,
      label: name,
      latencyMs: 9,
      link: null,
      url: null,
      version: "1.0.0",
    },
    t3Work: { counts: {}, more: 0, threads: [...threads], unread: null },
    ...over,
  });

const STATUSES = ["running", "waiting", "failed", "idle", "unknown"] as const;

const PULL_REQUESTS = [
  null,
  null,
  { number: 7, state: "open" },
  { number: 8, state: "draft" },
  { number: 9, state: "merged" },
  { number: 10, state: "closed" },
] as const;

const APPS = ["herdr", "tmux", "terminal", null] as const;

/** A fleet of one to four machines with threads, helpers and agents in other apps. */
export const fleetAtWork = (random: Random) =>
  Array.from({ length: 1 + random.int(4) }, (_, at) => {
    const name = `edge-${at + 1}`;

    const threads = Array.from({ length: random.int(12) }, (_each, index) =>
      thread(`t${index}`, {
        parent:
          index > 0 && random.chance(0.3) ? `t${random.int(index)}` : null,
        pullRequest: random.pick(PULL_REQUESTS),
        status: random.pick(STATUSES),
        title: `Thread ${index} of ${name}`,
        updatedAt: `2026-12-02T0${random.int(10)}:00:00Z`,
      })
    );

    const others = Array.from({ length: random.int(5) }, (_each, index) =>
      other(`o${index}`, {
        app: random.pick(APPS),
        status: random.pick(STATUSES),
        title: random.chance(0.7) ? `Agent ${index} of ${name}` : null,
      })
    );

    return atWork(name, threads, others);
  });
