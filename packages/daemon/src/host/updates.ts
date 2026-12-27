import path from "node:path";

import { Host } from "@devbox/machine/host.ts";
import type { Updates } from "@devbox/machine/inventory.ts";
import { moment } from "@devbox/machine/signed.ts";
import { DateTime, Effect, FileSystem } from "effect";

/** How long an answer from the package manager is sent again before it is asked again. */
export const UPDATES_EVERY_MS = 60 * 60_000;

const ASK_MS = 60_000;

const APT = ["apt-get", "-s", "-o", "Debug::NoLocking=1", "upgrade"];

const DNF_PENDING = ["dnf", "-q", "-C", "check-update"];

const DNF_SECURITY = ["dnf", "-q", "-C", "updateinfo", "list", "--security"];

const DNF_RESTARTING = ["needs-restarting", "-C", "-r"];

const DNF_PLUGIN_RESTARTING = ["dnf", "-q", "-C", "needs-restarting", "-r"];

const NOT_FOUND = 127;

const REBOOT = /^Reboot is required/imu;

const ENGLISH = { env: { LC_ALL: "C" }, timeoutMs: ASK_MS };

const DNF_HAS_UPDATES = 100;

const ADVISORY = /^[A-Z][A-Za-z0-9]*-\S+$/u;

const ARCH = /^\w+$/u;

const NEVRA =
  /^\S+\.(?:noarch|x86_64|i[3-6]86|aarch64|armv7hl|ppc64le|s390x|riscv64)(?:\s|$)/u;

const isPackage = (field: string) =>
  field.includes("-") &&
  field.includes(".") &&
  ARCH.test(field.slice(field.lastIndexOf(".") + 1));

interface Pending {
  readonly pending: number;
  readonly security: number;
}

const SECURITY_ORIGIN = /-security\b|\bDebian-Security:/u;

const originOf = (line: string) => line.slice(line.lastIndexOf(" ("));

/**
 * The upgrades `apt-get -s upgrade` would install, and how many come from a security pocket, which
 * only the origin in the brackets at the end of a line says. A package can have `-security` in its
 * name.
 */
export const aptPendingOf = (simulated: string) => {
  const installs = simulated
    .split("\n")
    .filter((line) => line.startsWith("Inst "));

  return {
    pending: installs.length,
    security: installs.filter((line) => SECURITY_ORIGIN.test(originOf(line)))
      .length,
  } satisfies Pending;
};

/**
 * The packages `dnf check-update` lists, up to the ones it says are obsoleted. dnf puts the version
 * and the repository of a package with a long name on a line of their own, which starts with a space.
 */
export const dnfPendingOf = (listed: string) => {
  const lines = listed.split("\n");
  const end = lines.findIndex((line) => line.startsWith("Obsoleting"));

  return (end === -1 ? lines : lines.slice(0, end)).filter((line) =>
    NEVRA.test(line)
  ).length;
};

/** The packages with a security advisory that `dnf updateinfo list --security` lists, each once. */
export const dnfSecurityOf = (listed: string) =>
  new Set(
    listed.split("\n").flatMap((line) => {
      const [advisory, ...rest] = line.trim().split(/\s+/u);
      const pkg = rest.find(isPackage);

      return advisory !== undefined &&
        ADVISORY.test(advisory) &&
        pkg !== undefined
        ? [pkg]
        : [];
    })
  ).size;

const apt = Effect.gen(function* () {
  const host = yield* Host;
  const fs = yield* FileSystem.FileSystem;
  const ran = yield* host.run(APT, ENGLISH);

  const rebootRequired = yield* fs
    .exists(path.join(host.rootDir, "var", "run", "reboot-required"))
    .pipe(Effect.orElseSucceed(() => false));

  return ran.code === 0
    ? { ...aptPendingOf(ran.stdout), rebootRequired }
    : null;
});

const dnfReboot = Effect.gen(function* () {
  const host = yield* Host;
  const ran = yield* host.run(DNF_RESTARTING, ENGLISH);

  if (ran.code !== NOT_FOUND) {
    return ran.code > 1 ? null : ran.code === 1;
  }

  const plugin = yield* host.run(DNF_PLUGIN_RESTARTING, ENGLISH);

  if (plugin.code === 0) {
    return false;
  }

  return plugin.code === 1 && REBOOT.test(plugin.stdout) ? true : null;
});

const dnf = Effect.gen(function* () {
  const host = yield* Host;
  const pending = yield* host.run(DNF_PENDING, ENGLISH);

  if (pending.code !== 0 && pending.code !== DNF_HAS_UPDATES) {
    return null;
  }

  const security = yield* host.run(DNF_SECURITY, ENGLISH);

  if (security.code !== 0) {
    return null;
  }

  return {
    pending: dnfPendingOf(pending.stdout),
    security: dnfSecurityOf(security.stdout),
    rebootRequired: yield* dnfReboot,
  };
});

const askHere = Effect.gen(function* () {
  const host = yield* Host;

  if (yield* host.which("apt-get")) {
    return yield* apt;
  }

  if (yield* host.which("dnf")) {
    return yield* dnf;
  }

  return null;
});

/** What the package manager has to install, with `rebootRequired` null where nothing here can tell. */
export interface LookedUp extends Omit<Updates, "rebootRequired"> {
  readonly rebootRequired: boolean | null;
}

let changes = 0;

/** Has the reader ask the package manager at its next read, since what it has to install changed. */
export const askUpdatesAgain = Effect.sync(() => {
  changes += 1;
});

/**
 * A reader of what this machine's package manager, apt or dnf, has to install, which asks it at
 * most once in `UPDATES_EVERY_MS`, whatever the machine's clock is set to, or at the next read after `askUpdatesAgain`, and gives its last
 * answer in between, with when it asked. A machine with another package manager, or one that does
 * not answer, gives null.
 *
 * dnf is asked from its cache alone (`-C`), one command after another, so the hourly look never
 * reaches the network and never holds dnf's lock while it refreshes metadata, which a person's own
 * `dnf` would wait on. Its counts are as fresh as the machine's own last metadata refresh, such as
 * the one `dnf-makecache.timer` makes. Both are asked in English, since what they print is read.
 */
export const updatesReader = () => {
  let last: {
    readonly at: number;
    readonly changes: number;
    readonly updates: LookedUp | null;
  } | null = null;

  return Effect.gen(function* () {
    const now = yield* moment;

    if (
      last !== null &&
      last.changes === changes &&
      now.steady - last.at < UPDATES_EVERY_MS
    ) {
      return last.updates;
    }

    const before = changes;
    const asked = yield* askHere;
    const checkedAt = DateTime.formatIso(DateTime.makeUnsafe(now.wall));
    const updates = asked === null ? null : { ...asked, checkedAt };
    last = { updates, at: now.steady, changes: before };

    return updates;
  });
};
