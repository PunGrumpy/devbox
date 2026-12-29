import { describe, expect, test } from "bun:test";

import { exactTime } from "@/lib/activity";
import { enrollCommand, joinCommand } from "@/lib/commands";
import { disksOf } from "@/lib/disks";
import {
  allowedOps,
  BUSIEST,
  canDump,
  canReadJournal,
  canRestart,
  enrollAgain,
  glanceOf,
  isStale,
  nextProcessSort,
  opsWith,
  REPORT_MS,
  restartQuestion,
  sortPorts,
  sortProcesses,
  STALE_AFTER_MS,
  staleNote,
  unmetOps,
  updatesOf,
  updatesQuestion,
  withheldOf,
  withheldSentence,
} from "@/lib/host";
import type { Host, Machine } from "@/lib/machines";

import { machine } from "./support/machine";
import { service } from "./support/reports";

const NOW = Date.parse("2026-12-09T12:00:00.000Z");

const HOST: Host = {
  disks: [
    {
      device: "/dev/vdb1",
      fs: "ext4",
      mount: "/srv",
      total: 200_000_000_000,
      used: 20_000_000_000,
    },
    {
      device: "/dev/vda1",
      fs: "ext4",
      mount: "/",
      total: 100_000_000_000,
      used: 95_000_000_000,
    },
    {
      device: "/dev/vda15",
      fs: "vfat",
      mount: "/boot/efi",
      total: 100_000_000,
      used: 6_000_000,
    },
  ],
  ops: ["restart-unit", "journal", "updates", "reboot"],
  ports: [
    { address: "*", port: 443, process: "caddy", protocol: "tcp" },
    { address: "tailscale-ip-21", port: 5432, process: null, protocol: "tcp" },
    { address: "*", port: 22, process: "sshd", protocol: "tcp" },
    { address: "*", port: 53, process: "resolved", protocol: "udp" },
  ],
  processes: [
    {
      cpu: 2,
      memory: 900_000_000,
      name: "postgres",
      pid: 30,
      user: "postgres",
    },
    { cpu: 40, memory: 100_000_000, name: "node", pid: 20, user: "edge" },
    { cpu: 40, memory: 300_000_000, name: "bun", pid: 10, user: "edge" },
  ],
  receivedAt: "2026-12-09T11:00:00.000Z",
  root: true,
  services: [
    service({
      description: "OpenBSD Secure Shell server",
      unit: "ssh.service",
    }),
    service({ active: "failed", sub: "failed", unit: "nginx.service" }),
    service({ description: "Docker", unit: "docker.service" }),
    service({ active: "failed", sub: "failed", unit: "backup.service" }),
    service({ active: "inactive", sub: "dead", unit: "cups.service" }),
  ],
  swap: { total: 2_000_000_000, used: 500_000_000 },
  updates: {
    checkedAt: "2026-12-09T09:00:00.000Z",
    pending: 12,
    rebootRequired: true,
    security: 3,
  },
};

const MACHINE: Machine = machine("edge-7", { host: HOST, kind: "computer" });

const { ops: _ops, ...HOST_WITHOUT_OPS } = HOST;
const { host: _host, ...NO_HOST } = MACHINE;

describe("a restart the page offers", () => {
  test("is offered for a service that runs, one systemd waits to start again, and one that failed", () => {
    expect(canRestart(service({ unit: "ssh.service" }))).toBe(true);
    expect(
      canRestart(
        service({
          active: "activating",
          sub: "auto-restart",
          unit: "a.service",
        })
      )
    ).toBe(true);
    expect(
      canRestart(
        service({ active: "failed", sub: "failed", unit: "b.service" })
      )
    ).toBe(true);
    expect(
      canRestart(
        service({ active: "failed", sub: "exit-code", unit: "c.service" })
      )
    ).toBe(true);
  });

  test("is not offered for a stopped service, one that ran its command and exited, or one that is starting", () => {
    for (const [active, sub] of [
      ["inactive", "dead"],
      ["active", "exited"],
      ["activating", "start"],
      ["deactivating", "stop"],
      ["reloading", "running"],
    ] as const) {
      expect(canRestart(service({ active, sub, unit: "d.service" }))).toBe(
        false
      );
    }
  });

  test("is never offered for devboxd itself or the unit its security updates run in", () => {
    expect(canRestart(service({ unit: "devboxd.service" }))).toBe(false);
    expect(canRestart(service({ unit: "devbox-updates.service" }))).toBe(false);
  });

  test("is not offered for a name devboxd would refuse", () => {
    expect(canRestart(service({ unit: "-dash.service" }))).toBe(false);
    expect(canRestart(service({ unit: "ssh.socket" }))).toBe(false);
    expect(canRestart(service({ unit: "a b.service" }))).toBe(false);
  });

  test("asks with the unit's and the machine's names, and says a user manager ends every agent session", () => {
    expect(restartQuestion("edge-7", "nginx.service")).toBe(
      "Restart nginx.service on edge-7? Whatever it serves stops for a moment."
    );
    expect(restartQuestion("edge-7", "user@1000.service")).toBe(
      "Restart user@1000.service on edge-7? It stops and starts every user service under it, which ends every agent session T3 Code runs there."
    );
  });
});

describe("a journal the page offers", () => {
  test("is offered for a unit whose name the hub takes, and not for one systemd escapes", () => {
    expect(canReadJournal("ssh.service")).toBe(true);
    expect(canReadJournal("postgresql@16-main.service")).toBe(true);
    expect(
      canReadJournal(String.raw`systemd-fsck@dev-disk-by\x2duuid-1234.service`)
    ).toBe(false);
    expect(canReadJournal("ssh.socket")).toBe(false);
  });
});

describe("the processes table", () => {
  test("opens busiest by CPU, and keeps a tie in pid order", () => {
    expect(
      sortProcesses(HOST.processes, BUSIEST).map(({ name }) => name)
    ).toEqual(["bun", "node", "postgres"]);
  });

  test("sorts by memory, and by name from A, at a press on their headers", () => {
    const byMemory = nextProcessSort(BUSIEST, "memory");

    expect(byMemory).toEqual({ direction: "descending", key: "memory" });
    expect(
      sortProcesses(HOST.processes, byMemory).map(({ name }) => name)
    ).toEqual(["postgres", "bun", "node"]);

    const byName = nextProcessSort(byMemory, "name");

    expect(byName).toEqual({ direction: "ascending", key: "name" });
    expect(
      sortProcesses(HOST.processes, byName).map(({ name }) => name)
    ).toEqual(["bun", "node", "postgres"]);
  });

  test("turns the other way at a second press on the same header", () => {
    expect(nextProcessSort(BUSIEST, "cpu")).toEqual({
      direction: "ascending",
      key: "cpu",
    });
  });
});

describe("what a host shows of its disks, ports and updates", () => {
  test("lists the root disk first, then the others by mount", () => {
    expect(disksOf(HOST).map(({ mount }) => mount)).toEqual([
      "/",
      "/boot/efi",
      "/srv",
    ]);
    expect(disksOf(HOST)[0]?.meter.level).toBe("high");
  });

  test("leaves out a read only filesystem, which is full the moment it is mounted", () => {
    const mounted = {
      ...HOST,
      disks: [
        ...HOST.disks,
        {
          device: "/dev/sr0",
          fs: "iso9660",
          mount: "/media/image",
          total: 700_000_000,
          used: 700_000_000,
        },
      ],
    };

    expect(disksOf(mounted).map(({ mount }) => mount)).toEqual([
      "/",
      "/boot/efi",
      "/srv",
    ]);
  });

  test("lists ports by number, then by protocol", () => {
    expect(sortPorts(HOST.ports).map(({ port }) => port)).toEqual([
      22, 53, 443, 5432,
    ]);
  });

  test("gives each socket one row, however many processes share it, and two processes on one port a row each", () => {
    const worker = {
      address: "*",
      port: 80,
      process: "nginx",
      protocol: "tcp",
    } as const;

    const rows = sortPorts([
      worker,
      worker,
      { ...worker, process: "caddy" },
      worker,
    ]);

    expect(rows.map(({ process }) => process)).toEqual(["caddy", "nginx"]);
    expect(new Set(rows.map(({ key }) => key)).size).toBe(rows.length);
  });

  test("says how many updates wait, how many are for security, and that a reboot is required", () => {
    expect(updatesOf(HOST, NOW)).toMatchObject({
      checked: "Checked 3h ago",
      headline: "12 updates waiting",
      sentence: "3 for security, a reboot is required",
    });
    expect(updatesOf({ updates: null }, NOW)).toBeNull();
  });

  test("says so where no update is for security and no reboot is needed", () => {
    const updates = {
      checkedAt: "2026-12-09T09:00:00.000Z",
      pending: 2,
      rebootRequired: false,
      security: 0,
    };

    expect(updatesOf({ updates }, NOW)?.sentence).toBe(
      "None for security, no reboot needed"
    );
    expect(
      updatesOf({ updates: { ...updates, pending: 0 } }, NOW)
    ).toMatchObject({
      headline: "Up to date",
      sentence: "No reboot needed",
    });
    expect(
      updatesOf(
        { updates: { ...updates, pending: 0, rebootRequired: true } },
        NOW
      )?.sentence
    ).toBe("A reboot is required");
  });

  test("does not say whether a reboot is needed where the daemon could not", () => {
    const updates = {
      checkedAt: "2026-12-09T09:00:00.000Z",
      pending: 2,
      rebootRequired: false,
      security: 1,
    };

    const unread = ["reboot"];

    expect(updatesOf({ unread, updates }, NOW)?.sentence).toBe(
      "1 for security"
    );
    expect(
      updatesOf({ unread, updates: { ...updates, pending: 0 } }, NOW)?.sentence
    ).toBeNull();
  });

  test("writes a thousand updates and more with a comma", () => {
    const updates =
      HOST.updates === null
        ? null
        : { ...HOST.updates, pending: 1284, security: 1284 };

    expect(updatesOf({ updates }, NOW)).toMatchObject({
      headline: "1,284 updates waiting",
      sentence: "1,284 for security, a reboot is required",
    });
  });

  test("puts the failed services and a required reboot first on the Overview", () => {
    expect(glanceOf(HOST)).toEqual({
      failed: ["backup.service", "nginx.service"],
      reboot: true,
      running: 2,
      services: 5,
    });
  });
});

describe("what a machine lets this hub ask root for", () => {
  test("is the ops its devboxd lists that the page knows", () => {
    expect([...allowedOps(MACHINE)]).toEqual([
      "restart-unit",
      "journal",
      "updates",
      "reboot",
    ]);
    expect([
      ...allowedOps({
        ...MACHINE,
        host: { ...HOST, ops: ["journal", "format-disk"] },
      }),
    ]).toEqual(["journal"]);
  });

  test("is nothing from a devboxd that lists none, a machine with no devboxd, an offline machine, or one that does not trust this hub", () => {
    expect(allowedOps({ ...MACHINE, host: { ...HOST, ops: [] } }).size).toBe(0);
    expect(allowedOps({ ...MACHINE, host: HOST_WITHOUT_OPS }).size).toBe(0);
    expect(allowedOps(NO_HOST).size).toBe(0);
    expect(allowedOps({ ...MACHINE, state: "offline" }).size).toBe(0);
    expect(allowedOps({ ...MACHINE, spoke: "untrusted" }).size).toBe(0);
    expect(allowedOps({ ...MACHINE, spoke: null }).size).toBe(0);
  });
});

describe("why the hub would refuse an op", () => {
  test("is that the machine runs no devboxd", () => {
    expect(withheldOf(NO_HOST, ["journal"])).toEqual({ why: "no-daemon" });
  });

  test("is that the machine is offline, before anything its devboxd allows", () => {
    const offline = { ...MACHINE, spoke: null, state: "offline" } as const;

    expect(withheldOf(offline, ["journal"])).toEqual({ why: "offline" });
    expect(withheldSentence("edge-7", { why: "offline" })).toBe(
      "edge-7 is offline, so the hub can ask it for nothing until it reports again."
    );
  });

  test("is that the machine does not trust this hub's key, though its devboxd allows the op", () => {
    const untrusted = { ...MACHINE, spoke: "untrusted" } as const;

    expect(withheldOf(untrusted, ["journal"])).toEqual({ why: "untrusted" });
    expect(withheldSentence("edge-7", { why: "untrusted" })).toBe(
      "edge-7 does not trust this hub's key, so the hub asks it for nothing."
    );
  });

  test("is that the machine has not said whether it trusts this hub", () => {
    expect(withheldOf({ ...MACHINE, spoke: null }, ["journal"])).toEqual({
      why: "silent",
    });
  });

  test("is that its devboxd allows none of the ops", () => {
    const journalOnly = { ...MACHINE, host: { ...HOST, ops: ["journal"] } };

    expect(withheldOf(journalOnly, ["updates"])).toEqual({
      ops: ["updates"],
      why: "not-allowed",
    });
    expect(withheldOf(journalOnly, ["restart-unit", "journal"])).toBeNull();
    expect(
      withheldSentence("edge-7", {
        ops: ["restart-unit", "journal"],
        why: "not-allowed",
      })
    ).toBe(
      "edge-7 does not allow restarting a service or reading a journal, so the hub cannot ask for it."
    );
  });

  test("is the person's role, before anything about the machine, in words for each op", () => {
    const viewed = { ...MACHINE, role: "viewer", state: "offline" } as const;
    const withheld = withheldOf(viewed, ["restart-unit", "journal"]);

    expect(withheld?.why).toBe("role");
    expect(withheld === null ? "" : withheldSentence("edge-7", withheld)).toBe(
      "Restarting a service and reading a journal take the role of member, and yours is viewer. An owner of this hub can change it."
    );
    expect(allowedOps({ ...MACHINE, role: "member" }).has("reboot")).toBe(
      false
    );
    expect(allowedOps({ ...MACHINE, role: "member" }).has("journal")).toBe(
      true
    );
  });

  test("lets a member back a database up and not restore one", () => {
    const backed: Machine = {
      ...MACHINE,
      host: { ...HOST, ops: ["backup-database"] },
      role: "member",
    };

    expect(canDump(backed)).toBe(true);
    expect(allowedOps(backed).has("backup-database")).toBe(false);
    expect(canDump({ ...backed, role: "viewer" })).toBe(false);
  });

  test("explains to a person only the ops their role reaches, or all where it reaches none", () => {
    const wanted = ["journal", "reboot"] as const;
    const bare = { ...MACHINE, host: { ...HOST, ops: [] } };

    expect(unmetOps({ ...bare, role: "member" }, wanted)).toEqual(["journal"]);
    expect(unmetOps({ ...MACHINE, role: "member" }, wanted)).toEqual([]);
    expect(unmetOps({ ...MACHINE, role: "viewer" }, wanted)).toEqual([
      "journal",
      "reboot",
    ]);
  });

  test("names the ops enroll keeps and the ones it adds, in the page's order", () => {
    const journalOnly = { host: { ...HOST, ops: ["reboot", "journal"] } };

    expect(opsWith(journalOnly, ["updates"])).toEqual([
      "journal",
      "updates",
      "reboot",
    ]);
    expect(
      enrollAgain("edge-7", { ops: ["updates"], why: "not-allowed" }, [
        "journal",
        "updates",
        "reboot",
      ])
    ).toBe(
      "Root on edge-7 allows it by running devboxd enroll again with the flags it gave before and --ops journal,updates,reboot."
    );
    expect(enrollAgain("edge-7", { why: "offline" }, ["journal"])).toBeNull();
  });

  test("keeps an op the page never asks for itself, and nothing a shell could read as more", () => {
    const host = {
      ...HOST,
      ops: ["workspace", "journal", "x; reboot", "$(id)", "--hub"],
    };

    expect(opsWith({ host }, ["updates"])).toEqual([
      "journal",
      "updates",
      "workspace",
    ]);
  });
});

const receivedBefore = (ms: number) => ({
  ...MACHINE,
  host: { ...HOST, receivedAt: new Date(NOW - ms).toISOString() },
});

describe("how old a host is", () => {
  test("is stale past three of devboxd's minutely reports, and not at three", () => {
    expect(STALE_AFTER_MS).toBe(3 * REPORT_MS);
    expect(isStale(receivedBefore(STALE_AFTER_MS).host, NOW)).toBe(false);
    expect(isStale(receivedBefore(STALE_AFTER_MS + 1000).host, NOW)).toBe(true);
  });

  test("says nothing over a host the hub received within that", () => {
    expect(staleNote(receivedBefore(30_000), NOW)).toBeNull();
    expect(staleNote(receivedBefore(STALE_AFTER_MS), NOW)).toBeNull();
    expect(staleNote({ ...NO_HOST, state: "offline" }, NOW)).toBeNull();
  });

  test("says how long devboxd has sent nothing on a machine that is still online", () => {
    expect(staleNote(receivedBefore(25 * 60_000), NOW)).toStartWith(
      "The daemon on edge-7 has sent nothing new for 25m, though it reports each minute. What follows is what it sent at "
    );
  });

  test("writes when it was received as the page writes every exact time", () => {
    const receivedAt = "2026-12-09T09:00:00.000Z";

    expect(
      staleNote({ ...MACHINE, host: { ...HOST, receivedAt } }, NOW)
    ).toEndWith(` What follows is what it sent at ${exactTime(receivedAt)}.`);
  });

  test("says plainly when the hub received it on an offline machine, however new", () => {
    expect(
      staleNote({ ...receivedBefore(30_000), state: "offline" }, NOW)
    ).toStartWith("Offline. What follows is what its daemon sent ");
    expect(staleNote({ ...MACHINE, state: "offline" }, NOW)).toStartWith(
      "Offline. What follows is what its daemon sent 1h ago, at "
    );
  });
});

describe("the devboxd enroll the page offers to copy", () => {
  const KEY = "k".repeat(43);
  const HUB = { key: KEY, url: "https://hub.example.com" };

  test("names the hub, its key, the machine's name and the ops", () => {
    expect(
      enrollCommand(HUB, { name: "edge-7-root" }, ["journal", "updates"])
    ).toBe(
      `sudo devboxd enroll --hub https://hub.example.com --trust=${KEY} --name edge-7-root --ops journal,updates`
    );
  });

  test("says whose workspace the machine carries, which enroll refuses to guess", () => {
    const workspace = { user: "dev" };

    expect(enrollCommand(HUB, { name: "edge-7", workspace }, ["journal"])).toBe(
      `sudo devboxd enroll --hub https://hub.example.com --trust=${KEY} --name edge-7 --ops journal --workspace dev`
    );
    expect(
      enrollCommand(
        HUB,
        { name: "edge-7", workspace: { user: "dev; reboot" } },
        ["journal"]
      )
    ).toBeNull();
  });

  test("is not offered where the page cannot fill in the hub, its key or the name", () => {
    expect(enrollCommand(null, { name: "edge-7" }, ["journal"])).toBeNull();
    expect(
      enrollCommand({ ...HUB, key: "short" }, { name: "edge-7" }, ["journal"])
    ).toBeNull();
    expect(
      enrollCommand({ ...HUB, key: `${KEY.slice(1)};` }, { name: "edge-7" }, [
        "journal",
      ])
    ).toBeNull();
    expect(
      enrollCommand(
        { ...HUB, url: "https://hub.example.com/x" },
        { name: "edge-7" },
        ["journal"]
      )
    ).toBeNull();
    expect(
      enrollCommand(
        { ...HUB, url: "http://hub.example.com" },
        { name: "edge-7" },
        ["journal"]
      )
    ).toBeNull();
    expect(enrollCommand(HUB, { name: "edge 7" }, ["journal"])).toBeNull();
    expect(enrollCommand(HUB, { name: "edge-7" }, [])).toBeNull();
  });

  test("never lacks --hub or --trust when it is offered", () => {
    const offered = [
      HUB,
      null,
      { ...HUB, key: "" },
      { ...HUB, url: "" },
      { key: KEY, url: "http://localhost:3790" },
    ].flatMap(
      (hub) => enrollCommand(hub, { name: "edge-7" }, ["journal"]) ?? []
    );

    expect(offered.length).toBeGreaterThan(0);

    for (const command of offered) {
      expect(command).toContain(" --hub http");
      expect(command).toContain(` --trust=${KEY}`);
    }
  });
});

describe("the command that joins a server", () => {
  const KEY = "k".repeat(43);
  const HUB = { key: KEY, url: "https://hub.example.com" };

  const JOIN = {
    code: "made-up-code",
    name: "edge-7",
    ops: ["journal"],
  } as const;

  test("has the code in the environment, never in an argument", () => {
    const [environment = "", args = ""] =
      joinCommand(HUB, JOIN)?.split(" sudo ") ?? [];

    expect(environment).toEndWith("| DEVBOX_JOIN=made-up-code");
    expect(args).toBe(
      `--preserve-env=DEVBOX_JOIN sh -s -- --hub https://hub.example.com --trust=${KEY} --name edge-7 --ops journal`
    );
  });

  test("says it allows no ops, since a server that joined before keeps the ones a run leaves out", () => {
    expect(joinCommand(HUB, { ...JOIN, ops: [] })).toEndWith(
      " --name edge-7 --ops="
    );
  });

  test("is not made from a part that could break out of its word", () => {
    for (const bad of ["a b", "a;b", "$(a)", "a'b", ""]) {
      expect(joinCommand(HUB, { ...JOIN, code: bad })).toBeNull();
      expect(joinCommand(HUB, { ...JOIN, name: bad })).toBeNull();
      expect(joinCommand({ ...HUB, key: bad }, JOIN)).toBeNull();
      expect(
        joinCommand({ ...HUB, url: `https://hub.example.com/${bad} ` }, JOIN)
      ).toBeNull();
    }
  });
});

describe("what the page asks before it installs security updates", () => {
  test("says how many wait, that none did, or that the machine did not say", () => {
    expect(updatesQuestion("edge-7", HOST.updates)).toBe(
      "Install the 3 security updates waiting on edge-7? A service they touch may restart while they install."
    );
    expect(
      updatesQuestion("edge-7", {
        checkedAt: "2026-12-09T09:00:00.000Z",
        pending: 2,
        rebootRequired: false,
        security: 0,
      })
    ).toBe(
      "edge-7 said no security update waited when it last looked. Install security updates anyway? A service they touch may restart while they install."
    );
    expect(updatesQuestion("edge-7", null)).toBe(
      "Install security updates on edge-7? Its daemon did not say what waits. A service they touch may restart while they install."
    );
  });
});
