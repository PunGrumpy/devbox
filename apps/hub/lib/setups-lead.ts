import { DEVBOX_ID } from "@/lib/dotfiles";
import { NEW_SET } from "@/lib/dotfiles-kept";
import type { Route, SetupsRoute } from "@/lib/route";
import { setupOf, sharedIn } from "@/lib/setups-view";

import type { Setup } from "../../../packages/machine/src/setup";

const onlyOf = <Item>(items: readonly Item[]) =>
  items.length === 1 ? items[0] : undefined;

const joining = (setup: Setup, machine: string) =>
  ({ machine, id: setup.id, kind: "setup", part: "join" }) satisfies Route;

const formLead = (machines: readonly string[], setups: readonly Setup[]) => {
  const found = machines.map((machine) => ({
    machine,
    setup: setupOf(setups, machine),
  }));

  const free = found.filter(({ setup }) => setup === null);

  const sharing = [
    ...new Map(
      found.flatMap(({ setup }) => (setup === null ? [] : [[setup.id, setup]]))
    ).values(),
  ];

  const shared = onlyOf(sharing);

  if (shared !== undefined) {
    const next = onlyOf(free);

    if (free.length === 0) {
      return { id: shared.id, kind: "setup" } satisfies Route;
    }

    return next === undefined ? null : joining(shared, next.machine);
  }

  const machine = onlyOf(machines);
  const only = onlyOf(sharedIn(setups));

  return machine === undefined || only === undefined
    ? null
    : joining(only, machine);
};

/**
 * Where an address of the setups leads in place of a page of its own, or null where it has one. A hub
 * with one setup opens it from the list, unless files that nobody saved yet wait there too.
 */
export const leadOf = (
  route: SetupsRoute,
  setups: readonly Setup[],
  hasNewFiles: boolean
) => {
  const only = onlyOf(setups);

  if (route.kind === "setups") {
    return only !== undefined && only.machines.length > 0 && !hasNewFiles
      ? ({ id: only.id, kind: "setup" } satisfies Route)
      : null;
  }

  if (route.kind === "dotfiles" && route.set === undefined) {
    return (
      only === undefined || hasNewFiles
        ? { kind: "setups" }
        : { kind: "dotfiles", set: only.id }
    ) satisfies Route;
  }

  return route.kind === "setup-form" && route.machines !== undefined
    ? formLead(route.machines, setups)
    : null;
};

/** Whether an address shows which skills a machine has, so that the page needs their lists. */
export const showsSkills = (route: SetupsRoute, isList: boolean) => {
  if (route.kind === "setup") {
    return route.part !== "changes";
  }

  return route.kind === "setup-form" || (route.kind === "setups" && !isList);
};

const APART = new Set([DEVBOX_ID, NEW_SET]);

/**
 * Whether an address shows files on a page of their own, not under the tabs of their setup: one version
 * of them, or files that no setup of the hub holds, as those that nobody saved yet and devbox's own.
 */
export const isFilesOnly = (
  route: SetupsRoute,
  setups: readonly Setup[] | null
): route is Extract<SetupsRoute, { kind: "dotfiles" }> => {
  if (route.kind !== "dotfiles" || route.set === undefined) {
    return false;
  }

  return (
    route.part !== undefined ||
    APART.has(route.set) ||
    setups?.some(({ id }) => id === route.set) === false
  );
};
