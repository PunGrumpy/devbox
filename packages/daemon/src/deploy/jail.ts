import { BackupFailed } from "@devbox/machine/backup-run.ts";
import { Host, isWithin } from "@devbox/machine/host.ts";
import { Effect } from "effect";

/** The one unit devboxd's sandboxes run in, so two never run at once and one left behind is found. */
export const JAIL_UNIT = "devboxd-backup.service";

const SYSTEM = ["/usr", "-/bin", "-/sbin", "-/lib", "-/lib64"];

// WARNING: never the whole of /etc/ssl or /etc/pki: a container that swaps a folder for a link while restic reads it gets what is in here into its backup, and those hold private keys.
const CERTIFICATES = [
  "-/etc/ssl/certs",
  "-/etc/ssl/cert.pem",
  "-/etc/ssl/ca-bundle.pem",
  "-/etc/pki/tls/certs",
  "-/etc/pki/ca-trust",
  "-/etc/ca-certificates",
];

const NETWORK = [
  ...CERTIFICATES,
  "-/etc/resolv.conf",
  "-/etc/hosts",
  "-/etc/nsswitch.conf",
];

const SAFE_PATH = /^(?:\/[A-Za-z0-9._@+-]+)+$/u;

const SAID_BYTES = 1024 * 1024;

const AFTER_LIMIT_MS = 60_000;

const STOP_MS = 100_000;

/** What of the machine a command in a sandbox gets. */
export interface Jail {
  /** The paths it reads. */
  readonly reads: readonly string[];
  /** The paths it reads and writes. */
  readonly writes: readonly string[];
  /** The file its environment is in, which gives it the network too, or null for neither. */
  readonly envFile: string | null;
  readonly limitMs: number;
}

const bound = (paths: readonly string[]) =>
  Effect.gen(function* () {
    const wrong = paths.find((each) => !SAFE_PATH.test(each));

    return wrong === undefined
      ? paths
      : yield* new BackupFailed({
          message: `devboxd backs up from no path like ${JSON.stringify(wrong)}`,
        });
  });

/** What to run and to read for this devboxd to start again inside a sandbox, as a binary alone can. */
export const selfInJail = Effect.gen(function* () {
  const {
    self: [binary = "", ...script],
  } = yield* Host;

  if (script.length > 0) {
    return yield* new BackupFailed({
      message: "a devboxd that runs from a checkout backs nothing up",
      hint: "Bun finds a checkout's packages through /proc, which the sandbox does not have. Install the devboxd binary",
    });
  }

  return { binary, reads: isWithin("/usr", binary) ? [] : [binary] };
});

/** Stops the sandbox an earlier devboxd left running, and does nothing where there is none. */
export const stopJail = Effect.flatMap(Host, (host) =>
  Effect.asVoid(
    host.run(["systemctl", "stop", JAIL_UNIT], { timeoutMs: STOP_MS })
  )
);

const letGo = Effect.flatMap(Host, (host) =>
  host.run(["systemctl", "stop", "--no-block", JAIL_UNIT])
);

/**
 * Runs `argv` as root where nothing of the machine is but its programs and what `jail` names, each
 * at its own path, and gives how it went. A container writes what is in a volume, and may swap a
 * folder for a link while root walks it, so a link, a journal or a database in there leads only to
 * what the sandbox holds: no file of the machine's, no other process, no device and no socket.
 */
export const jailed = (
  argv: readonly string[],
  { envFile, limitMs, reads, writes }: Jail
) =>
  Effect.gen(function* () {
    const host = yield* Host;
    const readable = yield* bound(reads);
    const writable = yield* bound(writes);

    const properties = [
      "TemporaryFileSystem=/:ro",
      `BindReadOnlyPaths=${[...SYSTEM, ...(envFile === null ? [] : NETWORK), ...readable].join(" ")}`,
      `BindPaths=${writable.join(" ")}`,
      "PrivateTmp=yes",
      "PrivateDevices=yes",
      "NoNewPrivileges=yes",
      "CapabilityBoundingSet=CAP_DAC_OVERRIDE CAP_CHOWN CAP_FOWNER",
      `RuntimeMaxSec=${Math.ceil(limitMs / 1000)}`,
      "Nice=10",
      "OOMScoreAdjust=500",
      envFile === null ? "PrivateNetwork=yes" : `EnvironmentFile=${envFile}`,
    ];

    const ran = yield* host
      .run(
        [
          "systemd-run",
          `--unit=${JAIL_UNIT}`,
          "--description=A backup of a project's folders, for devboxd",
          "--quiet",
          "--collect",
          "--wait",
          "--pipe",
          "--setenv=HOME=/tmp",
          ...properties.map((property) => `--property=${property}`),
          "--",
          ...argv.map((arg) => arg.replaceAll("$", "$$$$")),
        ],
        { limitBytes: SAID_BYTES, timeoutMs: limitMs + AFTER_LIMIT_MS }
      )
      .pipe(Effect.onInterrupt(() => letGo));

    return ran.code === 0 || ran.stderr.trim() !== ""
      ? ran
      : {
          ...ran,
          stderr: `it said nothing. See journalctl -u ${JAIL_UNIT}`,
        };
  });
