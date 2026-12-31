import { onlyAccounts, pickedKeys, setupCopy } from "@/lib/copy-setup";
import { standingOf } from "@/lib/copy-standing";
import type { Copying } from "@/lib/copying";
import { machineNamed } from "@/lib/machines";
import type { Machine } from "@/lib/machines";
import { AGENTS, APPS, isListedTool } from "@/lib/recipe";
import type { Spec } from "@/lib/recipe";
import { chosenSpec, shownTicks } from "@/lib/setup";
import { arrivalOf } from "@/lib/sheet";
import type { Sheet } from "@/lib/sheet";

/**
 * What a new machine starts out with to be like `machine`, or null where that one does not say. A
 * tool outside devbox's own list is not among it, since no page adds one yet.
 */
export const specLike = (machine: Machine) => {
  const spec = chosenSpec(machine);

  return spec === null
    ? null
    : shownTicks(machine, { ...spec, tools: spec.tools.filter(isListedTool) });
};

/**
 * The new machine, once the hub has it. The form leaves it out of what it offers, so that nothing
 * moves on it as that machine joins and says what it has.
 */
export const joiningOf = (machines: readonly Machine[], sheet: Sheet) => {
  const arrival = arrivalOf(sheet);

  return arrival.kind === "arrived" || arrival.kind === "waiting"
    ? machineNamed(machines, arrival.name)
    : null;
};

/** Whether the new machine gets the name of `from`, and with it the place of `from` on the hub. */
export const takesPlaceOf = (from: Machine, { name }: Pick<Sheet, "name">) =>
  machineNamed([from], name.trim()) !== null;

const madeWith = (from: Machine, { agents, apps, skills, tools }: Spec) =>
  ({
    ...from,
    accounts: [],
    chosen: {
      agents: [...agents],
      apps: [...apps],
      skills: [...skills],
      tools: [...tools],
    },
    copying: { off: [], unlisted: 0 },
    installed: { agents: [...agents], tools: [...tools] },
    runs: [],
    state: "offline",
    t3: null,
  }) satisfies Machine;

const without = ({ agents, apps }: Spec) => {
  const has = new Set<string>([...agents, ...apps]);

  return new Set(
    [
      ...AGENTS.map(({ id }) => ({ id, key: `agents/${id}` })),
      ...APPS.map(({ id }) => ({ id, key: `apps/${id}` })),
    ].flatMap(({ id, key }) => (has.has(id) ? [] : [key]))
  );
};

/**
 * The accounts of `from` that a new machine with `spec` gets once it has joined, by the keys of their
 * rows in a copy. An account needs T3 Code there and its agent, so what the person unticks counts.
 */
export const accountsLike = (from: Machine, spec: Spec) =>
  pickedKeys(
    onlyAccounts(setupCopy(from, madeWith(from, spec), without(spec)))
  );

/**
 * How far the accounts of a machine that has just joined are.
 *
 * - `waiting`: it has not said yet that it can take them.
 * - `ready`: it takes them now, and nothing asked it to.
 * - `adding`: it is adding them.
 * - `added`: it says that it has them.
 * - `stuck`: they wait for a person, and the page the two share a setup on says for what.
 */
export type Following = "added" | "adding" | "ready" | "stuck" | "waiting";

const COMES_BY_ITSELF = new Set(["busy", "not-set-up", "offline", "silent"]);

/** How far `to` is with `keys`, the accounts it was to get from `from`, by what it reports. */
export const followingOf = (
  {
    from,
    keys,
    to,
  }: Record<"from" | "to", Machine> & {
    readonly keys: readonly string[];
  },
  copying: Copying | null
) => {
  const copy = onlyAccounts(setupCopy(from, to));
  const wanted = new Set(keys);

  const isThere = copy.groups
    .flatMap(({ rows }) => rows)
    .every(({ key, stand }) => !wanted.has(key) || stand.kind === "has");

  if (isThere) {
    return "added" satisfies Following;
  }

  const standing = standingOf(copy, to, copying);

  switch (standing.kind) {
    case "going":
    case "reporting": {
      return "adding" satisfies Following;
    }

    case "ready": {
      if (standing.isAgain) {
        return "stuck" satisfies Following;
      }

      return (to.t3 === null ? "waiting" : "ready") satisfies Following;
    }

    case "blocked": {
      return (
        COMES_BY_ITSELF.has(standing.why) ? "waiting" : "stuck"
      ) satisfies Following;
    }

    case "busy": {
      return "waiting" satisfies Following;
    }

    case "settled": {
      return (to.t3 === null ? "waiting" : "stuck") satisfies Following;
    }

    default: {
      return standing satisfies never;
    }
  }
};
