import { existsSync } from "node:fs";

import { DEVBOXD, ROOT } from "./local-worker.ts";
import { ran, sudo, sudoAsksNothing } from "./root.ts";

/** The service `daemon.sh` installs. */
export const UNIT = "devboxd.service";

export const UNIT_FILE = "/etc/systemd/system/devboxd.service";

export const BINARY = "/usr/local/bin/devboxd";

/** All that installing devboxd leaves on a machine. */
export const PATHS = [
  BINARY,
  "/etc/devbox",
  "/var/lib/devbox",
  "/var/log/devbox",
  UNIT_FILE,
] as const;

/** What of `PATHS` is on this machine. */
export const pathsHere = () => PATHS.filter((p) => existsSync(p));

/**
 * Ends the process unless `smoke` can install devboxd here without taking the place of one that is
 * already installed. A machine it cannot run on is a skip, and a failure with `--require`.
 */
export const exitUnlessInstallable = async (smoke: string) => {
  if (!((await sudoAsksNothing()) && existsSync("/run/systemd/system"))) {
    const required = process.argv.includes("--require");
    console.log(
      `${required ? "fail" : "skip"}  the ${smoke} smoke needs sudo without a password and a running systemd, since it installs devboxd as a root service`
    );
    process.exit(required ? 1 : 0);
  }

  const already = pathsHere();

  if (already.length > 0) {
    console.error(
      `devboxd is already installed here (${already.join(", ")}), and the ${smoke} smoke would replace and then remove it. Run it on a machine without devboxd, such as CI's`
    );
    process.exit(1);
  }
};

/**
 * Runs `daemon.sh` as root with `binary`, the built devboxd unless told, and the join code where no
 * process list shows it. A machine that has joined needs no code.
 */
export const runInstaller = async (
  base: string,
  code: string | null,
  flags: readonly string[],
  binary = DEVBOXD
) =>
  await ran(
    [
      "sudo",
      "-n",
      "--preserve-env=DEVBOX_JOIN",
      "sh",
      "daemon.sh",
      "--binary",
      binary,
      "--hub",
      base,
      ...flags,
    ],
    {
      cwd: ROOT,
      env: code === null ? process.env : { ...process.env, DEVBOX_JOIN: code },
    }
  );

/** Takes devboxd off this machine, and whatever its own uninstall left. */
export const removeInstalled = async () => {
  if (existsSync(BINARY)) {
    await sudo(BINARY, "uninstall");
  }

  const left = pathsHere();

  if (left.length > 0) {
    await sudo("systemctl", "disable", "--now", UNIT);
    await sudo("rm", "-rf", ...left);
    await sudo("systemctl", "daemon-reload");
    console.log(`    removed what uninstall left: ${left.join(", ")}`);
  }
};
