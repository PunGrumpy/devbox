import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { scopeInUse } from "@devbox/machine/unit-scope.ts";
import type { Installed } from "@devbox/machine/unit-scope.ts";
import { Option } from "effect";

import { makeMachine } from "./support/host.ts";
import { devbox, withT3 } from "./support/run.ts";

type Machine = ReturnType<typeof makeMachine>;

type Scope = "system" | "user";

const OWNED = [
  "devbox.service",
  "devbox-backup.service",
  "devbox-backup.timer",
  "devbox-hub.service",
  "devbox-spoke.service",
  "cloudflared-t3.service",
  "devbox-board.service",
];

const T3_UNITS = [
  "system:devbox.service",
  "user:devbox.service",
  "user:t3code.service",
];

const up = async (m: Machine, ...args: string[]) =>
  await devbox(
    { HOME: m.home, PATH: "/usr/bin:/bin" },
    ["up", ...withT3(args)],
    {
      machine: m,
    }
  );

const unitFile = (m: Machine, scope: Scope, unit: string) =>
  scope === "system"
    ? path.join(m.etc, "systemd/system", unit)
    : path.join(m.home, ".config/systemd/user", unit);

const dropIn = (m: Machine) =>
  path.join(m.home, ".config/systemd/user/t3code.service.d/devbox.conf");

const liveIn = (m: Machine, unit: string) =>
  (["system", "user"] as const).filter((scope) => {
    const state = m.units.get(`${scope}:${unit}`);

    return state?.active === true || state?.enabled === true;
  });

const t3s = (m: Machine) =>
  T3_UNITS.filter((key) => m.units.get(key)?.active === true);

const serves = (m: Machine) =>
  m.processes.filter(({ argv }) => argv.includes("serve"));

const leftIn = (m: Machine, scope: Scope, units = OWNED) => {
  for (const unit of units) {
    const file = unitFile(m, scope, unit);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, `[Unit]\nDescription=${unit} from an earlier run\n`);
    m.units.set(`${scope}:${unit}`, { active: true, enabled: true });
  }
};

const servingFrom = (m: Machine, key: string) => {
  const pid = 5100;
  m.processes.push({ pid, argv: ["t3", "__service-launcher"] });
  m.cgroups.set(key, [pid]);
  const file = path.join(m.home, ".t3/userdata/server-runtime.json");
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify({ pid, port: 3773, version: 1 })}\n`);

  return pid;
};

const ran = (m: Machine, from: number, argv: readonly string[]) =>
  m.calls.slice(from).some((call) => call.join(" ") === argv.join(" "));

const uninstall = (m: Machine) => [
  `${m.home}/.local/bin/t3`,
  "service",
  "uninstall",
  "--base-dir",
  `${m.home}/.t3`,
];

const on = (unit: string) => ({ unit, active: true, enabled: true });
const off = (unit: string) => ({ unit, active: false, enabled: false });

const installed = (
  system: Installed["units"]["system"],
  user: Installed["units"]["user"],
  serving: Option.Option<Scope> = Option.none()
) => ({ units: { system, user }, serving }) satisfies Installed;

describe("the scope a machine already uses", () => {
  test("is none on a machine with no unit in either scope", () => {
    expect(scopeInUse(installed([], []))).toEqual(Option.none());
  });

  test("is the one scope that holds devbox's units or T3's own service", () => {
    expect(scopeInUse(installed([off("devbox.service")], []))).toEqual(
      Option.some("system")
    );
    expect(scopeInUse(installed([], [off("devbox-spoke.service")]))).toEqual(
      Option.some("user")
    );
    expect(scopeInUse(installed([], [off("t3code.service")]))).toEqual(
      Option.some("user")
    );
  });

  test("with units in both, is the scope whose T3 Code serves", () => {
    const system = [on("devbox.service"), on("devbox-spoke.service")];
    const user = [on("t3code.service"), off("devbox-spoke.service")];

    expect(scopeInUse(installed(system, user, Option.some("system")))).toEqual(
      Option.some("system")
    );
    expect(
      scopeInUse(
        installed(system, [off("t3code.service")], Option.some("user"))
      )
    ).toEqual(Option.some("user"));
  });

  describe("with units in both and no telling which serves", () => {
    test("is the user scope when T3's own service is active, even beside an active system devbox.service", () => {
      expect(
        scopeInUse(
          installed(
            [on("devbox.service"), on("devbox-spoke.service")],
            [on("t3code.service"), off("devbox-spoke.service")]
          )
        )
      ).toEqual(Option.some("user"));
    });

    test("is the system scope when only its devbox.service is active, even beside T3's own service", () => {
      expect(
        scopeInUse(
          installed(
            [on("devbox.service"), on("devbox-spoke.service")],
            [off("t3code.service"), on("devbox-spoke.service")]
          )
        )
      ).toEqual(Option.some("system"));
    });

    test("is the user scope when only its devbox.service is active", () => {
      expect(
        scopeInUse(
          installed(
            [off("devbox.service"), on("devbox-spoke.service")],
            [on("devbox.service")]
          )
        )
      ).toEqual(Option.some("user"));
    });

    test("with no T3 Code active, or devbox.service active in both, is the user scope that holds T3's own service", () => {
      expect(
        scopeInUse(installed([off("devbox.service")], [off("t3code.service")]))
      ).toEqual(Option.some("user"));
      expect(
        scopeInUse(
          installed(
            [on("devbox.service")],
            [on("devbox.service"), off("t3code.service")]
          )
        )
      ).toEqual(Option.some("user"));
    });

    test("with no T3 Code active and no T3 service, is none", () => {
      expect(
        scopeInUse(installed([off("devbox.service")], [off("devbox.service")]))
      ).toEqual(Option.none());
      expect(
        scopeInUse(installed([on("devbox.service")], [on("devbox.service")]))
      ).toEqual(Option.none());
    });
  });
});

describe("--supervisor auto keeps the scope a machine already uses", () => {
  test("a fresh machine with passwordless sudo gets system units", async () => {
    const m = makeMachine({ systemd: true, userBus: true, sudo: true });
    const r = await up(m, "--spoke");
    expect(r.code).toBe(0);
    expect(t3s(m)).toEqual(["system:devbox.service"]);
    expect(liveIn(m, "devbox-spoke.service")).toEqual(["system"]);
  });

  test("a fresh machine without sudo gets T3's own user service", async () => {
    const m = makeMachine({ systemd: true, userBus: true });
    const r = await up(m, "--spoke");
    expect(r.code).toBe(0);
    expect(t3s(m)).toEqual(["user:t3code.service"]);
    expect(liveIn(m, "devbox-spoke.service")).toEqual(["user"]);
  });

  test("T3's own user service and a user spoke stay where they are once sudo works", async () => {
    const m = makeMachine({ systemd: true, userBus: true });
    const first = await up(m, "--spoke");
    expect(first.code).toBe(0);

    m.sudo = true;
    const before = m.calls.length;
    const again = await up(m, "--spoke");
    expect(again.code).toBe(0);
    expect(again.err).not.toContain("removed");
    expect(again.err).not.toContain("started T3 Code");
    expect(t3s(m)).toEqual(["user:t3code.service"]);
    expect(liveIn(m, "devbox-spoke.service")).toEqual(["user"]);

    for (const unit of OWNED) {
      expect(existsSync(unitFile(m, "system", unit))).toBe(false);
    }

    expect(
      ran(m, before, ["systemctl", "--user", "restart", "t3code.service"])
    ).toBe(false);
    const settled = await up(m, "--spoke");
    expect(settled.err).toContain("No changes.");
  });

  test("a user devbox.service with --public-url stays a user unit once sudo works", async () => {
    const m = makeMachine({ systemd: true, userBus: true });
    const flags = ["--spoke", "--public-url", "https://t3-edge-7.example.com"];
    const first = await up(m, ...flags);
    expect(first.code).toBe(0);
    expect(t3s(m)).toEqual(["user:devbox.service"]);

    m.sudo = true;
    const again = await up(m, ...flags);
    expect(again.code).toBe(0);
    expect(again.err).not.toContain("removed");
    expect(again.err).not.toContain("started T3 Code");
    expect(t3s(m)).toEqual(["user:devbox.service"]);
    expect(liveIn(m, "devbox-spoke.service")).toEqual(["user"]);
    const settled = await up(m, ...flags);
    expect(settled.err).toContain("No changes.");
  });

  test("a machine on system units that loses sudo keeps them, and up fails rather than start a second T3 Code", async () => {
    const m = makeMachine({ systemd: true, userBus: true, sudo: true });
    const first = await up(m, "--spoke");
    expect(first.code).toBe(0);

    m.sudo = false;
    const r = await up(m, "--spoke");
    expect(r.code).toBe(1);
    expect(r.err).toContain(
      "T3 Code runs here under system units, and a system unit needs systemd and passwordless sudo"
    );
    expect(r.err).toContain("give this user passwordless sudo again");
    expect(t3s(m)).toEqual(["system:devbox.service"]);
    expect(liveIn(m, "devbox-spoke.service")).toEqual(["system"]);
  });
});

describe("devbox up heals a machine with T3 Code in both scopes", () => {
  test("T3's own user service serving and devbox's system units beside it: the system units go and T3 Code keeps serving", async () => {
    const m = makeMachine({ systemd: true, userBus: true });
    const first = await up(m, "--spoke");
    expect(first.code).toBe(0);
    leftIn(m, "system", ["devbox.service", "devbox-spoke.service"]);
    const pid = servingFrom(m, "user:t3code.service");
    m.sudo = true;

    const before = m.calls.length;
    const healed = await up(m, "--spoke");
    expect(healed.code).toBe(0);
    expect(t3s(m)).toEqual(["user:t3code.service"]);
    expect(liveIn(m, "devbox-spoke.service")).toEqual(["user"]);
    expect(m.processes.some((p) => p.pid === pid)).toBe(true);

    for (const unit of ["devbox.service", "devbox-spoke.service"]) {
      expect(existsSync(unitFile(m, "system", unit))).toBe(false);
      expect(healed.err).toContain(
        `removed the system unit ${unit}, because devbox runs its units as user units now`
      );
    }

    expect(
      ran(m, before, ["systemctl", "--user", "restart", "t3code.service"])
    ).toBe(false);
    expect(ran(m, before, uninstall(m))).toBe(false);
    expect(healed.err).not.toContain("started T3 Code");

    const again = await up(m, "--spoke");
    expect(again.code).toBe(0);
    expect(again.err).toContain("No changes.");
  });

  test("when it cannot tell which T3 Code serves, T3's own user service stays and the system units go", async () => {
    const m = makeMachine({ systemd: true, userBus: true });
    const first = await up(m, "--spoke");
    expect(first.code).toBe(0);
    leftIn(m, "system", ["devbox.service", "devbox-spoke.service"]);
    m.sudo = true;

    const healed = await up(m, "--spoke");
    expect(healed.code).toBe(0);
    expect(t3s(m)).toEqual(["user:t3code.service"]);
    expect(liveIn(m, "devbox-spoke.service")).toEqual(["user"]);
    expect(existsSync(unitFile(m, "system", "devbox.service"))).toBe(false);
  });

  test("when the user manager gives no answer and it cannot tell which T3 Code serves, up changes nothing and says why", async () => {
    const m = makeMachine({ systemd: true, userBus: true });
    const first = await up(m, "--spoke");
    expect(first.code).toBe(0);
    leftIn(m, "system", ["devbox.service", "devbox-spoke.service"]);
    m.sudo = true;
    m.userBus = false;

    const before = m.calls.length;
    const r = await up(m, "--spoke");
    expect(r.code).toBe(1);
    expect(ran(m, before, uninstall(m))).toBe(false);
    expect(existsSync(unitFile(m, "user", "t3code.service"))).toBe(true);
    expect(existsSync(unitFile(m, "user", "devbox-spoke.service"))).toBe(true);
    expect(existsSync(unitFile(m, "system", "devbox.service"))).toBe(true);
    expect(r.err).not.toContain("removed");
  });

  test.each([
    { probe: "the probe finds T3 Code's server", serving: true },
    { probe: "the probe cannot tell", serving: false },
  ])(
    "T3's own user service serving, a disabled and stopped user spoke, and an active system devbox.service and spoke, when $probe: one up leaves one T3 Code and one spoke, untouched T3 Code",
    async ({ serving }) => {
      const m = makeMachine({ systemd: true, userBus: true });
      const first = await up(m, "--spoke");
      expect(first.code).toBe(0);
      m.units.set("user:devbox-spoke.service", {
        active: false,
        enabled: false,
      });
      leftIn(m, "system", ["devbox.service", "devbox-spoke.service"]);
      const pid = serving ? servingFrom(m, "user:t3code.service") : undefined;
      m.sudo = true;

      const before = m.calls.length;
      const healed = await up(m, "--spoke");
      expect(healed.code).toBe(0);

      const touchedT3 = m.calls
        .slice(before)
        .filter(
          (call) =>
            call.includes("t3code.service") &&
            call.some((arg) => ["restart", "stop", "disable"].includes(arg))
        );

      expect(touchedT3).toEqual([]);
      expect(ran(m, before, uninstall(m))).toBe(false);
      expect(healed.err).not.toContain("started T3 Code");
      expect(m.units.get("user:t3code.service")).toEqual({
        active: true,
        enabled: true,
      });

      expect(m.processes.some((p) => p.pid === pid)).toBe(serving);
      expect(t3s(m)).toEqual(["user:t3code.service"]);

      for (const unit of ["devbox.service", "devbox-spoke.service"]) {
        expect(existsSync(unitFile(m, "system", unit))).toBe(false);
        expect(m.units.get(`system:${unit}`)).toEqual({
          active: false,
          enabled: false,
        });
      }

      expect(m.units.get("user:devbox-spoke.service")).toEqual({
        active: true,
        enabled: true,
      });
      expect(liveIn(m, "devbox-spoke.service")).toEqual(["user"]);

      const again = await up(m, "--spoke");
      expect(again.code).toBe(0);
      expect(again.err).toContain("No changes.");
    }
  );

  test("a system devbox.service serving and T3's own user service beside it: the user units go and T3 Code keeps serving", async () => {
    const m = makeMachine({ systemd: true, userBus: true, sudo: true });
    const first = await up(m, "--spoke");
    expect(first.code).toBe(0);
    leftIn(m, "user", ["t3code.service", "devbox-spoke.service"]);
    servingFrom(m, "system:devbox.service");

    const before = m.calls.length;
    const healed = await up(m, "--spoke");
    expect(healed.code).toBe(0);
    expect(t3s(m)).toEqual(["system:devbox.service"]);
    expect(liveIn(m, "devbox-spoke.service")).toEqual(["system"]);
    expect(ran(m, before, uninstall(m))).toBe(true);
    expect(existsSync(unitFile(m, "user", "t3code.service"))).toBe(false);
    expect(
      ran(m, before, ["sudo", "-n", "systemctl", "restart", "devbox.service"])
    ).toBe(false);

    const again = await up(m, "--spoke");
    expect(again.err).toContain("No changes.");
  });

  test("when it cannot tell which T3 Code serves and only the system devbox.service runs, the user units go and that T3 Code keeps serving", async () => {
    const m = makeMachine({ systemd: true, userBus: true, sudo: true });
    const first = await up(m, "--spoke");
    expect(first.code).toBe(0);
    leftIn(m, "user", ["t3code.service", "devbox-spoke.service"]);
    m.units.set("user:t3code.service", { active: false, enabled: true });

    const before = m.calls.length;
    const healed = await up(m, "--spoke");
    expect(healed.code).toBe(0);
    expect(t3s(m)).toEqual(["system:devbox.service"]);
    expect(liveIn(m, "devbox-spoke.service")).toEqual(["system"]);
    expect(existsSync(unitFile(m, "user", "t3code.service"))).toBe(false);
    expect(
      ran(m, before, ["sudo", "-n", "systemctl", "restart", "devbox.service"])
    ).toBe(false);
    expect(healed.err).not.toContain("started T3 Code");
  });

  test("without sudo the system units cannot go, so up fails and prints the commands that remove them", async () => {
    const m = makeMachine({ systemd: true, userBus: true });
    const first = await up(m, "--spoke");
    expect(first.code).toBe(0);
    leftIn(m, "system", ["devbox.service", "devbox-spoke.service"]);
    servingFrom(m, "user:t3code.service");

    const r = await up(m, "--spoke");
    expect(r.code).toBe(1);
    expect(r.err).toContain(
      "devbox's system units devbox.service, devbox-spoke.service must go before it runs user units, and that needs passwordless sudo"
    );
    expect(r.err).toContain(
      `run \`sudo systemctl disable --now devbox.service devbox-spoke.service && sudo rm '${unitFile(m, "system", "devbox.service")}' '${unitFile(m, "system", "devbox-spoke.service")}'\`, then devbox up again`
    );
    expect(m.units.get("user:t3code.service")?.active).toBe(true);
  });

  test("without sudo, one system unit that still starts at boot is enough to fail", async () => {
    const m = makeMachine({ systemd: true, userBus: true });
    const first = await up(m, "--spoke");
    expect(first.code).toBe(0);
    leftIn(m, "system", ["devbox.service", "devbox-spoke.service"]);
    m.units.set("system:devbox.service", { active: false, enabled: false });
    m.units.set("system:devbox-spoke.service", {
      active: false,
      enabled: true,
    });

    const r = await up(m, "--spoke");
    expect(r.code).toBe(1);
    expect(r.err).toContain(
      "devbox's system units devbox-spoke.service must go before it runs user units, and that needs passwordless sudo"
    );
    expect(r.err).toContain(
      `run \`sudo systemctl disable --now devbox.service devbox-spoke.service && sudo rm '${unitFile(m, "system", "devbox.service")}' '${unitFile(m, "system", "devbox-spoke.service")}'\`, then devbox up again`
    );
  });

  test("without sudo, system units that are disabled and stopped stay with one line on how to remove them, and a later run with sudo removes them", async () => {
    const m = makeMachine({ systemd: true, userBus: true });
    const first = await up(m, "--spoke");
    expect(first.code).toBe(0);
    leftIn(m, "system", ["devbox.service", "devbox-spoke.service"]);

    for (const unit of ["devbox.service", "devbox-spoke.service"]) {
      m.units.set(`system:${unit}`, { active: false, enabled: false });
    }

    const files = ["devbox.service", "devbox-spoke.service"].map((unit) =>
      unitFile(m, "system", unit)
    );

    const before = m.calls.length;
    const kept = await up(m, "--spoke");
    expect(kept.code).toBe(0);
    expect(kept.err).toContain(
      `skipped removing ${files.join(", ")}: devbox runs its units as user units now, and removing these takes passwordless sudo. Run \`sudo rm '${files.join("' '")}' && sudo systemctl daemon-reload\`, or devbox up again with passwordless sudo`
    );
    expect(kept.err).toContain("No changes.");
    expect(t3s(m)).toEqual(["user:t3code.service"]);
    expect(liveIn(m, "devbox-spoke.service")).toEqual(["user"]);
    expect(
      ran(m, before, ["systemctl", "--user", "restart", "t3code.service"])
    ).toBe(false);

    for (const file of files) {
      expect(existsSync(file)).toBe(true);
    }

    m.sudo = true;
    const removed = await up(m, "--spoke");
    expect(removed.code).toBe(0);
    expect(removed.err).toContain(
      "removed the system unit devbox.service, because devbox runs its units as user units now"
    );
    expect(removed.err).not.toContain("started T3 Code");

    for (const file of files) {
      expect(existsSync(file)).toBe(false);
    }

    const settled = await up(m, "--spoke");
    expect(settled.err).toContain("No changes.");
    expect(settled.err).not.toContain("skipped removing");
  });
});

describe("--supervisor moves a machine to the scope it names, once", () => {
  test("to system units, T3's own user service goes through `t3 service uninstall`, and up says the move ends every agent session", async () => {
    const m = makeMachine({ systemd: true, userBus: true });
    const first = await up(m, "--spoke");
    expect(first.code).toBe(0);
    expect(existsSync(dropIn(m))).toBe(true);

    m.sudo = true;
    const before = m.calls.length;
    const moved = await up(m, "--spoke", "--supervisor", "system");
    expect(moved.code).toBe(0);
    expect(ran(m, before, uninstall(m))).toBe(true);
    expect(t3s(m)).toEqual(["system:devbox.service"]);
    expect(liveIn(m, "devbox-spoke.service")).toEqual(["system"]);
    expect(existsSync(unitFile(m, "user", "t3code.service"))).toBe(false);
    expect(existsSync(dropIn(m))).toBe(false);
    expect(existsSync(unitFile(m, "user", "devbox-spoke.service"))).toBe(false);
    expect(moved.err).toContain(
      `removed t3code.service with \`t3 service uninstall\`, and its drop-in ${dropIn(m)}, because devbox runs T3 Code now`
    );
    expect(moved.err).toContain(
      "started T3 Code, because it moved from the user unit t3code.service to the system unit devbox.service, which ends every agent session once"
    );

    const again = await up(m, "--spoke", "--supervisor", "system");
    expect(again.err).toContain("No changes.");

    const auto = await up(m, "--spoke");
    expect(auto.code).toBe(0);
    expect(auto.err).not.toContain("removed");
    expect(auto.err).not.toContain("started T3 Code");
    expect(t3s(m)).toEqual(["system:devbox.service"]);
  });

  test("to system units, T3's own user service that serves another base dir stays, and up fails before it starts a second T3 Code", async () => {
    const m = makeMachine({ systemd: true, userBus: true });
    const first = await up(m, "--spoke");
    expect(first.code).toBe(0);
    const t3Unit = unitFile(m, "user", "t3code.service");
    writeFileSync(
      t3Unit,
      readFileSync(t3Unit, "utf-8").replace(
        `T3CODE_HOME=${m.home}/.t3`,
        "T3CODE_HOME=/srv/t3-other"
      )
    );

    m.sudo = true;
    const r = await up(m, "--spoke", "--supervisor", "system");
    expect(r.code).toBe(1);
    expect(r.err).toContain(
      "T3 Code's own service t3code.service is still installed after `t3 service uninstall`, and devbox will not start devbox.service beside it, because that would run a second T3 Code"
    );
    expect(r.err).toContain(
      "The T3 Code service serves /srv/t3-other, so it was not removed."
    );
    expect(r.err).not.toContain("removed t3code.service");
    expect(t3s(m)).toEqual(["user:t3code.service"]);
    expect(existsSync(t3Unit)).toBe(true);
    expect(existsSync(dropIn(m))).toBe(true);
  });

  test("to user units, the system units go and T3 Code runs as T3's own service, once", async () => {
    const m = makeMachine({ systemd: true, userBus: true, sudo: true });
    const first = await up(m, "--spoke");
    expect(first.code).toBe(0);
    expect(t3s(m)).toEqual(["system:devbox.service"]);

    const moved = await up(m, "--spoke", "--supervisor", "user");
    expect(moved.code).toBe(0);
    expect(t3s(m)).toEqual(["user:t3code.service"]);
    expect(liveIn(m, "devbox-spoke.service")).toEqual(["user"]);
    expect(existsSync(unitFile(m, "system", "devbox.service"))).toBe(false);
    expect(existsSync(unitFile(m, "system", "devbox-spoke.service"))).toBe(
      false
    );
    expect(moved.err).toContain(
      "started T3 Code, because it moved from the system unit devbox.service to the user unit t3code.service, which ends every agent session once"
    );

    const again = await up(m, "--spoke", "--supervisor", "user");
    expect(again.err).toContain("No changes.");
  });

  test("every unit devbox left in the user scope is stopped, disabled and removed when it moves to system units", async () => {
    const m = makeMachine({ systemd: true, userBus: true, sudo: true });
    leftIn(m, "user");
    const r = await up(m, "--supervisor", "system");
    expect(r.code).toBe(0);

    for (const unit of OWNED) {
      expect(m.units.get(`user:${unit}`)).toEqual({
        active: false,
        enabled: false,
      });
      expect(existsSync(unitFile(m, "user", unit))).toBe(false);
      expect(r.err).toContain(`removed the user unit ${unit}`);
    }

    expect(t3s(m)).toEqual(["system:devbox.service"]);
    expect(r.err).toContain(
      "started T3 Code, because it moved from the user unit devbox.service to the system unit devbox.service, which ends every agent session once"
    );

    const again = await up(m, "--supervisor", "system");
    expect(again.err).toContain("No changes.");
    expect(again.err).not.toContain("removed");
  });

  test("every unit devbox left in the system scope is stopped, disabled and removed with sudo when it moves to user units", async () => {
    const m = makeMachine({ systemd: true, userBus: true, sudo: true });
    leftIn(m, "system");
    const r = await up(m, "--supervisor", "user");
    expect(r.code).toBe(0);

    for (const unit of OWNED) {
      expect(m.units.get(`system:${unit}`)).toEqual({
        active: false,
        enabled: false,
      });
      expect(existsSync(unitFile(m, "system", unit))).toBe(false);
      expect(r.err).toContain(
        `removed the system unit ${unit}, because devbox runs its units as user units now`
      );
    }

    expect(t3s(m)).toEqual(["user:t3code.service"]);

    const again = await up(m, "--supervisor", "user");
    expect(again.err).toContain("No changes.");
  });

  test("to a detached process, every unit devbox left is stopped, disabled and removed, and one T3 Code runs", async () => {
    const m = makeMachine({ userBus: true });
    const flags = ["--spoke", "--apps", "t3,board"];
    await up(m, ...flags);

    const r = await up(m, "--supervisor", "detached", ...flags);
    const again = await up(m, "--supervisor", "detached", ...flags);

    expect(r.code).toBe(0);
    expect(r.err).toContain(
      "removed the user unit devbox-spoke.service, because devbox runs T3 Code as a detached process now"
    );
    expect(t3s(m)).toEqual([]);

    for (const unit of [...OWNED, "t3code.service"]) {
      expect(liveIn(m, unit)).toEqual([]);
      expect(existsSync(unitFile(m, "user", unit))).toBe(false);
    }

    expect(serves(m)).toHaveLength(1);
    expect(again.err).toContain("No changes.");
  });

  test("from a detached process to units, the detached T3 Code stops before the unit starts", async () => {
    const m = makeMachine({ userBus: true });
    await up(m, "--supervisor", "detached");
    expect(serves(m)).toHaveLength(1);

    const r = await up(m, "--supervisor", "auto");
    const again = await up(m);

    expect(r.err).toContain(
      "started T3 Code, because it moved from a detached process to the user unit t3code.service, which ends every agent session once"
    );
    expect(serves(m)).toEqual([]);
    expect(t3s(m)).toEqual(["user:t3code.service"]);
    expect(again.err).toContain("No changes.");
  });

  test("to user units without sudo, up fails and leaves the system units serving", async () => {
    const m = makeMachine({ systemd: true, userBus: true, sudo: true });
    const first = await up(m, "--spoke");
    expect(first.code).toBe(0);

    m.sudo = false;
    const r = await up(m, "--spoke", "--supervisor", "user");
    expect(r.code).toBe(1);
    expect(r.err).toContain("must go before it runs user units");
    expect(t3s(m)).toEqual(["system:devbox.service"]);
    expect(liveIn(m, "devbox-spoke.service")).toEqual(["system"]);
  });
});
