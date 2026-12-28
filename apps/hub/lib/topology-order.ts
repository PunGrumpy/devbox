import type { Site } from "@/lib/topology";

/** Whether the hub knows of anything on a machine, or has at least its inventory. */
export const hasTold = ({ machine: { of }, things }: Site) =>
  of.host !== undefined || things.length > 0;

/** By the name of a machine, whether it stands with those that tell what runs on them. */
export type Places = ReadonlyMap<string, boolean>;

/**
 * Where each machine stands, after it stood as `before` says: those that tell what runs on them
 * first, the others together at the end. A machine keeps its place while the page is open, so its
 * first inventory, or the last thing on it that goes, moves nothing under the person who reads. One
 * that has told since goes up only where `isFree` says that it may.
 */
export const placesOf = (
  before: Places,
  sites: readonly Site[],
  isFree: (site: Site) => boolean
) => {
  const changed = sites.flatMap((site) => {
    const { name } = site.machine;
    const had = before.get(name);

    const next =
      had === undefined || (!had && isFree(site)) ? hasTold(site) : had;

    return next === had ? [] : [[name, next] as const];
  });

  return changed.length === 0 ? before : new Map([...before, ...changed]);
};
