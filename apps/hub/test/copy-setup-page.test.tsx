import { afterEach, describe, expect, test } from "bun:test";

import { z } from "zod";

import { copyingStore } from "@/lib/copying";
import type { Machine } from "@/lib/machines";
import type { Role } from "@/lib/roles";

import { account, edge, setUp } from "./support/copying";
import type { Asked } from "./support/live-page";
import { livePage } from "./support/live-page";
import { machine } from "./support/machine";
import { settle, step } from "./support/step";

const HTTP_ACCEPTED = 202;
const HTTP_CONFLICT = 409;

const askSchema = z.object({
  accounts: z.array(z.object({ id: z.string() })),
  agents: z.array(z.string()),
  apps: z.array(z.string()),
  restart: z.boolean(),
  skills: z.array(z.string()),
  tools: z.array(z.string()),
});

const asks: (z.infer<typeof askSchema> & { readonly to: string })[] = [];

interface End {
  readonly code: number | null;
  readonly lines: readonly string[];
}

const DONE = { code: 0, lines: ["Installing Codex", "Done"] };
const RUN = "20261202-101500-0a1b";

const FULL = {
  code: 1,
  lines: [
    "Installing Codex",
    "Error: could not install codex: no space left on device",
    "> free some room under /home, then run this again",
  ],
};

const GOING = { code: null, lines: ["Installing Go", "Installing Node.js"] };

const endless = new Set<string>();

let ends: End = DONE;
let refusal: string | null = null;
let run = RUN;

const statusOf = (code: number | null) => {
  if (code === null) {
    return "running";
  }

  return code === 0 ? "ok" : "failed";
};

const logBody = (end: End) =>
  JSON.stringify({
    ...end,
    endedAt: end.code === null ? null : "2026-12-02T10:16:00Z",
    from: 0,
    live: null,
    more: false,
    next: 100,
    status: statusOf(end.code),
  });

const answers = async (path: string, { body }: Asked) => {
  await Promise.resolve();

  const read = /^\/api\/machines\/(?<of>[^/]+)\/log$/u.exec(path)?.groups?.of;

  if (read !== undefined) {
    return { body: logBody(endless.has(read) ? GOING : ends), status: 200 };
  }

  const to = /^\/api\/machines\/(?<to>[^/]+)\/copy$/u.exec(path)?.groups?.to;

  if (to === undefined) {
    return null;
  }

  asks.push({ ...askSchema.parse(JSON.parse(body)), to });

  return refusal === null
    ? {
        body: JSON.stringify({ run, asked: true }),
        status: HTTP_ACCEPTED,
      }
    : { body: JSON.stringify({ error: refusal }), status: HTTP_CONFLICT };
};

const { leave, show } = livePage(1440, 900, answers);

let nth = 0;

const fresh = () => {
  nth += 1;

  return `build-${nth}`;
};

afterEach(() => {
  asks.length = 0;
  ends = DONE;
  refusal = null;
  run = RUN;
});

const main = () => document.querySelector("main");
const said = () => main()?.textContent ?? "";
const buttons = () => [...(main()?.querySelectorAll("button") ?? [])];

const named = (name: string) =>
  buttons().find((each) =>
    (each.getAttribute("aria-label") ?? each.textContent).startsWith(name)
  );

const press = async (name: string) => {
  const target = named(name);

  if (target === undefined) {
    throw new Error(`no button says ${name}`);
  }

  await step(() => {
    target.click();
  });
  await settle();
};

const open = async (
  to: Machine,
  { from = edge(), role = "owner" }: { from?: Machine; role?: Role } = {}
) => {
  await show(
    `#/copy?from=${from.name}&to=${to.name}`,
    [from, to],
    [],
    "signed-in",
    role
  );
  await settle();
};

const sections = () =>
  [...(main()?.querySelectorAll("h2") ?? [])].map(
    ({ textContent }) => textContent
  );

const rowsUnder = (title: string) => {
  const heading = [...(main()?.querySelectorAll("h2") ?? [])].find(
    ({ textContent }) => textContent === title
  );

  return [...(heading?.closest("section")?.querySelectorAll("li") ?? [])].map(
    ({ textContent }) => textContent
  );
};

const signedOut = (id: string, name: string, over = {}) =>
  account(id, name, { signedIn: false, ...over });

const ran = (status: string, tail: readonly string[] = []) => ({
  endedAt: status === "running" ? null : "2026-12-02T10:16:00Z",
  id: RUN,
  startedAt: "2026-12-02T10:15:00Z",
  tail: [...tail],
  what: "copy",
  status,
});

describe("Copy a setup", () => {
  test("shows what the machine gets, group by group, and what a press does", async () => {
    const name = fresh();
    await open(setUp(name));

    expect(sections()).toEqual([
      "Agents",
      "Apps",
      "Tools",
      "Skills",
      "Agent accounts",
      "System",
    ]);
    expect(rowsUnder("Agents")).toEqual(["Claude Codegets it", "Codexgets it"]);
    expect(said()).toContain(
      `${name} lacks 10 things that edge-7 has. A copy adds them, and takes nothing off.`
    );
    expect(said()).toContain(
      "No login is copied, nor T3 Code’s other settings, agent rules, MCP servers or repositories."
    );
    expect(named(`Copy to ${name}`)?.getAttribute("aria-disabled")).toBe(
      "false"
    );
  });

  test("asks for what is ticked alone, and goes on by itself", async () => {
    const name = fresh();
    await open(setUp(name));
    await press("Codex");
    await press("Leave all out: Skills");

    expect(said()).toContain("A copy adds 6, and takes nothing off.");
    expect(rowsUnder("Agent accounts")).toEqual([
      "Claudecomes by itselfT3 Code makes it by itself, once it finds Claude Code there.",
      "Workgets it",
      "Night shiftnot copiedIt needs Codex, which this copy leaves out.",
    ]);

    await press(`Copy to ${name}`);

    expect(asks).toHaveLength(1);
    expect(asks[0]).toMatchObject({
      accounts: [{ id: "claudeAgent_2" }],
      agents: ["claude"],
      apps: ["t3", "herdr"],
      restart: false,
      skills: [],
      to: name,
      tools: ["node", "go"],
    });
  });

  test("shows an account as there only once the machine says so", async () => {
    const name = fresh();
    await open(setUp(name));
    await press(`Copy to ${name}`);

    expect(said()).toContain(
      `Done there. Waiting for ${name} to say what it has now…`
    );
    expect(rowsUnder("Agents")).toEqual(["Claude Codeadded", "Codexadded"]);

    await open(edge({ name, runs: [ran("ok")] }));

    expect(said()).toContain("Last copy done");
    expect(said()).toContain(`${name} has everything edge-7 has.`);
    expect(rowsUnder("Agents")).toEqual(["Claude Codehas it", "Codexhas it"]);
    expect(named("Copy to")).toBeUndefined();
  });

  test("says why a copy stopped, keeps what it added, and goes on with the rest", async () => {
    const name = fresh();
    ends = FULL;
    await open(setUp(name));
    await press(`Copy to ${name}`);

    const half = setUp(
      name,
      { agents: ["claude"], apps: ["t3", "herdr"] },
      { runs: [ran("failed", FULL.lines)] }
    );

    await open(half);

    expect(said()).toContain(
      "Could not install codex: no space left on device. Free some room under /home, then run this again. What it added stays."
    );
    expect(rowsUnder("Agents")).toEqual(["Claude Codehas it", "Codexgets it"]);
    expect(said()).toContain(
      "Installing Codex restarts T3 Code there, which ends the agent sessions open in it."
    );

    asks.length = 0;
    await press("Try again");

    expect(asks[0]).toMatchObject({ agents: ["codex"], restart: true });
  });

  test("puts the log away when the next copy starts, so the button moves only once", async () => {
    const name = fresh();
    ends = FULL;
    await open(setUp(name));
    await press(`Copy to ${name}`);
    await press("See the log");

    expect(named("Hide the log")).toBeDefined();

    run = "20261202-101700-0a1c";
    await press("Try again");

    expect(named("Hide the log")).toBeUndefined();
    expect(named("See the log")).toBeDefined();
  });

  test("follows a copy that another page started as it goes", async () => {
    const name = fresh();
    endless.add(name);
    await open(setUp(name, {}, { runs: [ran("running", ["Installing Go"])] }));

    expect(said()).toContain("Installing Node.js");
    expect(named("Copying")?.getAttribute("aria-disabled")).toBe("true");
    expect(said()).toContain(
      `You can leave this page. ${name} goes on by itself.`
    );

    await press("Copying");

    expect(asks).toEqual([]);
  });

  test("says to keep the page open while a copy too big for one request has parts to ask for", async () => {
    const name = fresh();
    endless.add(name);

    const accounts = Array.from({ length: 40 }, (_, at) =>
      account(`claudeAgent_${at + 1}`, `Account number ${at + 1} of the team`)
    );

    await open(setUp(name), { from: edge({ accounts }) });

    expect(said()).not.toContain("You can leave this page.");

    await press(`Copy to ${name}`);

    expect(said()).toContain(
      `Keep this page open. The copy goes in parts, and the page asks ${name} for each once the one before it is done.`
    );
    expect(said()).not.toContain("You can leave this page.");
  });

  test("says that such a copy ended before the machine reports it", async () => {
    const name = fresh();
    await open(setUp(name, {}, { runs: [ran("running", ["Installing Go"])] }));

    expect(said()).toContain(
      `Done there. Waiting for ${name} to say what it has now…`
    );
    expect(asks).toEqual([]);
  });

  test("keeps to what the machine reports for someone who may not read its log", async () => {
    const name = fresh();
    await open(setUp(name, {}, { runs: [ran("running", ["Installing Go"])] }), {
      role: "viewer",
    });

    expect(said()).toContain("Installing Go");
    expect(copyingStore.getCopyings().get(name)).toBeUndefined();
  });

  test("asks before it ends agent sessions that hold a restart up", async () => {
    const name = fresh();

    await open(
      setUp(
        name,
        { agents: ["claude"], apps: ["t3"] },
        {
          runs: [
            ran("failed", [
              "Error: this run restarts T3 Code, so T3 Code runs on as it was",
            ]),
          ],
        }
      )
    );

    expect(said()).toContain(
      `Going on restarts T3 Code on ${name}, which ends the agent sessions open in it.`
    );
    expect(asks).toEqual([]);

    await press("Restart T3 Code and go on");

    expect(asks[0]).toMatchObject({ agents: ["codex"], restart: true });
  });

  test("shows a refusal with its reason, and asks again when pressed again", async () => {
    const name = fresh();
    refusal = `${name} runs an older devbox. Update it, then try again.`;
    await open(setUp(name));
    await press(`Copy to ${name}`);

    expect(said()).toContain(refusal);

    refusal = null;
    await press("Try again");

    expect(asks).toHaveLength(2);
  });

  test.each([
    [{ state: "offline" }, "is offline. It takes a copy once it answers"],
    [{ spoke: "untrusted" }, "does not trust this hub yet"],
    [{ spoke: null }, "The hub has not heard from devbox on"],
    [{ chosen: null, daemon: { version: "0.3.0" } }, "devbox is not set up on"],
  ] as const)(
    "offers nothing to a machine with %j, and says why",
    async (over, why) => {
      await open(setUp(fresh(), { agents: ["claude"], apps: ["t3"] }, over));

      expect(said()).toContain(why);
      expect(named("Copy to")).toBeUndefined();
      expect(named("Leave all out")).toBeUndefined();
    }
  );

  test("tells a machine whose devbox is too old to update it first", async () => {
    const { chosen } = setUp("any", { agents: ["claude"], apps: ["t3"] });
    const name = fresh();
    await open(machine(name, { chosen }));

    expect(said()).toContain(
      `${name} runs a devbox from before a setup could be copied. Run devbox update`
    );
    expect(named("Copy to")).toBeUndefined();
  });

  test("lets a member look, and an owner alone copy", async () => {
    const name = fresh();
    await open(setUp(name), { role: "member" });

    expect(rowsUnder("Agents")).toEqual([
      "Claude Codenot there",
      "Codexnot there",
    ]);
    expect(named("Copy to")).toBeUndefined();
  });

  test("says which machine is not on the hub, and copies nothing to itself", async () => {
    await show("#/copy?from=gone-1&to=edge-9", [edge(), setUp("edge-9")]);

    expect(said()).toContain(
      "This hub has no machine called gone-1. Pick another."
    );

    await show("#/copy?from=edge-7&to=EDGE-7", [edge(), setUp("edge-9")]);

    expect(said()).toContain("edge-9 lacks 10 things that edge-7 has.");
  });

  test("starts nothing by itself, however the page is opened", async () => {
    await open(setUp(fresh()));
    await leave();

    expect(asks).toEqual([]);
    expect(copyingStore.getCopyings().get(`build-${nth}`)).toBeUndefined();
  });
});

describe("What is left for you", () => {
  const accounts = [
    signedOut("claudeAgent", "Claude", { home: "default" }),
    signedOut("claudeAgent_2", "Work"),
    signedOut("codex_1", "Night shift", { driver: "codex" }),
  ];

  test("lists each account not signed in with its command, and counts them down as they are", async () => {
    const name = fresh();
    await open(edge({ accounts, name }));

    expect(said()).toContain(
      "Nothing left to copy. 3 accounts wait for you to sign in."
    );
    expect(said()).toContain("0 of 3 signed in");
    expect(rowsUnder("Left for you")).toEqual([
      "ClaudeNot signed inclaude auth login",
      "WorkNot signed inCLAUDE_CONFIG_DIR=~/.agent-accounts/claudeAgent_2 claude auth login",
      "Night shiftNot signed inCODEX_HOME=~/.agent-accounts/codex_1 codex login --device-auth",
    ]);

    await open(
      edge({
        accounts: accounts.map((each) => ({
          ...each,
          signedIn: each.id === "claudeAgent_2",
        })),
        name,
      })
    );

    expect(said()).toContain("1 of 3 signed in");
    expect(rowsUnder("Left for you")[1]).toStartWith("WorkSigned in");
  });

  test("leads to the machine's T3 Code, which signs in too", async () => {
    await open(edge({ accounts, name: fresh() }));

    const link = [...(main()?.querySelectorAll("a") ?? [])].find(
      ({ textContent }) => textContent === "its T3 Code"
    );

    expect(link?.getAttribute("href")).toBe("https://t3.example.com");
  });

  test("names no command when T3 Code is the only way in", async () => {
    const editor = signedOut("cursor_1", "Editor", { driver: "cursor" });

    await open(edge({ accounts: [editor], name: fresh() }));

    expect(rowsUnder("Left for you")).toEqual([
      "EditorNot signed inSign in to it in T3 Code.",
    ]);
    expect(said()).toContain("open Settings, then Providers.");
    expect(said()).not.toContain("in a terminal");
  });

  test("is not there when every account is signed in", async () => {
    await open(edge({ name: fresh() }));

    expect(sections()).not.toContain("Left for you");
    expect(named("See what is left")).toBeUndefined();
  });
});
