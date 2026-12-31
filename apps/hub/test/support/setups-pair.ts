import type { SetupMachine } from "@/lib/setups-lists";

import { thing } from "../../../../packages/cli/test/support/setups";
import type { Thing } from "../../../../packages/machine/src/setup";
import { account, setUp } from "./copying";

let nth = 0;

/** Names of three machines that no test before had, since the page remembers what went to each. */
export const fresh = () => {
  nth += 1;

  return { desk: `desk-${nth}`, laptop: `laptop-${nth}`, mini: `mini-${nth}` };
};

export const SKILL = "acme-tools/agent-skills@review";

export const WORK: Thing = {
  about: null,
  id: "claudeAgent:claudeAgent_2",
  kind: "account",
  name: "Work",
};

export const work = (signedIn: boolean, over = {}) =>
  account("claudeAgent_2", "Work", { signedIn, ...over });

/** A machine that has all of `THINGS`. */
export const whole = (name: string, over: Partial<SetupMachine> = {}) =>
  setUp(
    name,
    {
      agents: ["claude", "codex"],
      apps: ["t3"],
      skills: [SKILL],
      tools: ["node", "go"],
    },
    { accounts: [work(true)], ...over }
  );

/** A machine that lacks Codex, whose install restarts T3 Code, and Go and a skill, which do not. */
export const half = (name: string, over: Partial<SetupMachine> = {}) =>
  setUp(
    name,
    { agents: ["claude"], apps: ["t3"], tools: ["node"] },
    { accounts: [work(true)], ...over }
  );

export const THINGS = [
  thing("agent", "claude"),
  thing("agent", "codex"),
  thing("app", "t3"),
  thing("tool", "node"),
  thing("tool", "go"),
  thing("skill", SKILL),
  WORK,
];

/** `machine` as the hub lists it once it went off: its name, and nothing of what it has. */
export const offline = ({ accounts: _, ...machine }: SetupMachine) =>
  ({
    ...machine,
    apps: [],
    chosen: null,
    folder: null,
    installed: null,
    notTold: "off",
    runs: null,
    spoke: null,
    state: "offline",
    t3: null,
  }) satisfies SetupMachine;
