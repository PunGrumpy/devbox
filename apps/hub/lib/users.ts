import type { Machine, Users } from "@/lib/machines";
import { chosenSpec } from "@/lib/setup";

/** Someone who can log in to a machine. Only the user devbox runs as comes with keys. */
export type MachineUser =
  | (Users["others"][number] & { readonly isOwn: false })
  | (Users["own"] & { readonly isOwn: true });

/**
 * What a machine's Users tab shows. `listed` starts with `own`, the user devbox runs as, and
 * `picked` is the one `asked` names, else that first one; `unknown` is a name the machine does not
 * list. A machine that lists nobody says why in `kind`: it is a `mac`, its devbox is `old`, or it
 * is `silent`, with nothing chosen to show either. `name` is then the one user the hub still knows
 * of.
 */
export const usersView = (machine: Machine, asked?: string) => {
  const { users } = machine;

  if (users === undefined) {
    const name = machine.workspace?.user ?? null;

    if (chosenSpec(machine) === null) {
      return { kind: "silent", name } as const;
    }

    return { name, kind: machine.kind === "mac" ? "mac" : "old" } as const;
  }

  const own = { ...users.own, isOwn: true } satisfies MachineUser;

  const listed: readonly MachineUser[] = [
    own,
    ...users.others.map(
      (each) => ({ ...each, isOwn: false }) satisfies MachineUser
    ),
  ];

  const found = listed.find(({ name }) => name === asked);

  return {
    listed,
    own,
    kind: "listed",
    more: users.more,
    picked: found ?? own,
    unknown: found === undefined && asked !== undefined ? asked : null,
  } as const;
};

/** What `usersView` says of a machine that lists its users. */
export type ListedUsers = Extract<
  ReturnType<typeof usersView>,
  { kind: "listed" }
>;

/** What a user is on their machine, under their name, or null where there is nothing to say. */
export const standingOf = ({ admin, isOwn }: MachineUser) => {
  if (isOwn) {
    return admin ? "Runs devbox, administrator" : "Runs devbox";
  }

  return admin ? "Administrator" : null;
};
