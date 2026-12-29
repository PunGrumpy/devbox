import type { Graph, Site } from "@/lib/topology";
import { partsOf } from "@/lib/topology-links";
import { MOST_WHOLE } from "@/lib/topology-scene";

const URGENCY = { failed: 0, look: 1 };

const wantedOn = ({ machine, things }: Site) =>
  [machine, ...things].flatMap((thing) =>
    thing.trouble === null ? [] : [{ at: URGENCY[thing.trouble], thing }]
  );

/** Everything that wants the person, what failed first. */
export const wantedIn = ({ sites }: Pick<Graph, "sites">) =>
  sites
    .flatMap(wantedOn)
    .toSorted((a, b) => a.at - b.at)
    .map(({ thing }) => thing);

/** The machines that have trouble on them, by id, those where something failed first. */
export const troubledIn = (graph: Graph) =>
  partsOf(graph)
    .servers.flatMap((site) => {
      const at = Math.min(...wantedOn(site).map((each) => each.at));

      return Number.isFinite(at) ? [{ at, id: site.machine.id }] : [];
    })
    .toSorted((a, b) => a.at - b.at)
    .map(({ id }) => id);

/**
 * The machines to draw whole for the trouble on them. One that was drawn whole stays so when its
 * trouble ends, and gives way only where another with trouble has no room.
 */
export const keptWhole = (
  before: readonly string[],
  troubled: readonly string[]
) => {
  const all = [...new Set([...before, ...troubled])];
  const isIn = new Set(troubled);

  const first = [...new Set([...all.filter((id) => isIn.has(id)), ...all])];
  const chosen = new Set(first.slice(0, MOST_WHOLE));

  return all.filter((id) => chosen.has(id));
};

/** What stands first when it is placed the first time: what wants the person, and the devices there now. */
export const loudIn = (graph: Graph) =>
  new Set([
    ...wantedIn(graph).map(({ id }) => id),
    ...partsOf(graph).devices.flatMap(({ id, isUp }) => (isUp ? [id] : [])),
  ]);
