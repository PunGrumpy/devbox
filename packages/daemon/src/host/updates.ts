import path from "node:path";

import { Host } from "@devbox/machine/host.ts";
import type { Updates } from "@devbox/machine/inventory.ts";
import { Clock, DateTime, Effect, FileSystem } from "effect";

/** How long an answer from the package manager is sent again before it is asked again. */
export const UPDATES_EVERY_MS = 60 * 60_000;

const ASK_MS = 60_000;

const APT = ["apt-get", "-s", "-o", "Debug::NoLocking=1", "upgrade"];

const DNF_PENDING = ["dnf", "-q", "-C", "check-update"];

const DNF_SECURITY = ["dnf", "-q", "-C", "updateinfo", "list", "--security"];

const DNF_RESTARTING = ["needs-restarting", "-C", "-r"];

const DNF_HAS_UPDATES = 100;

const ADVISORY = /^[A-Z][A-Za-z0-9]*-\S+$/u;

const ARCH = /^\w+$/u;

const isPackage = (field: string) =>
  field.includes("-") &&
  field.includes(".") &&
  ARCH.test(field.slice(field.lastIndexOf(".") + 1));

interface Pending {
  readonly pending: number;
  readonly security: number;
}

/** The upgrades `apt-get -s upgrade` would install, and how many come from a security pocket. */
export const aptPendingOf = (simulated: string) => {
  const installs = simulated
    .split("\n")
    .filter((line) => line.startsWith("Inst "));

  return {
    pending: installs.length,
    security: installs.filter((line) => line.includes("-security")).length,
  } satisfies Pending;
};

/** The packages `dnf check-update` lists, up to the ones it says are obsoleted. */
export const dnfPendingOf = (listed: string) => {
  const lines = listed.split("\n").map((line) => line.trim());
  const end = lines.findIndex((line) => line.startsWith("Obsoleting"));

  return (end === -1 ? lines : lines.slice(0, end)).filter(
    (line) => line.split(/\s+/u).length >= 3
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
  const ran = yield* host.run(APT, { timeoutMs: ASK_MS });

  const rebootRequired = yield* fs
    .exists(path.join(host.rootDir, "var", "run", "reboot-required"))
    .pipe(Effect.orElseSucceed(() => false));

  return ran.code === 0
    ? { ...aptPendingOf(ran.stdout), rebootRequired }
    : null;
});

const dnf = Effect.gen(function* () {
  const host = yield* Host;
  const pending = yield* host.run(DNF_PENDING, { timeoutMs: ASK_MS });

  if (pending.code !== 0 && pending.code !== DNF_HAS_UPDATES) {
    return null;
  }

  const security = yield* host.run(DNF_SECURITY, { timeoutMs: ASK_MS });

  if (security.code !== 0) {
    return null;
  }

  const restarting = yield* host.run(DNF_RESTARTING, { timeoutMs: ASK_MS });

  return {
    pending: dnfPendingOf(pending.stdout),
    security: dnfSecurityOf(security.stdout),
    rebootRequired: restarting.code === 1,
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

let changes = 0;

/** Has the reader ask the package manager at its next read, since what it has to install changed. */
export const askUpdatesAgain = Effect.sync(() => {
  changes += 1;
});

/**
 * A reader of what this machine's package manager, apt or dnf, has to install, which asks it at
 * most once in `UPDATES_EVERY_MS`, or at the next read after `askUpdatesAgain`, and gives its last
 * answer in between, with when it asked. A machine with another package manager, or one that does
 * not answer, gives null.
 *
 * dnf is asked from its cache alone (`-C`), one command after another, so the hourly look never
 * reaches the network and never holds dnf's lock while it refreshes metadata, which a person's own
 * `dnf` would wait on. Its counts are as fresh as the machine's own last metadata refresh, such as
 * the one `dnf-makecache.timer` makes.
 */
export const updatesReader = () => {
  let last: {
    readonly at: number;
    readonly changes: number;
    readonly updates: Updates | null;
  } | null = null;

  return Effect.gen(function* () {
    const now = yield* Clock.currentTimeMillis;

    if (
      last !== null &&
      last.changes === changes &&
      now - last.at < UPDATES_EVERY_MS
    ) {
      return last.updates;
    }

    const before = changes;
    const asked = yield* askHere;
    const checkedAt = DateTime.formatIso(DateTime.makeUnsafe(now));
    const updates = asked === null ? null : { ...asked, checkedAt };
    last = { updates, at: now, changes: before };

    return updates;
  });
};
