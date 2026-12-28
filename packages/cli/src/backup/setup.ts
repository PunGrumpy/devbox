import path from "node:path";

import {
  backupKeyHere,
  changeBackupKey,
  hasBackupTimer,
  startBackupHere,
} from "@devbox/daemon/backup-here.ts";
import { whyWithoutPaths } from "@devbox/daemon/backup-why.ts";
import { writeSecret } from "@devbox/daemon/dial.ts";
import { onceUnlocked, isLockedOut } from "@devbox/machine/backup-run.ts";
import {
  BACKUP_UNOPENED,
  MOST_SEALED_CHARS,
  NO_BACKUP_SETTINGS,
  NO_BACKUP_TIMER,
  openPlace,
  repositoryIn,
  SETUP_CODES,
  SETUP_STEPS,
} from "@devbox/machine/backup-settings.ts";
import type {
  BackupPlace,
  SetupStop,
} from "@devbox/machine/backup-settings.ts";
import {
  backupPaths,
  namesRepository,
  parseEnv,
} from "@devbox/machine/backup.ts";
import { lastSetUp } from "@devbox/machine/config.ts";
import { Host, TIMED_OUT } from "@devbox/machine/host.ts";
import type { Ran } from "@devbox/machine/host.ts";
import { Http } from "@devbox/machine/http.ts";
import { Locations } from "@devbox/machine/locations.ts";
import { lockFile } from "@devbox/machine/lock.ts";
import { Output } from "@devbox/machine/output.ts";
import type { AbsolutePath } from "@devbox/machine/paths.ts";
import { shellQuote } from "@devbox/machine/settings.ts";
import { writeNew } from "@devbox/machine/write-whole.ts";
import {
  DateTime,
  Effect,
  FileSystem,
  Option,
  Result,
  Runtime,
  Schema,
  Stdio,
} from "effect";

import { aptInstall } from "../machine/apt.ts";
import { pipedIn } from "../stdin.ts";
import { ensureConfig } from "./config.ts";

/** What stopped a machine's backups from being turned on. Its exit code says which of `SETUP_CODES` it is. */
export class SetupStopped extends Schema.TaggedError<SetupStopped>()(
  "SetupStopped",
  {
    code: Schema.Number,
    message: Schema.String,
    hint: Schema.optional(Schema.String),
  }
) {
  override get [Runtime.errorExitCode]() {
    return this.code;
  }
}

const stopped = (why: SetupStop, message: string, hint?: string) =>
  new SetupStopped({ code: SETUP_CODES[why], message, hint });

const unwritten = (error: { readonly message: string }) =>
  stopped("unwritten", `the settings could not be kept: ${error.message}`);

type Env = Readonly<Record<string, string>>;

const envOf = (place: BackupPlace) =>
  ({
    RESTIC_REPOSITORY: repositoryIn(place),
    RESTIC_PASSWORD: place.password,
    RESTIC_PASSWORD_FILE: "",
    RESTIC_PASSWORD_COMMAND: "",
    RESTIC_REPOSITORY_FILE: "",
    AWS_ACCESS_KEY_ID: place.keyId,
    AWS_SECRET_ACCESS_KEY: place.secret,
    AWS_DEFAULT_REGION: place.region,
  }) satisfies Env;

const TOOLS = ["restic", "sqlite3"];

const needTools = Effect.gen(function* () {
  const host = yield* Host;

  const missing = yield* Effect.filter(TOOLS, (name) =>
    Effect.map(host.which(name), (found) => !found)
  );

  if (missing.length === 0) {
    return;
  }

  const named = missing.join(" and ");

  const byHand = `run \`sudo apt-get install ${missing.join(" ")}\` on this machine, then try again`;

  if (
    !(yield* host.which("apt-get")) ||
    (yield* host.run(["sudo", "-n", "true"])).code !== 0
  ) {
    return yield* stopped(
      "no-tools",
      `this machine has no ${missing.join(" and no ")}, and devbox needs apt and passwordless sudo to install what is missing`,
      byHand
    );
  }

  for (const argv of aptInstall(missing)) {
    const ran = yield* host.run(argv, { inherit: true });

    if (ran.code !== 0) {
      return yield* stopped("no-tools", `apt did not install ${named}`, byHand);
    }
  }
});

const WRONG_PASSWORD = 12;

const NO_REPOSITORY = 10;

/**
 * What restic found out of a repository it was asked to open: it opens, there is none there yet, or
 * what stands in the way. Restic learned to exit with a code for some of these in 0.17, so its words
 * tell them apart too.
 */
export const foundBy = ({ code, stderr }: Ran) => {
  if (code === 0) {
    return "opens";
  }

  if (isLockedOut({ code, stderr, stdout: "" })) {
    return "opens";
  }

  if (code === WRONG_PASSWORD || /wrong password|no key found/iu.test(stderr)) {
    return "wrong-password";
  }

  if (
    /access ?denied|invalidaccesskeyid|access key id|signature|\b40[13]\b/iu.test(
      stderr
    )
  ) {
    return "keys-refused";
  }

  if (/bucket does not exist|nosuchbucket/iu.test(stderr)) {
    return "no-bucket";
  }

  if (
    code === NO_REPOSITORY ||
    stderr.includes("Is there a repository at the following location?")
  ) {
    return "new";
  }

  return code === TIMED_OUT ||
    /no such host|connection refused|timeout|unreachable|no route|certificate/iu.test(
      stderr
    )
    ? "no-answer"
    : "storage";
};

const STOPS = {
  "wrong-password": {
    message: "the password does not open the backups that are there",
    hint: "use the password those backups were made with, or another bucket",
  },
  "keys-refused": {
    message: "the storage refused the keys for this bucket",
    hint: "check the bucket's name, and that the keys may read and write in it",
  },
  "no-bucket": {
    message: "the storage has no bucket with that name",
    hint: "make the bucket, or check its name",
  },
  "no-answer": {
    message: "no storage answered at that address",
    hint: "check the address, and that this machine reaches the internet",
  },
} as const;

const ANSWER_MS = 10_000;

const TRY_MS = 45_000;

const addressIn = (repository: string) =>
  /^s3:(?<address>https:\/\/[^/]+)/iu.exec(repository)?.groups?.address;

const tryStorage = (env: Env) =>
  Effect.gen(function* () {
    const host = yield* Host;
    const http = yield* Http;
    const address = addressIn(env.RESTIC_REPOSITORY ?? "");

    if (
      address !== undefined &&
      Option.isNone(yield* http.request(address, { method: "GET" }, ANSWER_MS))
    ) {
      return yield* stopped(
        "no-answer",
        STOPS["no-answer"].message,
        STOPS["no-answer"].hint
      );
    }

    const ask = (argv: readonly string[]) =>
      onceUnlocked({ env }, host.run(argv, { env, timeoutMs: TRY_MS }), 0);

    const probe = yield* ask(["restic", "cat", "config"]);

    const last =
      foundBy(probe) === "new" ? yield* ask(["restic", "init"]) : probe;

    const found = foundBy(last);

    if (found === "opens") {
      return;
    }

    if (found === "new" || found === "storage") {
      return yield* stopped(
        "storage",
        whyWithoutPaths(
          { message: "restic could not open the storage", hint: last.stderr },
          env
        )
      );
    }

    return yield* stopped(found, STOPS[found].message, STOPS[found].hint);
  });

const PASSWORD_FILE = "restic-password";

const stampNow = Effect.map(DateTime.now, (now) =>
  DateTime.formatIso(now).replaceAll(/[-:]|(?:\.\d+Z$)/gu, "")
);

const MOST_BESIDE = 20;

const writeBeside = (file: string, text: string) =>
  Effect.gen(function* () {
    const stamped = `${file}-${yield* stampNow}`;

    const names = Array.from({ length: MOST_BESIDE }, (_, at) =>
      at === 0 ? stamped : `${stamped}-${at + 1}`
    );

    for (const name of names) {
      if (yield* writeNew(name, text)) {
        return name;
      }
    }

    return yield* stopped(
      "unwritten",
      `${stamped} and the names after it are taken, so nothing was changed`,
      "move those files elsewhere, then try again"
    );
  });

const passwordFileFor = (dir: string, password: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;

    const names = (yield* fs.readDirectory(dir)).filter(
      (name) => name === PASSWORD_FILE || name.startsWith(`${PASSWORD_FILE}-`)
    );

    for (const name of names.toSorted()) {
      const file = path.join(dir, name);
      const kept = yield* fs.readFileString(file).pipe(Effect.option);

      if (Option.exists(kept, (text) => text.trim() === password)) {
        return file;
      }
    }

    const first = path.join(dir, PASSWORD_FILE);
    const text = `${password}\n`;

    return (yield* writeNew(first, text))
      ? first
      : yield* writeBeside(first, text);
  });

const envText = (
  place: BackupPlace,
  passwordFile: string,
  host: string | undefined
) =>
  [
    "# Written by devbox for the hub's Backups page.",
    `RESTIC_REPOSITORY=${shellQuote(repositoryIn(place))}`,
    `RESTIC_PASSWORD_FILE=${shellQuote(passwordFile)}`,
    `AWS_ACCESS_KEY_ID=${shellQuote(place.keyId)}`,
    `AWS_SECRET_ACCESS_KEY=${shellQuote(place.secret)}`,
    `AWS_DEFAULT_REGION=${shellQuote(place.region)}`,
    ...(host === undefined || host === ""
      ? []
      : [`RESTIC_HOST=${shellQuote(host)}`]),
    "",
  ].join("\n");

const keep = (home: AbsolutePath, place: BackupPlace) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const out = yield* Output;
    const paths = backupPaths(home);

    yield* ensureConfig(home);

    const text = yield* fs.readFileString(paths.env);
    const { values } = parseEnv(text);
    const isAnother = values.RESTIC_REPOSITORY !== repositoryIn(place);
    const passwordFile = yield* passwordFileFor(paths.dir, place.password);
    const next = envText(place, passwordFile, values.RESTIC_HOST);

    if (namesRepository({ values }) && text !== next) {
      const before = yield* writeBeside(paths.env, text);
      yield* out.log(
        `the settings used until now are in ${before}. The backups they made stay where they are`
      );
    }

    yield* changeBackupKey(home);
    yield* writeSecret(yield* fs.realPath(paths.env), next);

    if (isAnother) {
      yield* fs.remove(paths.last, { force: true });
      yield* fs.remove(paths.notes, { force: true });
    }
  }).pipe(
    Effect.mapError((error) =>
      error instanceof SetupStopped ? error : unwritten(error)
    )
  );

const opened = (home: string, sealed: string) =>
  Effect.gen(function* () {
    const key = yield* backupKeyHere(home);

    const place = Option.isNone(key)
      ? Result.fail(BACKUP_UNOPENED)
      : yield* Effect.promise(async () => await openPlace(key.value, sealed));

    return yield* Result.match(place, {
      onFailure: (why) => stopped("unopened", why),
      onSuccess: Effect.succeed,
    });
  });

const keptEnv = (home: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;

    const text = yield* fs
      .readFileString(backupPaths(home).env)
      .pipe(Effect.orElseSucceed(() => ""));

    const { values } = parseEnv(text);

    return namesRepository({ values })
      ? values
      : yield* stopped("unopened", NO_BACKUP_SETTINGS);
  });

const upAgain = (home: string) =>
  Effect.gen(function* () {
    const host = yield* Host;

    const flags = Option.match(yield* lastSetUp(home), {
      onNone: () => [],
      onSome: ({ up }) => up,
    });

    const ran = yield* host.run([...host.self, "up", ...flags], {
      inherit: true,
    });

    if (ran.code !== 0) {
      return yield* stopped(
        "up",
        `the settings are kept, and devbox up ended with status ${ran.code}`,
        "run `devbox up` on this machine to see why, then try again"
      );
    }
  });

/**
 * Turns nightly backups on with the settings a hub's page sealed to this machine, which it reads from
 * its input, or with the ones kept here where that is empty. It tries them first, and changes nothing
 * unless they open. Restic makes the repository where there is none, since a bucket that is not there
 * looks like an empty one until then. An address nothing answers at is told before restic is asked,
 * which asks such a one again for minutes.
 *
 * Everything it writes before the env file changes nothing yet, and that file is replaced whole, so a
 * machine that dies halfway backs up to where it did. The key goes before it, so sealed settings are
 * kept once at most. A password file and an env file that were there both stay, since each may be all
 * that opens older backups. Then `devbox up` puts the timer in place, and the first backup starts.
 */
export const setUpBackups = Effect.scoped(
  Effect.gen(function* () {
    const { home } = yield* Locations;
    const stdio = yield* Stdio.Stdio;
    const out = yield* Output;
    const fs = yield* FileSystem.FileSystem;
    const paths = backupPaths(home);

    yield* Effect.acquireRelease(
      lockFile(paths.settingUp).pipe(
        Effect.mapError((error) =>
          stopped(
            "unwritten",
            error.held
              ? "another process is setting up backups here"
              : error.message
          )
        )
      ),
      (lock) =>
        Effect.sync(() => {
          lock.close();
        })
    );

    const sealed = (yield* stdio.stdinIsTerminal)
      ? ""
      : yield* pipedIn(MOST_SEALED_CHARS);

    const place =
      sealed === ""
        ? Option.none<BackupPlace>()
        : Option.some(yield* opened(home, sealed));

    const env = Option.isSome(place)
      ? envOf(place.value)
      : yield* keptEnv(home);

    yield* out.line(SETUP_STEPS.opened);
    yield* needTools;
    yield* tryStorage(env);
    yield* out.line(SETUP_STEPS.tried);

    if (Option.isSome(place)) {
      yield* keep(home, place.value);
    }

    yield* fs
      .remove(paths.turnedOff, { force: true })
      .pipe(Effect.mapError(unwritten));
    yield* out.line(SETUP_STEPS.kept);
    yield* upAgain(home);

    if (!(yield* hasBackupTimer(home))) {
      return yield* stopped(
        "no-timer",
        NO_BACKUP_TIMER,
        "the settings are kept. Run `devbox backup run` from cron"
      );
    }

    if (!(yield* startBackupHere(home))) {
      return yield* stopped(
        "not-started",
        "the timer is on, and systemd did not start the first backup",
        "it runs tonight, or run `devbox backup run` on this machine now"
      );
    }

    yield* out.line(SETUP_STEPS.started);
  })
);
