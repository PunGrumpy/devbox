import type { Machine } from "@/lib/machines";
import type { Spec } from "@/lib/recipe";
import type { SetupMachine } from "@/lib/setups-lists";
import { refsOf } from "@/lib/skills";

import {
  folderOf,
  NEVER_RAN,
  unsaid,
} from "../../../../packages/cli/test/support/setups";
import { machine } from "./machine";

type Account = NonNullable<Machine["accounts"]>[number];

/** An account of Claude Code by the name `name`, signed in, changed by `over`. */
export const account = (
  id: string,
  name: string,
  over: Partial<Account> = {}
) =>
  ({
    checkedAt: "2026-12-02T09:59:00Z",
    color: "#7c3aed",
    driver: "claudeAgent",
    home: "account",
    id,
    limits: [],
    name,
    plan: null,
    signedIn: true,
    ...over,
  }) satisfies Account;

type Lists = Omit<Spec, "skills"> & { readonly skills: readonly string[] };

const t3 = {
  environmentId: "made-up",
  label: "T3 Code",
  latencyMs: 4,
  link: null,
  url: "https://t3.example.com",
  version: "0.0.50",
} satisfies Machine["t3"];

/**
 * A machine whose devbox can copy, that chose `lists` and has them all, the skills in its folder,
 * changed by `over`. One without T3 Code never had it.
 */
export const setUp = (
  name: string,
  { agents = [], apps = [], skills = [], tools = [] }: Partial<Lists> = {},
  over: Partial<SetupMachine> = {}
) => {
  const isOff = over.state === "offline";

  const made = {
    folder: isOff ? null : folderOf(skills),
    last: null,
    notTold: isOff ? "off" : null,
    ...machine(name, {
      ...NEVER_RAN,
      accounts: [],
      apps: apps.flatMap((id) =>
        id === "t3" ? [] : [{ id, running: true, version: null }]
      ),
      chosen: {
        agents: [...agents],
        apps: [...apps],
        skills: refsOf(skills),
        tools: [...tools],
      },
      installed: { agents: [...agents], tools: [...tools] },
      runs: [],
      t3: apps.includes("t3") ? t3 : null,
    }),
    ...over,
  } satisfies SetupMachine;

  const isNew =
    made.t3 === null && !apps.includes("t3") && over.accounts === undefined;

  const said: SetupMachine = isNew ? unsaid(made) : made;

  return said;
};

/** The machine most copies here start from: two agents, two apps, two tools, two skills, three accounts. */
export const edge = (over: Partial<SetupMachine> = {}) =>
  setUp(
    "edge-7",
    {
      agents: ["claude", "codex"],
      apps: ["t3", "herdr"],
      skills: ["acme/skills", "vercel/turborepo@turborepo"],
      tools: ["node", "go"],
    },
    {
      accounts: [
        account("claudeAgent", "Claude", { home: "default" }),
        account("claudeAgent_2", "Work"),
        account("codex_1", "Night shift", { driver: "codex" }),
      ],
      os: { id: "ubuntu", name: "Ubuntu", version: "26.04" },
      ...over,
    }
  );
