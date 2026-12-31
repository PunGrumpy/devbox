import type { AccountDriver } from "@/lib/copy-ask";
import type { Machine } from "@/lib/machines";
import { thingsIn } from "@/lib/setups-view";
import type { SetupView } from "@/lib/setups-view";

import { accountOf, accountThingId } from "../../../packages/machine/src/setup";
import type { Setup, Thing } from "../../../packages/machine/src/setup";

/** What the machines of a setup have and it does not hold, with what stays on some of them alone. */
export const foundIn = ({
  alone,
  found,
}: Pick<SetupView, "alone" | "found">) => [
  ...found.map(({ machine, thing }) => ({ machine, thing })),
  ...alone.flatMap(({ places, thing }) =>
    places.flatMap(({ machine, stand }) =>
      stand?.answer === "only-here" ? [{ machine, thing }] : []
    )
  ),
];

/** What each driver's agent is called where a person makes an account. */
export const DRIVER_NAME = {
  claudeAgent: "Claude Code",
  codex: "Codex",
} satisfies Record<AccountDriver, string>;

const MAX_NAME = 64;

const slugOf = (name: string) =>
  (name.toLowerCase().match(/[a-z0-9]+/gu) ?? []).join("_").slice(0, 32);

const accountsIn = (
  setup: Setup,
  picked: readonly Thing[],
  machines: readonly Machine[]
) => [
  ...[...setup.things, ...picked].flatMap((thing) =>
    thing.kind === "account"
      ? [{ ...accountOf(thing.id), name: thing.name }]
      : []
  ),
  ...machines.flatMap(({ accounts = [], copying }) => [
    ...accounts,
    ...(copying?.rest ?? []),
  ]),
];

/** Why no account of the agent can be called `name`, or null when one can. */
export const accountWhyNot = (
  setup: Setup,
  picked: readonly Thing[],
  { driver, name }: { readonly driver: AccountDriver; readonly name: string }
) => {
  const typed = name.trim();

  if (typed === "") {
    return "Give it a name.";
  }

  if (typed.length > MAX_NAME) {
    return `A name has up to ${MAX_NAME} characters.`;
  }

  return [...thingsIn(setup), ...picked].some(
    (thing) =>
      thing.kind === "account" &&
      accountOf(thing.id).driver === driver &&
      thing.name.trim().toLowerCase() === typed.toLowerCase()
  )
    ? `${setup.name} has a ${DRIVER_NAME[driver]} account with that name already.`
    : null;
};

/**
 * A new account as a setup holds it, with an id that no account of the hub has: T3 Code calls the
 * same id the same account.
 */
export const accountThing = (
  setup: Setup,
  picked: readonly Thing[],
  machines: readonly Machine[],
  { driver, name }: { readonly driver: AccountDriver; readonly name: string }
) => {
  const taken = new Set(
    accountsIn(setup, picked, machines).map(({ id }) => id.toLowerCase())
  );

  const slug = slugOf(name);
  const first = `${driver}_${slug === "" ? "account" : slug}`;
  let id = first;
  let at = 1;

  while (taken.has(id.toLowerCase())) {
    at += 1;
    id = `${first}_${at}`;
  }

  return {
    about: null,
    id: accountThingId({ driver, id }),
    kind: "account",
    name: name.trim(),
  } satisfies Thing;
};
