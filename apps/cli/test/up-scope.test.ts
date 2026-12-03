import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeMachine } from "./support/host.ts";
import { devbox } from "./support/run.ts";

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

const up = async (m: Machine, ...args: string[]) =>
  await devbox({ HOME: m.home, PATH: "/usr/bin:/bin" }, ["up", ...args], {
    machine: m,
  });

const unitFile = (m: Machine, scope: Scope, unit: string) =>
  scope === "system"
    ? path.join(m.etc, "systemd/system", unit)
    : path.join(m.home, ".config/systemd/user", unit);

const liveIn = (m: Machine, unit: string) =>
  (["system", "user"] as const).filter((scope) => {
    const state = m.units.get(`${scope}:${unit}`);

    return state?.active === true || state?.enabled === true;
  });

const leftIn = (m: Machine, scope: Scope) => {
  for (const unit of OWNED) {
    const file = unitFile(m, scope, unit);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, `[Unit]\nDescription=${unit} from an earlier run\n`);
    m.units.set(`${scope}:${unit}`, { active: true, enabled: true });
  }
};

describe("devbox up keeps one unit of each name", () => {
  test("a spoke and T3 set up as user units move to system units once sudo works, and the user units go", async () => {
    const m = makeMachine({ systemd: true, userBus: true });
    const flags = ["--spoke", "--public-url", "https://t3-edge-7.example.com"];
    const first = await up(m, ...flags);
    expect(first.code).toBe(0);
    expect(liveIn(m, "devbox-spoke.service")).toEqual(["user"]);
    expect(liveIn(m, "devbox.service")).toEqual(["user"]);

    m.sudo = true;
    const moved = await up(m, ...flags);
    expect(moved.code).toBe(0);

    for (const unit of ["devbox.service", "devbox-spoke.service"]) {
      expect(liveIn(m, unit)).toEqual(["system"]);
      expect(existsSync(unitFile(m, "user", unit))).toBe(false);
      expect(moved.err).toContain(
        `removed the user unit ${unit}, because devbox runs its units as system units now`
      );
    }

    const again = await up(m, ...flags);
    expect(again.code).toBe(0);
    expect(again.err).toContain("No changes.");
  });

  test("every unit devbox left in the user scope is stopped, disabled and removed when it runs system units", async () => {
    const m = makeMachine({ systemd: true, userBus: true, sudo: true });
    leftIn(m, "user");
    const r = await up(m);
    expect(r.code).toBe(0);

    for (const unit of OWNED) {
      expect(m.units.get(`user:${unit}`)).toEqual({
        active: false,
        enabled: false,
      });
      expect(existsSync(unitFile(m, "user", unit))).toBe(false);
      expect(r.err).toContain(`removed the user unit ${unit}`);
    }

    expect(liveIn(m, "devbox.service")).toEqual(["system"]);
    const again = await up(m);
    expect(again.err).toContain("No changes.");
    expect(again.err).not.toContain("removed");
  });

  test("every unit devbox left in the system scope is stopped, disabled and removed with sudo when it runs user units", async () => {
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

    const again = await up(m, "--supervisor", "user");
    expect(again.err).toContain("No changes.");
  });

  test("a spoke set up as a system unit moves to a user unit, and the system units go", async () => {
    const m = makeMachine({ systemd: true, userBus: true, sudo: true });
    const first = await up(m, "--spoke");
    expect(first.code).toBe(0);
    expect(liveIn(m, "devbox-spoke.service")).toEqual(["system"]);
    expect(liveIn(m, "devbox.service")).toEqual(["system"]);

    const moved = await up(m, "--spoke", "--supervisor", "user");
    expect(moved.code).toBe(0);
    expect(liveIn(m, "devbox-spoke.service")).toEqual(["user"]);
    expect(liveIn(m, "devbox.service")).toEqual([]);
    expect(liveIn(m, "t3code.service")).toEqual(["user"]);
    expect(existsSync(unitFile(m, "system", "devbox.service"))).toBe(false);
    expect(existsSync(unitFile(m, "system", "devbox-spoke.service"))).toBe(
      false
    );
  });

  test("without sudo a system unit stays, and up says so and how to remove it, every run", async () => {
    const m = makeMachine({ systemd: true, userBus: true, sudo: true });
    const first = await up(m, "--spoke");
    expect(first.code).toBe(0);

    m.sudo = false;
    const moved = await up(m, "--spoke");
    expect(moved.code).toBe(0);
    expect(liveIn(m, "devbox-spoke.service")).toEqual(["system", "user"]);
    expect(existsSync(unitFile(m, "system", "devbox-spoke.service"))).toBe(
      true
    );

    const file = unitFile(m, "system", "devbox-spoke.service");
    const said = `skipped the system unit devbox-spoke.service: no passwordless sudo to remove it, and devbox runs its units as user units now. Run \`sudo systemctl disable --now devbox-spoke.service && sudo rm '${file}'\``;
    expect(moved.err).toContain(said);

    const again = await up(m, "--spoke");
    expect(again.code).toBe(0);
    expect(again.err).toContain(said);
    expect(again.err).toContain("No changes.");
  });
});
