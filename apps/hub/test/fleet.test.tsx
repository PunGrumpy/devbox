import { describe, expect, test } from "bun:test";

import { usagePreference } from "@/lib/view";

import { livePage } from "./support/live-page";
import { machine } from "./support/machine";
import { step } from "./support/step";

const { show } = livePage(1280);

const offline = (count: number) =>
  Array.from({ length: count }, (_, at) =>
    machine(`lab-${at + 1}`, { state: "offline" })
  );

const waiting = machine("edge-7", {
  rex: {
    dnsName: null,
    sessions: [
      {
        id: "s1",
        label: "api",
        programs: [{ app: "claude", name: "claude", status: "blocked" }],
      },
    ],
    startedAt: "2026-12-02T08:00:00Z",
    version: "0.1.0",
  },
});

const hoursAgo = (hours: number) =>
  new Date(Date.now() - hours * 3_600_000).toISOString();

const home = () => document.querySelector("main");

const text = () => home()?.textContent ?? "";

const listOf = (title: string) =>
  [...(home()?.querySelectorAll("section") ?? [])].find(
    (section) =>
      section.querySelector("h2")?.textContent.startsWith(title) === true
  );

const cards = () => [
  ...(listOf("Machines")?.querySelectorAll<HTMLElement>("li") ?? []),
];

const tiles = () =>
  cards().map((card) => card.querySelector("h3")?.textContent);

const cardOf = (name: string) =>
  cards().find((card) => card.querySelector("h3")?.textContent === name)
    ?.textContent ?? "";

const GB = 1024 ** 3;

const on = () => document.activeElement?.closest("li")?.textContent ?? "";

const type = async (key: string) => {
  await step(() => {
    document.activeElement?.dispatchEvent(
      new KeyboardEvent("keydown", { bubbles: true, key })
    );
  });
};

const links = () =>
  [...(home()?.querySelectorAll("a") ?? [])].map((link) => [
    link.textContent,
    link.getAttribute("href"),
  ]);

const press = async (name: string) => {
  const button = [...(home()?.querySelectorAll("button") ?? [])].find(
    ({ textContent }) => textContent?.startsWith(name)
  );

  if (button === undefined) {
    throw new Error(`no button says ${name}`);
  }

  await step(() => {
    button.click();
  });
};

describe("Home", () => {
  test("keeps Tailscale peers reachable without counting them as reporting machines", async () => {
    const peer = machine("desk", {
      kind: "windows",
      spoke: null,
      state: "offline",
      tailscale: {
        dns: "desk.tail1234.ts.net",
        ip: "tailscale-ip-21",
        lastSeen: null,
        online: false,
        os: "windows",
      },
    });

    await show("#/", [
      peer,
      machine("desk-wsl", { kind: "wsl" }),
      { ...peer, lastHeard: hoursAgo(1), name: "remembered" },
    ]);

    expect(tiles()).toEqual(["remembered", "desk-wsl"]);
    expect(text()).toContain("1 of 2 online");
    expect(text()).toContain("Tailscale only");
    expect(links().map(([, href]) => href)).toContain("#/machines/desk");
    expect(
      document.querySelector('aside a[href="#/machines/desk"]')
    ).toBeNull();
  });

  test("says how many machines are online and how many things need a look", async () => {
    const twice = { ...waiting, spoke: "untrusted" } as const;

    await show("#/", [machine("build-2"), twice, ...offline(1)]);
    expect(text()).toContain("and 1 more");

    expect(text()).toContain("2 of 3 online");
    expect(text()).toMatch(/Needs a look\s*3/u);
  });

  test("gives every machine a card, those that need a look before the rest", async () => {
    await show("#/", [machine("build-2"), waiting]);

    expect(tiles()).toEqual(["edge-7", "build-2"]);
  });

  test("says that nothing needs a look, in its list and on the card of a machine that did nothing lately", async () => {
    await show("#/", [machine("build-2")]);

    expect(listOf("Needs a look")?.textContent).toBe(
      "Needs a look0Nothing needs a look."
    );
    expect(cardOf("build-2")).toContain("Nothing needs a look.");
  });

  test("a card says how full its machine is", async () => {
    await show("#/", [
      machine("build-2", {
        vitals: {
          cores: 8,
          cpu: 63,
          disk: { total: 100 * GB, used: 96 * GB },
          load: 0.4,
          memory: { total: 30 * GB, used: 9 * GB },
          network: { received: 0, sent: 0 },
        },
      }),
    ]);

    expect(cardOf("build-2")).toMatch(/CPU 63%.*Memory 30%.*Disk 96%, high/u);
  });

  test("a card says what its machine did last and when, where nothing needs a look", async () => {
    await show("#/", [
      machine("build-2", {
        runs: [
          {
            endedAt: hoursAgo(2),
            id: "1",
            startedAt: hoursAgo(2),
            status: "ok",
            tail: [],
            what: "update",
          },
        ],
      }),
    ]);

    expect(cardOf("build-2")).toContain("Updated devbox · 2h ago");
  });

  test("J and K go from what needs a look to the machines and back", async () => {
    await show("#/", [machine("build-2"), waiting]);

    await type("j");
    expect(on()).toContain("is waiting for you");
    await type("j");
    expect(on()).toBe(cardOf("edge-7"));
    await type("j");
    expect(on()).toBe(cardOf("build-2"));
    await type("k");
    expect(on()).toBe(cardOf("edge-7"));
  });

  test("a card opens its machine, and its sentence where the matter is dealt with", async () => {
    await show("#/", [waiting]);

    expect(links()).toContainEqual(["edge-7", "#/machines/edge-7"]);
    expect(links().map(([, href]) => href)).toContain(
      "#/agents?machine=edge-7"
    );
  });

  test("an offline machine's card says how long it has been offline once, though its outage and Tailscale differ", async () => {
    await show(
      "#/",
      [
        machine("lab-1", {
          state: "offline",
          tailscale: {
            dns: "lab-1.tail1234.ts.net",
            ip: "tailscale-ip-21",
            lastSeen: hoursAgo(4),
            online: false,
            os: "linux",
          },
        }),
      ],
      [{ machine: "lab-1", since: hoursAgo(3), until: null }]
    );

    expect(cardOf("lab-1")).toContain("Offline for 4h.");
    expect(cardOf("lab-1").split("4h")).toHaveLength(2);
    expect(text()).not.toContain("3h");
  });

  test("keeps the offline machines under those that answer and need a look", async () => {
    await show("#/", [machine("build-2"), waiting, ...offline(1)]);

    expect(tiles()).toEqual(["edge-7", "lab-1", "build-2"]);
  });

  test("shows twelve machines until asked for all of them", async () => {
    await show("#/", offline(14));
    expect(tiles()).toHaveLength(12);

    await press("Show all 14");
    expect(tiles()).toHaveLength(14);
    expect(document.activeElement?.textContent).toBe(tiles()[12]);

    await press("Show fewer");
    expect(tiles()).toHaveLength(12);
  });

  test("the fullest memory and disk open their machine on the reading they are about", async () => {
    const chosen: string[] = [];

    await show("#/", [
      machine("build-2", {
        vitals: {
          cores: 8,
          cpu: 63,
          disk: { total: 100 * GB, used: 96 * GB },
          load: 0.4,
          memory: { total: 30 * GB, used: 9 * GB },
          network: { received: 0, sent: 0 },
        },
      }),
    ]);

    for (const label of ["Fullest disk", "Fullest memory"]) {
      const link = [...(home()?.querySelectorAll("a") ?? [])].find(
        ({ textContent }) => textContent === label
      );

      expect(link?.getAttribute("href")).toBe("#/machines/build-2");
      link?.click();
      chosen.push(usagePreference.get());
    }

    expect(chosen).toEqual(["disk", "memory"]);
  });

  test("offers the way to add a machine to a hub with none", async () => {
    await show("#/", []);

    expect(text()).not.toContain("online");
    expect(text()).toMatch(
      /No machines yet\. Add one, and its agents, apps and runs show here\.\s*New machine/u
    );
  });
});

const applied = (id: string, status: string) => ({
  endedAt: hoursAgo(2),
  startedAt: hoursAgo(2),
  tail: [],
  what: "apply",
  id,
  status,
});

const sectionOf = (title: string) =>
  [...(home()?.querySelectorAll("section") ?? [])].find(
    (section) => section.querySelector("h2")?.textContent === title
  );

describe("a machine's last runs", () => {
  test("say that one failed beside its name, which may be cut short", async () => {
    await show("#/machines/build-2", [
      machine("build-2", {
        runs: [applied("1", "ok"), applied("2", "failed")],
      }),
    ]);

    const rows = [...(sectionOf("Last runs")?.querySelectorAll("li") ?? [])];
    const name = "Changed agents, apps, tools and skills";

    expect(rows.map(({ textContent }) => textContent)).toEqual([
      `${name}Failed2h ago`,
      `${name}2h ago`,
    ]);
    expect(rows[0]?.querySelector("[data-clipped]")?.textContent).toBe(name);
  });
});
