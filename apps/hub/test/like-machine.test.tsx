import { afterEach, describe, expect, test } from "bun:test";

import { z } from "zod";

import type { Machine } from "@/lib/machines";

import { account, edge, setUp } from "./support/copying";
import type { Asked } from "./support/live-page";
import { livePage } from "./support/live-page";
import { machine } from "./support/machine";
import { settle, step } from "./support/step";
import { typeIn } from "./support/type-in";

const askSchema = z.object({
  accounts: z.array(z.object({ id: z.string() })),
  agents: z.array(z.string()),
  restart: z.boolean(),
});

const asks: z.infer<typeof askSchema>[] = [];
const RUN = "20261202-101500-0a1b";

const answers = async (path: string, { body }: Asked) => {
  await Promise.resolve();

  if (path.endsWith("/log")) {
    return {
      body: JSON.stringify({
        code: 0,
        endedAt: "2026-12-02T10:16:00Z",
        from: 0,
        lines: ["Done"],
        live: null,
        more: false,
        next: 10,
        status: "ok",
      }),
      status: 200,
    };
  }

  if (!path.endsWith("/copy")) {
    return null;
  }

  asks.push(askSchema.parse(JSON.parse(body)));

  return { body: JSON.stringify({ asked: true, run: RUN }), status: 202 };
};

const { leave, show } = livePage(1440, 900, answers);

afterEach(async () => {
  await leave();
  asks.length = 0;
});

const main = () => document.querySelector("main");
const said = () => main()?.textContent ?? "";
const buttons = () => [...(main()?.querySelectorAll("button") ?? [])];

const press = async (name: string) => {
  const target = buttons().find((each) =>
    (each.getAttribute("aria-label") ?? each.textContent).startsWith(name)
  );

  if (target === undefined) {
    throw new Error(`no button says ${name}`);
  }

  await step(() => {
    target.click();
  });
  await settle();
};

const see = async (...machines: readonly Machine[]) => {
  await show("#/new/code", machines);
  await settle();
};

const command = () => main()?.querySelector("pre")?.textContent ?? "";

const steps = () =>
  [...(main()?.querySelectorAll("form > div > ol > li") ?? [])].map(
    (each) => each.querySelector("h3")?.textContent
  );

const chosen = () =>
  buttons()
    .filter(
      (each) =>
        each.closest("fieldset")?.querySelector("legend") !== null &&
        each.getAttribute("aria-pressed") === "true"
    )
    .map(({ textContent }) => textContent);

const nameIt = async (name: string) => {
  await step(() => {
    typeIn(
      main()?.querySelector<HTMLInputElement>('input[placeholder="edge-7"]') ??
        null,
      name
    );
  });
};

const T3OS = {
  id: "ubuntu",
  name: "Ubuntu",
  t3os: "0.0.8",
  version: "26.04",
};

describe("A machine like one you have", () => {
  test("is not asked about where no machine said what it has", async () => {
    await see(machine("edge-7"));

    expect(steps()).toEqual([
      "Run this on the machine",
      "It connects to this hub",
    ]);
  });

  test("starts with nothing, and offers first each machine that said what it has", async () => {
    await see(edge(), machine("edge-8"));

    expect(steps()).toEqual([
      "Start from one you have",
      "Run this on the machine",
      "It connects to this hub",
    ]);
    expect(said()).toContain("edge-7Ubuntu 26.04, 3 accounts, 2 skills");
    expect(said()).not.toContain("edge-8");
    expect(chosen()).toEqual(["Start with nothingdevbox alone"]);
    expect(
      [
        ...(main()?.querySelectorAll(
          "form > div > ol > li:first-child button"
        ) ?? []),
      ].map(({ textContent }) => textContent)
    ).toEqual([
      "edge-7Ubuntu 26.04, 3 accounts, 2 skills",
      "Start with nothingdevbox alone",
    ]);

    await nameIt("build-2");

    expect(command()).toContain(
      "--agents none --apps none --tools none --skills none "
    );
  });

  test("fills what the command installs, which a person still changes and Reset brings back", async () => {
    await see(edge());
    await press("edge-7");
    await nameIt("build-2");

    expect(command()).toContain("--apps t3,herdr");
    expect(command()).toContain(
      "--skills acme/skills,vercel/turborepo@turborepo"
    );
    expect(said()).toContain(
      "2 accounts of edge-7 come too, once the new machine has joined with T3 Code on it."
    );

    await press("Take Codex out");

    expect(command()).toContain("--agents claude ");
    expect(said()).toContain("1 account of edge-7 comes too");
    expect(chosen()[0]).toStartWith("edge-7");

    await press("Reset to edge-7");

    expect(command()).toContain("--agents claude,codex");

    await press("Start with nothing");

    expect(command()).not.toContain("--apps t3");
    expect(said()).not.toContain("of edge-7 come");
  });

  test("says what t3os needs, only where the one picked runs it", async () => {
    await see(edge({ os: T3OS }), edge({ name: "edge-8" }));

    expect(said()).not.toContain("t3os");

    await press("edge-7");

    expect(said()).toContain(
      "edge-7 runs t3os, which devbox never installs. To have it too, run its own installer on the new machine first. It erases the whole disk."
    );

    await press("edge-8");

    expect(said()).not.toContain("t3os");
  });

  test("asks for the accounts once, when the machine has joined with T3 Code on it, and leads to what is left", async () => {
    await see(edge());
    await press("edge-7");
    await nameIt("build-2");
    await press("Copy command");

    const lists = {
      agents: ["claude", "codex"],
      apps: ["t3", "herdr"],
      tools: ["node", "go"],
    } as const;

    await see(edge(), setUp("build-2", lists, { settingUp: true, t3: null }));

    expect(said()).toContain("build-2 is connected");
    expect(said()).toContain(
      "2 accounts of edge-7 come next, once T3 Code runs there. Keep this open."
    );
    expect(asks).toEqual([]);

    await see(edge(), setUp("build-2", lists));
    await see(edge(), setUp("build-2", lists));

    expect(asks).toEqual([
      {
        accounts: [{ id: "claudeAgent_2" }, { id: "codex_1" }],
        agents: [],
        restart: false,
      },
    ]);

    await see(
      edge(),
      setUp("build-2", lists, {
        accounts: [
          account("claudeAgent_2", "Work", { signedIn: false }),
          account("codex_1", "Night shift", {
            driver: "codex",
            signedIn: false,
          }),
        ],
      })
    );

    expect(said()).toContain(
      "2 accounts of edge-7 added. Now sign in to each one there."
    );

    const link = [...(main()?.querySelectorAll("a") ?? [])].find(
      ({ textContent }) => textContent === "See what is left"
    );

    expect(link?.getAttribute("href")).toBe("#/agents?machine=build-2");
  });

  test("asks a machine that was on the hub already for nothing", async () => {
    const there = setUp("build-2", { agents: ["claude"], apps: ["t3"] });

    await see(edge(), there);
    await press("edge-7");
    await nameIt("build-2");
    await press("Copy command");
    await see(edge(), there);

    expect(said()).toContain(
      "A machine named build-2 is connected to this hub already"
    );
    expect(asks).toEqual([]);
  });

  test("keeps its steps as they were when the new machine joins and says what it has", async () => {
    await see(machine("edge-7"));

    await nameIt("build-2");

    const before = steps();
    const fields = main()?.querySelectorAll("fieldset").length;

    await press("Copy command");
    await see(machine("edge-7"), setUp("build-2", { agents: ["claude"] }));

    expect(said()).toContain("build-2 is connected");
    expect(steps()).toEqual(before);
    expect(main()?.querySelectorAll("fieldset")).toHaveLength(fields ?? 0);
  });

  test("offers no machine to start from that is only now joining", async () => {
    await see(edge());
    await press("edge-7");
    await nameIt("build-2");
    await press("Copy command");
    await see(edge(), setUp("build-2", { agents: ["claude"] }));

    expect(buttons().map(({ textContent }) => textContent)).not.toContain(
      "build-2"
    );
    expect(chosen()[0]).toStartWith("edge-7");
  });

  test("promises no accounts to one that takes the name of the first", async () => {
    const gone = edge({ state: "offline", spoke: null });

    await see(gone);
    await press("edge-7");
    await nameIt("EDGE-7");

    expect(said()).toContain(
      "By the name edge-7 the new machine takes the place of the first on this hub, and none of its accounts come. Another name keeps both, and brings them."
    );
    expect(said()).not.toContain("come too");

    await press("Copy command");

    expect(chosen()[0]).toStartWith("edge-7");

    await see(edge({ accounts: [] }));

    expect(said()).toContain("EDGE-7 is connected");
    expect(chosen()[0]).toStartWith("edge-7");
    expect(said()).not.toContain("Over SSH");
    expect(said()).not.toContain("See what is left");
    expect(asks).toEqual([]);
  });
});
