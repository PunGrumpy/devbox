import type { Roster } from "@devbox/machine/fleet.ts";

import { nextBackups } from "./backups.ts";
import { nextHistory } from "./history.ts";
import { nextMonth } from "./month.ts";
import { nextOutages, nextWatched } from "./outages.ts";
import { nextPrograms } from "./programs.ts";
import { nextProjects } from "./project-troubles.ts";
import type { HoldingMachine, HoldingSnapshot } from "./project-troubles.ts";
import { respelled } from "./saved.ts";
import type { Kept, Resumed } from "./saved.ts";
import { nextUnits } from "./units.ts";
import { nextUsage } from "./usage.ts";
import { nextWatch } from "./watch.ts";

const firstOfEach = ({ machines }: HoldingSnapshot) => {
  const first = new Map<string, HoldingMachine>();

  for (const machine of machines) {
    const key = machine.name.toLowerCase();

    if (!first.has(key)) {
      first.set(key, machine);
    }
  }

  return [...first.values()];
};

/**
 * What the hub keeps once it has taken `listed` as its next sample, with the machines it now
 * remembers as `roster`, and the notices that sample brings. A snapshot can list a name twice, such
 * as a machine and a link to the T3 Code it had before. What the hub keeps goes by name, so it takes
 * the first of them, which the snapshot puts there as the most alive.
 */
export const nextKept = (
  last: Kept,
  listed: HoldingSnapshot,
  roster: Roster
) => {
  const machines = firstOfEach(listed);
  const snapshot = { ...listed, machines };

  const before = respelled(
    last,
    machines.map(({ name }) => name)
  );

  const at = snapshot.generatedAt;
  const { notices: changes, watch } = nextWatch(before.watch, snapshot);
  const told = nextPrograms(before.programs, snapshot);
  const strained = nextUsage(before.usage, snapshot);
  const restarted = nextUnits(before.units, snapshot);
  const backedUp = nextBackups(before.backups, snapshot);
  const deployed = nextProjects(before.projects, snapshot);
  const history = nextHistory(before.history, snapshot);
  const ended = nextOutages(before.outages, before.watch, watch, at);

  return {
    kept: {
      history,
      watch,
      roster,
      programs: told.programs,
      usage: strained.usage,
      units: restarted.units,
      backups: backedUp.backups,
      projects: deployed.projects,
      month: nextMonth(before.month, history, Date.parse(at)),
      outages: ended.kept,
      watched: nextWatched(before.watched, machines, at, ended.cut),
    } satisfies Resumed,
    notices: [
      ...changes,
      ...told.notices,
      ...strained.notices,
      ...restarted.notices,
      ...backedUp.notices,
      ...deployed.notices,
    ],
  };
};
