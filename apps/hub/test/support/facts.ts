import { fleetAccounts } from "@/lib/accounts";
import { fleetAgents } from "@/lib/agents";
import { allWork, keptAfter, NOTHING_KEPT, piecesIn } from "@/lib/factory";
import type { MachineTask } from "@/lib/factory";
import type { Machine } from "@/lib/machines";
import type { Facts } from "@/world/scene";

import { otherAccounts } from "../../dev/t3-work";
import { atWork, other, READ_AT, thread } from "./work";
import type { Thread } from "./work";

/** A task that is open on the Board of `machine`. */
export const taskOn = (machine: string, id: string, text = `Task ${id}`) =>
  ({
    machine,
    task: {
      channel: "devbox",
      claimedBy: null,
      state: "open",
      id,
      text,
    },
  }) satisfies MachineTask;

/** What the Factory page knows of `machines`, as it hands it to the flat floor and to a world. */
export const factsOf = (
  machines: readonly Machine[],
  tasks: readonly MachineTask[] = []
) => {
  const agents = fleetAgents({ machines });

  return {
    machines,
    accounts: fleetAccounts(machines, Date.parse(READ_AT)),
    hasBoard: tasks.length > 0,
    pieces: piecesIn(allWork(agents, tasks, keptAfter(NOTHING_KEPT, agents))),
  } satisfies Facts;
};

const STATUSES = [
  "running",
  "idle",
  "running",
  "waiting",
  "idle",
  "running",
  "failed",
  "idle",
  "unknown",
] as const satisfies readonly Thread["status"][];

const statusOf = (id: number) => STATUSES[id % STATUSES.length];

const REQUESTS = ["open", "merged"] as const;

/** `count` agents on `machines` machines, in every state, half of them in T3 Code and half in herdr. */
export const crowdOn = (machines: number, count: number) => {
  const ids = Array.from({ length: count }, (_, at) => at);
  const accounts = otherAccounts(Date.parse(READ_AT));

  return Array.from({ length: machines }, (_, machine) => {
    const own = ids.filter((id) => id % machines === machine);

    return atWork(
      `edge-${machine + 1}`,
      own
        .filter((id) => id % 4 < 2)
        .map((id) =>
          thread(`t${id}`, {
            pullRequest:
              statusOf(id) === "idle"
                ? { number: id, state: REQUESTS[id % 4] ?? "draft" }
                : null,
            status: statusOf(id),
          })
        ),
      own
        .filter((id) => id % 4 >= 2)
        .map((id) => other(`o${id}`, { status: statusOf(id) })),
      machine === 0 ? { accounts } : {}
    );
  });
};
