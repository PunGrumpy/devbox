import { describe, expect, test } from "bun:test";

import { ROOT_OPS } from "@/lib/host";
import type { Host, Machine, Run } from "@/lib/machines";
import type { Role } from "@/lib/roles";

import { databaseMachine } from "./support/databases";
import { livePage } from "./support/live-page";
import { machine } from "./support/machine";
import { settle, step } from "./support/step";

// WARNING: a busy machine reads a late file slower than a test waits.
await import("@/components/market-page");

const { leave, show } = livePage(1280);

const RUN = {
  endedAt: "2026-12-02T09:01:00Z",
  id: "1-update",
  startedAt: "2026-12-02T09:00:00Z",
  status: "ok",
  tail: ["Linking the shell files", "Done"],
  what: "update",
} satisfies Run;

const HOST: Host = {
  disks: [],
  ops: [...ROOT_OPS],
  ports: [],
  processes: [],
  receivedAt: "2026-12-02T09:59:30Z",
  root: true,
  swap: null,
  updates: null,
  services: ["devbox.service", "caddy.service"].map((unit) => ({
    active: "active",
    description: "",
    restarts: 0,
    since: null,
    sub: "running",
    unit,
  })),
};

const text = () => document.querySelector("main")?.textContent ?? "";

const names = () =>
  [...document.querySelectorAll("main button, main a")].map(
    (each) => each.getAttribute("aria-label") ?? each.textContent
  );

const CHOSEN = {
  agents: ["claude"],
  apps: ["t3"],
  skills: [],
  tools: ["go"],
} satisfies Machine["chosen"];

const shown = async (address: string, role: Role) => {
  await leave();
  await show(
    address,
    [machine("edge-7", { chosen: CHOSEN, host: HOST, runs: [RUN] })],
    [],
    "signed-in",
    role
  );
};

const TAKES_OWNER = "takes the role of owner, and yours is member.";

describe("a page that makes something", () => {
  test.each([
    ["#/projects/new", "Setting up a project"],
    ["#/databases/new", "Making a database"],
    ["#/new", "Adding a machine"],
  ])(
    "at %s says why a member may not, and shows no form",
    async (address, what) => {
      await shown(address, "member");

      expect(text()).toContain(`${what} ${TAKES_OWNER}`);
      expect(document.querySelector("main form, main input")).toBeNull();

      await shown(address, "owner");

      expect(text()).not.toContain("takes the role of");
    }
  );

  test.each([
    ["viewer", false],
    ["member", false],
    ["owner", true],
  ] as const)("is led to for a %s: %p", async (role, isLed) => {
    await shown("#/projects", role);

    expect(names().includes("Set one up")).toBe(isLed);
    expect(names().includes("New")).toBe(isLed);
  });

  test.each([
    ["#/databases", "Make one"],
    ["#/databases/edge-7/gone", "bring it back from a dump"],
  ])("is led to from %s for an owner alone", async (address, link) => {
    await leave();
    await show(
      address,
      [databaseMachine("edge-7", [])],
      [],
      "signed-in",
      "member"
    );
    expect(names()).not.toContain(link);

    await leave();
    await show(
      address,
      [databaseMachine("edge-7", [])],
      [],
      "signed-in",
      "owner"
    );
    expect(names()).toContain(link);
  });

  test("has no way in on a hub without machines but for an owner", async () => {
    await leave();
    await show("#/", [], [], "signed-in", "viewer");

    expect(text()).toContain("Once an owner of this hub adds one");
    expect(names()).not.toContain("New machine");
  });
});

describe("a machine's page", () => {
  test("lets a viewer read no journal and restart nothing, and says which role does", async () => {
    await shown("#/machines/edge-7/logs", "viewer");
    expect(text()).toContain(
      "Reading a journal takes the role of member, and yours is viewer."
    );

    await shown("#/machines/edge-7/services", "viewer");
    expect(text()).toContain(
      "Restarting a service and reading a journal take the role of member"
    );
    expect(names()).not.toContain("Restart caddy.service");
  });

  test.each(["devbox.service", "t3code.service", "user@1000.service"])(
    "keeps the journal of %s from a member, since T3 Code's pairing link is in it",
    async (unit) => {
      await shown(`#/machines/edge-7/logs?unit=${unit}`, "member");
      expect(text()).toContain(`Reading the journal of ${unit} ${TAKES_OWNER}`);
      expect(names()).not.toContain("Read again");

      await shown(`#/machines/edge-7/logs?unit=${unit}`, "owner");
      expect(text()).not.toContain("takes the role of");
    }
  );

  test("lets a member read any other journal", async () => {
    await shown("#/machines/edge-7/logs?unit=caddy.service", "member");

    expect(text()).not.toContain("Reading the journal");
  });

  test("lets an owner alone change what it has", async () => {
    await shown("#/machines/edge-7/users", "member");
    expect(text()).toContain(`Changing what edge-7 has ${TAKES_OWNER}`);

    await shown("#/machines/edge-7/users", "owner");
    expect(text()).not.toContain(TAKES_OWNER);

    await shown("#/machines/edge-7/services", "member");
    expect(text()).toContain(
      "T3 Code is not on edge-7. An owner can install it."
    );
  });

  test("offers no reboot, update or removal below an owner", async () => {
    await shown("#/machines/edge-7", "member");
    expect(names()).not.toContain("More actions for edge-7");

    await shown("#/machines/edge-7", "owner");
    expect(names()).toContain("More actions for edge-7");
  });
});

describe("a run's log", () => {
  test("is its last reported lines alone to a viewer", async () => {
    await shown("#/activity", "viewer");
    await step(() => {
      document
        .querySelector<HTMLElement>("main [data-line] [aria-expanded=false]")
        ?.click();
    });

    expect(text()).toContain("Linking the shell files");
    expect(text()).toContain(
      "Reading the whole log takes the role of member, and yours is viewer."
    );
  });
});

describe("the hub's Cloudflare login", () => {
  test("has a form for an owner alone", async () => {
    await shown("#/marketplace/cloudflare", "member");
    await settle();
    expect(text()).toContain(`Connecting Cloudflare ${TAKES_OWNER}`);
    expect(names()).not.toContain("Connect Cloudflare");

    await shown("#/marketplace/cloudflare", "owner");
    expect(names()).toContain("Connect Cloudflare");
  });
});
