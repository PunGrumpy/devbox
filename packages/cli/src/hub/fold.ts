import type { Roster } from "@devbox/machine/fleet.ts";
import type { Snapshot } from "@devbox/machine/snapshot.ts";

import { nextBackups } from "./backups.ts";
import { nextHistory } from "./history.ts";
import { nextMonth } from "./month.ts";
import { nextOutages, nextWatched } from "./outages.ts";
import { nextPrograms } from "./programs.ts";
import type { Kept, Resumed } from "./saved.ts";
import { nextUnits } from "./units.ts";
import { nextUsage } from "./usage.ts";
import { nextWatch } from "./watch.ts";

/**
 * What the hub keeps once it has taken `snapshot` as its next sample, with the machines it now
 * remembers as `roster`, and the notices that sample brings.
 */
export const nextKept = (before: Kept, snapshot: Snapshot, roster: Roster) => {
  const at = snapshot.generatedAt;
  const { notices: changes, watch } = nextWatch(before.watch, snapshot);
  const told = nextPrograms(before.programs, snapshot);
  const strained = nextUsage(before.usage, snapshot);
  const restarted = nextUnits(before.units, snapshot);
  const backedUp = nextBackups(before.backups, snapshot);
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
      month: nextMonth(before.month, history, Date.parse(at)),
      outages: ended.kept,
      watched: nextWatched(before.watched, snapshot.machines, at, ended.cut),
    } satisfies Resumed,
    notices: [
      ...changes,
      ...told.notices,
      ...strained.notices,
      ...restarted.notices,
      ...backedUp.notices,
    ],
  };
};
