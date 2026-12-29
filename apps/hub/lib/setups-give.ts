import { accountDriverOf, accountToAsk, isAccountId } from "@/lib/copy-ask";
import { asksOf, restartsFor } from "@/lib/copy-setup";
import type { SetupCopy } from "@/lib/copy-setup";
import type { Machine } from "@/lib/machines";
import { AGENTS, APPS, TOOLS } from "@/lib/recipe";
import { skillRefOf } from "@/lib/skills";

import { accountOf } from "../../../packages/machine/src/setup";
import type { Thing } from "../../../packages/machine/src/setup";

type Group = SetupCopy["groups"][number];

type Given = Extract<
  Group["rows"][number]["stand"],
  { readonly kind: "gets" }
>["thing"];

const givenOf = ({ about, id, kind, name }: Thing) => {
  if (kind === "account") {
    const account = accountOf(id);
    const driver = accountDriverOf(account.driver);

    return driver === null || !isAccountId(account.id)
      ? null
      : ({
          account: accountToAsk(
            { color: about ?? undefined, id: account.id, name },
            driver
          ),
          kind: "accounts",
        } satisfies Given);
  }

  if (kind === "skill") {
    const ref = skillRefOf(id);

    return ref === null ? null : ({ id: ref, kind: "skills" } satisfies Given);
  }

  const agent = AGENTS.find((each) => kind === "agent" && each.id === id);
  const app = APPS.find((each) => kind === "app" && each.id === id);
  const tool = TOOLS.find((each) => kind === "tool" && each.id === id);

  if (agent !== undefined) {
    return { id: agent.id, kind: "agents" } satisfies Given;
  }

  if (app !== undefined) {
    return { id: app.id, kind: "apps" } satisfies Given;
  }

  return tool === undefined
    ? null
    : ({ id: tool.id, kind: "tools" } satisfies Given);
};

const copyOf = (things: readonly Thing[]) => {
  const rows = things.flatMap((thing) => {
    const given = givenOf(thing);

    return given === null
      ? []
      : [
          {
            key: `${given.kind}/${thing.id}`,
            kind: given.kind,
            mark: null,
            name: thing.name,
            of: null,
            stand: {
              isLeftOut: false,
              kind: "gets" as const,
              note: null,
              thing: given,
            },
          },
        ];
  });

  return {
    groups: [{ kind: "agents", note: null, rows }],
  } satisfies Pick<SetupCopy, "groups">;
};

/** The requests that bring `things` to a machine, in order. `restart` says a person agreed that T3 Code restarts there. */
export const asksFor = (things: readonly Thing[], restart: boolean) =>
  asksOf(copyOf(things), restart);

/** What of `things` has T3 Code restart on `to`, by name, which ends the agent sessions open in it. */
export const restartsBy = (things: readonly Thing[], to: Machine) =>
  restartsFor(copyOf(things), to);
