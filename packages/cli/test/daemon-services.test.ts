import { describe, expect, test } from "bun:test";

import { MOST_SERVICES, servicesHere } from "@devbox/daemon/host/services.ts";

import { makeMachine } from "./support/host.ts";
import { runWith } from "./support/run.ts";

const said = (stdout: string) => ({ stdout, code: 0, stderr: "" });

interface Shown {
  readonly id: string;
  readonly description: string;
  readonly load?: string;
  readonly active: string;
  readonly sub: string;
  readonly since: string;
  readonly restarts: number;
}

const block = (u: Shown) =>
  [
    `Id=${u.id}`,
    `Description=${u.description}`,
    `LoadState=${u.load ?? "loaded"}`,
    `ActiveState=${u.active}`,
    `SubState=${u.sub}`,
    `ActiveEnterTimestamp=${u.since}`,
    `NRestarts=${u.restarts}`,
    "",
  ].join("\n");

const SSH = {
  id: "ssh.service",
  description: "OpenBSD Secure Shell server",
  active: "active",
  sub: "running",
  since: "Wed 2026-11-18 09:00:00 UTC",
  restarts: 0,
} satisfies Shown;

const BACKUP = {
  id: "backup.service",
  description: "Nightly backup = restic to example.com",
  active: "failed",
  sub: "failed",
  since: "",
  restarts: 3,
} satisfies Shown;

const MISSING = {
  id: "plymouth-quit-wait.service",
  description: "plymouth-quit-wait.service",
  load: "not-found",
  active: "inactive",
  sub: "dead",
  since: "",
  restarts: 0,
} satisfies Shown;

const showing = (units: readonly Shown[], systemd = true) => {
  const m = makeMachine({ systemd });
  m.respond = (argv) =>
    argv[0] === "systemctl" && argv[1] === "show"
      ? said(units.map(block).join("\n"))
      : undefined;

  return m;
};

describe("devboxd's services", () => {
  test("are each loaded service with its state, when it became active and its restarts, the failed first", async () => {
    const { value } = await runWith(
      showing([SSH, MISSING, BACKUP]),
      servicesHere
    );

    expect(value).toEqual([
      {
        unit: "backup.service",
        description: "Nightly backup = restic to example.com",
        active: "failed",
        sub: "failed",
        since: null,
        restarts: 3,
      },
      {
        unit: "ssh.service",
        description: "OpenBSD Secure Shell server",
        active: "active",
        sub: "running",
        since: "2026-11-18T09:00:00.000Z",
        restarts: 0,
      },
    ]);
  });

  test("are cut to the most a round sends, and the failed ones are never the ones cut", async () => {
    const many = Array.from(
      { length: 250 },
      (_, i) =>
        ({
          ...SSH,
          id: `worker-${String(i).padStart(3, "0")}.service`,
        }) satisfies Shown
    );

    const failed = ["zz-1", "zz-2", "zz-3"].map(
      (name) => ({ ...BACKUP, id: `${name}.service` }) satisfies Shown
    );

    const { value } = await runWith(
      showing([...many, ...failed]),
      servicesHere
    );

    expect(value).toHaveLength(MOST_SERVICES);
    expect(
      value.filter(({ active }) => active === "failed").map(({ unit }) => unit)
    ).toEqual(["zz-1.service", "zz-2.service", "zz-3.service"]);
  });

  test("are none on a machine with no systemctl, and on one without systemd", async () => {
    const noSystemctl = makeMachine({ systemd: true });
    noSystemctl.respond = (argv) =>
      argv[0] === "systemctl"
        ? { code: 127, stdout: "", stderr: "systemctl: not found" }
        : undefined;

    const noSystemd = showing([SSH], false);

    const [withoutSystemctl, withoutSystemd] = await Promise.all([
      runWith(noSystemctl, servicesHere),
      runWith(noSystemd, servicesHere),
    ]);

    expect([withoutSystemctl.value, withoutSystemd.value]).toEqual([[], []]);
    expect(noSystemd.calls).toEqual([]);
  });
});
