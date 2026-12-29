import "@/components/add-dialog";
import "@/components/market-page";
import { afterEach, describe, expect, test } from "bun:test";

import type { Machine } from "@/lib/machines";
import type { Role } from "@/lib/roles";

import { setUp } from "./support/copying";
import type { Asked } from "./support/live-page";
import { livePage } from "./support/live-page";
import { settle, step } from "./support/step";

const HTTP_ACCEPTED = 202;
const HTTP_CONFLICT = 409;
const HTTP_FORBIDDEN = 403;

const RUN = "20261202-101500-0a1b";

const FULL = [
  "Installing Devin",
  "Error: could not install devin: no space left on device",
];

interface Log {
  readonly code: number;
  readonly lines: readonly string[];
}

const DONE: Log = { code: 0, lines: ["Installing Devin", "Done"] };

let asks: { act: string; body: unknown; to: string }[] = [];
let log: Log | null = DONE;
let refusal: string | null = null;
let held: Promise<null> | null = null;

const logAnswer = () =>
  log === null
    ? {
        body: JSON.stringify({ error: "This takes the role of member." }),
        status: HTTP_FORBIDDEN,
      }
    : {
        body: JSON.stringify({
          ...log,
          endedAt: "2026-12-02T10:16:00Z",
          from: 0,
          live: null,
          more: false,
          next: 100,
          status: log.code === 0 ? "ok" : "failed",
        }),
        status: 200,
      };

const answers = async (path: string, { body, method }: Asked) => {
  await Promise.resolve();

  const { act, to } =
    /^\/api\/machines\/(?<to>[^/]+)\/(?<act>apply|copy|log)$/u.exec(path)
      ?.groups ?? {};

  if (act === "log") {
    await held;

    return logAnswer();
  }

  if (act === undefined || to === undefined || method !== "POST") {
    return null;
  }

  asks.push({ act, to, body: JSON.parse(body) });

  return refusal === null
    ? {
        body: JSON.stringify({ asked: true, run: RUN }),
        status: HTTP_ACCEPTED,
      }
    : { body: JSON.stringify({ error: refusal }), status: HTTP_CONFLICT };
};

const { show } = livePage(1440, 900, answers);

let nth = 0;

const fresh = () => {
  nth += 1;

  return `build-${nth}`;
};

afterEach(() => {
  asks = [];
  log = DONE;
  refusal = null;
  held = null;
});

const main = () => document.querySelector("main");
const dialog = () => document.querySelector("dialog.add");
const said = (within: Element | null) => within?.textContent ?? "";

const named = (within: ParentNode | null, name: string) =>
  [...(within?.querySelectorAll("button, [role=menuitem]") ?? [])].find(
    (each) => (each.getAttribute("aria-label") ?? each.textContent) === name
  );

const press = async (within: ParentNode | null, name: string) => {
  const target = named(within, name);

  if (!(target instanceof HTMLElement)) {
    throw new TypeError(`no button says ${name}`);
  }

  await step(() => {
    target.focus();
    target.click();
  });
  await settle();
};

const at = async (
  address: string,
  machines: readonly Machine[],
  role: Role = "owner"
) => {
  await show(address, machines, [], "signed-in", role);
  await settle();
};

const LISTS = { agents: ["claude"], apps: ["t3"], tools: ["node"] } as const;

const having = (name: string, over: Partial<Machine> = {}) =>
  setUp(
    name,
    {
      agents: [...LISTS.agents],
      apps: [...LISTS.apps],
      tools: [...LISTS.tools],
    },
    over
  );

const withDevin = (name: string, over: Partial<Machine> = {}) =>
  setUp(
    name,
    {
      agents: [...LISTS.agents, "devin"],
      apps: [...LISTS.apps],
      tools: [...LISTS.tools],
    },
    over
  );

const ran = (what: "apply" | "copy") => ({
  runs: [
    {
      endedAt: "2026-12-02T10:16:00Z",
      id: RUN,
      startedAt: "2026-12-02T10:15:00Z",
      status: "ok",
      tail: [],
      what,
    },
  ],
});

const NOTHING_ELSE = {
  accounts: [],
  agents: [],
  apps: [],
  skills: [],
  tools: [],
};

describe("adding an agent, an app or a tool", () => {
  test("asks for it alone, on the machine picked, and says that it is there", async () => {
    const name = fresh();

    await at("#/marketplace/go", [having(name)]);
    await press(main(), "Install Go");

    expect(said(dialog())).toContain(
      `${name} runs devbox up with Go added to what it has. Nothing comes off.`
    );

    await press(dialog(), `Install on ${name}`);

    expect(asks).toEqual([
      {
        act: "copy",
        body: { ...NOTHING_ELSE, restart: false, tools: ["go"] },
        to: name,
      },
    ]);

    await at("#/marketplace/go", [
      setUp(name, { tools: ["node", "go"] }, ran("copy")),
    ]);

    expect(said(dialog())).toContain(`${name}Installed`);
    expect(said(dialog())).toContain("Every machine has Go.");
  });

  test("asks for a machine until one was picked, and not once it has what was asked", async () => {
    const name = fresh();
    const other = fresh();
    const pick = "Pick a machine first.";

    await at("#/marketplace/go", [having(name), having(other)]);
    await press(main(), "Install Go");

    expect(said(dialog())).not.toContain(pick);

    await press(dialog(), name);

    expect(said(dialog())).toContain(pick);

    await press(dialog(), name);
    await press(dialog(), `Install on ${name}`);
    await at("#/marketplace/go", [
      setUp(name, { tools: ["node", "go"] }, ran("copy")),
      having(other),
    ]);

    expect(said(dialog())).toContain(`${name}Installed`);
    expect(said(dialog())).not.toContain(pick);
  });

  test("tells of a restart of T3 Code before the press that agrees to it", async () => {
    const name = fresh();

    await at("#/marketplace/devin", [having(name)]);
    await press(main(), "Install Devin");

    expect(said(dialog())).toContain(
      `T3 Code restarts on ${name}, which ends the agent sessions open in it.`
    );

    await press(dialog(), `Install on ${name}`);

    expect(asks.map(({ body }) => body)).toEqual([
      { ...NOTHING_ELSE, agents: ["devin"], restart: true },
    ]);
  });

  test("goes on when the dialog closes, and the entry's page says so", async () => {
    const name = fresh();

    const { promise, resolve } = Promise.withResolvers<null>();

    held = promise;
    await at("#/marketplace/devin", [having(name)]);
    await press(main(), "Install Devin");
    await press(dialog(), `Install on ${name}`);

    expect(said(dialog())).toContain(
      "You can close this. It goes on by itself."
    );

    await press(dialog(), "Close");

    expect(dialog()).toBeNull();
    expect(document.activeElement?.id).toBe("content");
    expect(said(main())).toContain("Your machines");
    expect(said(main())).toContain("Starting…");
    expect(named(main(), "Install Devin")).toBeUndefined();

    resolve(null);
    await settle();
    await at("#/marketplace/devin", [withDevin(name, ran("copy"))]);

    expect(said(main())).toContain(`On ${name}.`);
    expect(said(main())).toContain(`${name}Installed`);
    expect(asks).toHaveLength(1);
  });

  test("says why it stopped, and asks for it once more at a press", async () => {
    const name = fresh();

    log = { code: 1, lines: FULL };
    await at("#/marketplace/devin", [having(name)]);
    await press(main(), "Install Devin");
    await press(dialog(), `Install on ${name}`);

    expect(said(dialog())).toContain(
      "Could not install devin: no space left on device. What it added stays."
    );

    await press(dialog(), "Close");

    expect(said(main())).toContain("no space left on device");

    log = DONE;
    await press(main(), `Try again on ${name}`);

    expect(asks.map(({ act }) => act)).toEqual(["copy", "copy"]);
    expect(said(main())).not.toContain("no space left on device");
  });

  test("says what the machine answered when it refuses, and offers it again", async () => {
    const name = fresh();

    refusal = `${name} is busy with another run.`;
    await at("#/marketplace/devin", [having(name)]);
    await press(main(), "Install Devin");
    await press(dialog(), `Install on ${name}`);

    expect(said(dialog())).toContain(refusal);
    expect(named(dialog(), `Try again on ${name}`)).toBeDefined();
  });

  test("lets go of a run whose log the person may no longer read, and shows what the machine reports", async () => {
    const name = fresh();

    log = null;
    await at("#/marketplace/devin", [having(name)]);
    await press(main(), "Install Devin");
    await press(dialog(), `Install on ${name}`);
    await press(dialog(), "Close");
    await at("#/marketplace/devin", [withDevin(name)]);

    expect(said(main())).toContain(`On ${name}.`);
    expect(said(main())).not.toContain("Starting");
  });

  test("shows a machine that cannot take it with the reason, and never offers it", async () => {
    const name = fresh();

    await at("#/marketplace/devin", [
      having(name),
      having("away-1", { state: "offline" }),
      having("shy-1", { spoke: "untrusted" }),
      withDevin("has-1"),
    ]);
    await press(main(), `Install on ${name}`);

    expect(
      [...(dialog()?.querySelectorAll("[aria-pressed]") ?? [])].map(said)
    ).toEqual([name]);
    expect(said(dialog())).toContain(
      "away-1Offline. It can take this once it answers again."
    );
    expect(said(dialog())).toContain(
      "shy-1It does not trust this hub yet, so the hub cannot ask."
    );
    expect(said(dialog())).toContain("has-1Has it already");
  });

  test("closes when the person goes to another page", async () => {
    const name = fresh();

    await at("#/marketplace/devin", [having(name)]);
    await press(main(), "Install Devin");
    expect(dialog()).not.toBeNull();

    await at("#/marketplace", [having(name)]);
    expect(dialog()).toBeNull();
  });
});

describe("the machines on an entry's page", () => {
  const NAMES = Array.from({ length: 14 }, (_, before) => `rack-${before + 1}`);

  const listed = () =>
    [...(main()?.querySelectorAll("a") ?? [])].flatMap((link) =>
      NAMES.includes(said(link)) ? [said(link)] : []
    );

  test("are a dozen at first, the ones that never said what they have last, and all at a press", async () => {
    const silent = having("rack-1", { chosen: null });
    const told = NAMES.slice(1).map((name) => withDevin(name));

    await at("#/marketplace/devin", [silent, ...told]);

    expect(listed()).toEqual(NAMES.slice(1, 13));

    await press(main(), "Show all 14");

    expect(listed()).toEqual([...NAMES.slice(1), "rack-1"]);
    expect(document.activeElement?.textContent).toBe(NAMES[13]);

    await press(main(), "Show fewer");

    expect(listed()).toEqual(NAMES.slice(1, 13));
  });

  test("have the one that was asked among them, however far down it stands", async () => {
    await at(
      "#/marketplace/devin",
      NAMES.map((name) => having(name))
    );
    await press(main(), "Install Devin");
    await press(dialog(), "rack-1");
    await press(dialog(), "rack-14");
    await press(dialog(), "Install on rack-14");
    await press(dialog(), "Close");

    expect(listed()).toEqual([...NAMES.slice(0, 12), "rack-14"]);
  });

  test("say why the hub cannot mend what one of them lacks", async () => {
    const chose = { apps: [], agents: ["claude" as const, "devin" as const] };
    const name = fresh();

    await at("#/marketplace/devin", [
      {
        ...setUp(name, chose),
        installed: { agents: ["claude"], tools: [] },
        spoke: "untrusted",
      },
    ]);

    expect(said(main())).toContain(
      `${name} chose it, and does not have it. It does not trust this hub yet, so the hub cannot ask.`
    );
    expect(named(main(), `Try again on ${name}`)).toBeUndefined();
  });
});

describe("an app that does not run", () => {
  test("starts by the list the machine has, and is not taken off by a second try", async () => {
    const name = fresh();
    const lists = { apps: ["capy"], agents: ["claude"], tools: ["node"] };

    log = { code: 1, lines: FULL };
    await at("#/marketplace/capy", [
      setUp(
        name,
        { apps: ["capy"], agents: ["claude"], tools: ["node"] },
        { apps: [{ id: "capy", running: false, version: null }] }
      ),
    ]);

    expect(said(main())).toContain("It is installed, and does not run.");

    await press(main(), `Start it on ${name}`);
    await press(main(), `Try again on ${name}`);

    expect(asks).toEqual(
      [name, name].map((to) => ({
        act: "apply",
        body: { ...lists, skills: [] },
        to,
      }))
    );
  });
});

describe("taking one off a machine", () => {
  test("asks first, sends the machine's list without it, and says how it goes", async () => {
    const name = fresh();

    const { promise, resolve } = Promise.withResolvers<null>();

    held = promise;
    await at("#/marketplace/devin", [withDevin(name)]);
    await press(main(), `More actions for ${name}`);
    await press(document, "Remove");

    const question = document.querySelector("[role=dialog]");

    expect(said(question)).toContain(`Remove Devin from ${name}?`);
    expect(said(question)).toContain("Its settings and its login stay there.");
    expect(asks).toEqual([]);

    await press(question, "Remove");

    expect(asks).toEqual([
      { act: "apply", body: { ...LISTS, skills: [] }, to: name },
    ]);
    expect(said(main())).toContain("Starting…");

    resolve(null);
    await settle();
    await at("#/marketplace/devin", [having(name, ran("apply"))]);

    expect(said(main())).toContain("Give a machine Cognition’s agent.");
    expect(named(main(), "Install Devin")).toBeDefined();
  });

  test.each(["member", "viewer"] as const)(
    "is nothing a %s is offered",
    async (role) => {
      await at("#/marketplace/devin", [withDevin(fresh())], role);

      expect(said(main())).toContain("Installed");
      expect(main()?.querySelectorAll("button[aria-haspopup]")).toHaveLength(0);
    }
  );
});
