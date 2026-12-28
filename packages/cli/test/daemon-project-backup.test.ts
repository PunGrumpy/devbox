import { Database } from "bun:sqlite";
import { beforeAll, describe, expect, test } from "bun:test";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { open } from "node:fs/promises";
import path from "node:path";

import { whyOf } from "@devbox/daemon/backup-why.ts";
import {
  backupsOf,
  DUE_MS,
  isDue,
  SPREAD_MS,
} from "@devbox/daemon/deploy/backing-up.ts";
import {
  backupEnvFile,
  backupFiles,
  environmentFile,
} from "@devbox/daemon/deploy/backup-files.ts";
import { LOCK_LOOK_MS, LOCK_WAIT_MS } from "@devbox/machine/backup-run.ts";
import {
  BACKUP_RUNNING,
  NO_BACKUP,
  NO_DATA,
  NO_PROJECT,
} from "@devbox/machine/project.ts";
import type { ProjectSpec } from "@devbox/machine/project.ts";
import { workedAt } from "@devbox/machine/vitals.ts";
import { Deferred, Effect, Fiber } from "effect";
import { TestClock } from "effect/testing";

import { makeSqlite } from "./support/backup.ts";
import { write } from "./support/files.ts";
import { makeMachine } from "./support/host.ts";
import {
  askBackup,
  backedServer,
  backedUp,
  backedUpBefore,
  beforeSetUp,
  BUCKET,
  folderOf,
  KEEPING,
  PASSWORD,
  rested,
  setUpBackups,
} from "./support/project-backup.ts";
import type { BackedServer } from "./support/project-backup.ts";
import { aSecond, daemon, errorIn, WEB } from "./support/projects.ts";
import type { Hub } from "./support/projects.ts";
import { devboxd, runWith } from "./support/run.ts";

const API: ProjectSpec = {
  ...KEEPING,
  name: "api",
  domains: ["api.example.com"],
};

const DAY_MS = 24 * 60 * 60_000;

const HOUR_MS = 60 * 60_000;

const NIGHT_MS = 20.5 * HOUR_MS;

const settledWith = (
  server: BackedServer,
  hub: Hub,
  ...specs: readonly ProjectSpec[]
) =>
  beforeSetUp(
    server,
    Effect.forEach(
      specs,
      (spec) => Effect.andThen(hub.settle(spec), hub.settled(spec.name)),
      { discard: true }
    )
  );

const uploads = ({ jails }: BackedServer) =>
  jails.filter(({ argv }) => argv[0] === "restic").map(({ argv }) => argv);

const tagsOf = (server: BackedServer) =>
  uploads(server).map((argv) => argv[argv.indexOf("--tag") + 1]);

const filedUnder = ({ bare }: BackedServer) =>
  bare
    .filter(([program, verb]) => program === "restic" && verb === "tag")
    .map((argv) => argv[argv.indexOf("--set") + 1]);

const cli = async (server: BackedServer, ...args: readonly string[]) =>
  await devboxd(server.m, [
    "backup",
    ...args,
    "--etc",
    server.etc,
    "--state",
    server.state,
  ]);

const failing = (stderr: string) => () =>
  Effect.succeed({ stderr, code: 1, stdout: "" });

describe("a backup a hub asks for", () => {
  test("is refused, and not shown, while nobody set backups up on the machine", async () => {
    const server = backedServer();

    const { value } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        yield* settledWith(server, hub, KEEPING);
        const asked = yield* askBackup(hub);

        return { asked, project: yield* hub.project() };
      })
    );

    expect(value.asked.status).toBe(409);
    expect(errorIn(value.asked.text)).toBe(NO_BACKUP);
    expect(value.project.backup).toBeNull();
    expect(server.jails).toEqual([]);
  });

  test("starts at once, shows that it runs, and then when it ended", async () => {
    const server = backedServer();
    setUpBackups(server);

    const { value } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        yield* settledWith(server, hub, KEEPING);
        const before = yield* hub.project();
        const asked = yield* askBackup(hub);
        const during = yield* hub.project();
        const after = yield* rested(hub);

        return { after, asked, before, during };
      })
    );

    expect(value.before.backup).toEqual({
      last: { last: "never" },
      running: false,
    });
    expect(value.asked.status).toBe(200);
    expect(value.asked.text).toBe('{"backingUp":"web"}');
    expect(value.during.backup?.running).toBe(true);
    expect(value.after).toMatchObject({ last: { last: "ok" }, running: false });
  });

  test("tells the hub that it started and that it ended", async () => {
    const server = backedServer();
    setUpBackups(server);

    const { value } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        yield* settledWith(server, hub, KEEPING);
        yield* hub.changed;
        yield* askBackup(hub);
        yield* hub.changed;
        yield* rested(hub);

        return yield* Effect.as(hub.changed, "told");
      })
    );

    expect(value).toBe("told");
  });

  test("is refused while one of that project runs, and waits its turn behind another's", async () => {
    const server = backedServer();
    setUpBackups(server);
    backedUpBefore(server, "web", "api");
    let release: (() => void) | undefined;

    const { value } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        yield* settledWith(server, hub, KEEPING, API);
        server.inJail = () =>
          release === undefined
            ? Effect.promise(async () => {
                const held = Promise.withResolvers<null>();
                release = () => {
                  held.resolve(null);
                };

                await held.promise;

                return { code: 0, stderr: "", stdout: "" };
              })
            : undefined;
        yield* askBackup(hub);
        yield* aSecond;
        const again = yield* askBackup(hub);
        const other = yield* askBackup(hub, "api");
        yield* aSecond;
        const waiting = server.jails.length;
        const { backup } = yield* hub.project("api");
        release?.();
        yield* rested(hub);
        yield* rested(hub, "api");

        return { again, backup, other, waiting };
      })
    );

    expect(value.again.status).toBe(409);
    expect(errorIn(value.again.text)).toBe(BACKUP_RUNNING);
    expect(value.other.status).toBe(200);
    expect(value.backup?.running).toBe(true);
    expect(value.waiting).toBe(1);
    expect(tagsOf(server)).toEqual([
      "project-web.partial",
      "project-api.partial",
    ]);
  });

  test("is refused for a project with no folder, and for none at all", async () => {
    const server = backedServer();
    setUpBackups(server);

    const { value } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        yield* settledWith(server, hub, WEB);

        return {
          bare: yield* askBackup(hub),
          none: yield* askBackup(hub, "nobody"),
        };
      })
    );

    expect(errorIn(value.bare.text)).toBe(NO_DATA);
    expect(errorIn(value.none.text)).toBe(NO_PROJECT);
  });
});

describe("what restic is told", () => {
  test("each project's snapshots carry its own tag and the machine's name, and are pruned by both", async () => {
    const server = backedServer();
    setUpBackups(server);
    backedUpBefore(server, "web", "api");

    await daemon(server, (hub) =>
      Effect.gen(function* () {
        yield* settledWith(server, hub, KEEPING, API);
        yield* backedUp(hub);
        yield* backedUp(hub, "api");
      })
    );

    expect(tagsOf(server)).toEqual([
      "project-web.partial",
      "project-api.partial",
    ]);
    expect(filedUnder(server)).toEqual(["project-web", "project-api"]);
    expect(uploads(server)[0]).toContain(folderOf(server));
    expect(uploads(server)[0]).not.toContain(folderOf(server, "api"));
    expect(
      server.bare
        .filter(([program, verb]) => program === "restic" && verb === "forget")
        .map((argv) => argv.slice(2, 8))
    ).toEqual(
      ["project-web", "project-api"].map((tag) => [
        "--host",
        "box-1.example.internal",
        "--tag",
        tag,
        "--group-by",
        "host,tags",
      ])
    );
  });

  test("the password and keys reach it, and stand in no command, log or file left behind", async () => {
    const server = backedServer();
    setUpBackups(server);

    const { err } = await daemon(server, (hub) =>
      Effect.andThen(settledWith(server, hub, KEEPING), backedUp(hub))
    );

    const upload = server.jails.find(({ argv }) => argv[0] === "restic");
    const said = JSON.stringify(server.m.calls) + err;

    expect(upload?.env).toMatchObject({
      AWS_SECRET_ACCESS_KEY: "made-up-key",
      RESTIC_PASSWORD: PASSWORD,
      RESTIC_REPOSITORY: "s3:https://acct.storage.example.com/projects/box",
    });
    expect(said).not.toContain("made-up");
    expect(said).not.toContain("storage.example.com");
    expect(
      readdirSync(backupFiles(server, "web").dir).filter(
        (name) => name !== "begun"
      )
    ).toEqual(["last.json"]);
  });

  test("a password in a file of its own is read by devboxd, so the sandbox needs no such file", async () => {
    const server = backedServer();
    const file = path.join(server.etc, "backup/restic-password");
    setUpBackups(
      server,
      `RESTIC_REPOSITORY=rest:https://backups.example.com/\nRESTIC_PASSWORD_FILE=${file}\n`
    );
    writeFileSync(file, `${PASSWORD}\n`, { mode: 0o600 });

    await daemon(server, (hub) =>
      Effect.andThen(settledWith(server, hub, KEEPING), backedUp(hub))
    );

    const upload = server.jails.find(({ argv }) => argv[0] === "restic");

    expect(upload?.env.RESTIC_PASSWORD).toBe(PASSWORD);
    expect(upload?.env.RESTIC_PASSWORD_FILE).toBeUndefined();
    expect(upload?.properties.join(" ")).not.toContain(file);
  });

  test("an environment file gives systemd each value as it is", () => {
    expect(environmentFile({ A: 'x "y" $HOME `z` \\ w', B: "" })).toBe(
      'A="x \\"y\\" \\$HOME \\`z\\` \\\\ w"\nB=""\n'
    );
  });
});

const failed = async (server: BackedServer, before = 0) =>
  await daemon(server, (hub) =>
    Effect.gen(function* () {
      yield* settledWith(server, hub, KEEPING);

      for (let i = 0; i < before; i += 1) {
        yield* backedUp(hub);
      }

      server.inJail = failing(
        'Fatal: Get "https://acct.storage.example.com/projects/?location=": lookup acct.storage.example.com: no such host\nrepository s3:https://acct.storage.example.com/projects/box, key made-up-key\u001B[31m\n'
      );

      return yield* backedUp(hub);
    })
  );

describe("a backup that fails", () => {
  test("says so, keeps when the last one worked, and says why in the log without the repository or a key", async () => {
    const server = backedServer();
    setUpBackups(server);
    const { err, value } = await failed(server, 1);

    expect(value?.last.last).toBe("failed");
    expect(value === null || workedAt(value.last)).toMatch(/^1970-/u);
    expect(err).toContain("the backup of project web failed:");
    expect(err).toContain("no such host");
    expect(err).not.toContain("storage.example.com");
    expect(err).not.toContain("made-up-key");
    expect(err).not.toContain("\u001B");
  });

  test("prunes nothing", async () => {
    const server = backedServer();
    setUpBackups(server);
    await failed(server);

    expect(server.bare.some((argv) => argv.includes("forget"))).toBe(false);
  });

  test.each([
    ["RESTIC_REPOSITORY=sftp:user@host:/srv\n", 0o600, "does not back up to"],
    ["RESTIC_REPOSITORY=backups\n", 0o600, "does not back up to"],
    [`${BUCKET}not a line\n`, 0o600, "line 6"],
    [BUCKET, 0o644, "others than root may open"],
    [
      `${BUCKET}RESTIC_PASSWORD_FILE=/nowhere/password\n`,
      0o600,
      "cannot read /nowhere/password",
    ],
  ])(
    "for want of an env file it can use, and says what is wrong: %#",
    async (text, mode, why) => {
      const server = backedServer();
      setUpBackups(server, text);
      chmodSync(backupEnvFile(server), mode);

      const { err, value } = await daemon(server, (hub) =>
        Effect.andThen(settledWith(server, hub, KEEPING), backedUp(hub))
      );

      expect(value?.last.last).toBe("failed");
      expect(err).toContain(why);
      expect(server.jails).toEqual([]);
    }
  );

  test("for want of restic, and says what to install", async () => {
    const server = backedServer();
    setUpBackups(server);
    server.m.binaries.delete("restic");

    const { err } = await daemon(server, (hub) =>
      Effect.andThen(settledWith(server, hub, KEEPING), backedUp(hub))
    );

    expect(err).toContain("apt-get install restic");
  });

  test.each([
    [
      "s3:storage.example.com/box-backups/web",
      "dial tcp: lookup storage.example.com on 127.0.0.53:53: no such host",
      "dial tcp: lookup [hidden] on [hidden]:53: no such host",
    ],
    [
      "s3:https://box-backups.storage.example.com:9000/box-backups",
      "dial tcp 203.0.113.7:9000: connection refused",
      "dial tcp [hidden]:9000: connection refused",
    ],
    [
      "b2:box-backups:web",
      "bucket box-backups not found",
      "bucket [hidden] not found",
    ],
    [
      "rest:https://me:word@backups.example.com:8000/",
      "read tcp [2001:db8::1]:44->[2001:db8::7]:8000: backups.example.com reset",
      "read tcp [hidden]:44->[hidden]:8000: [hidden] reset",
    ],
  ])("says nothing of where %s is", (repository, said, shown) => {
    expect(whyOf({ message: said }, { RESTIC_REPOSITORY: repository })).toBe(
      shown
    );
  });

  test("hides a repository that is a folder too", () => {
    expect(
      whyOf(
        { hint: "Is there a repository at /srv/backups?", message: "restic" },
        { RESTIC_REPOSITORY: "/srv/backups" }
      )
    ).toBe("restic: Is there a repository at [hidden]?");
  });
});

const LOCKED_OUT = {
  code: 1,
  stderr: "unable to create lock: repository is already locked by PID 7",
  stdout: "",
};

const locksHeld = Effect.forEach(
  Array.from({ length: LOCK_WAIT_MS / LOCK_LOOK_MS + 2 }),
  () => Effect.andThen(TestClock.adjust(LOCK_LOOK_MS), aSecond),
  { discard: true }
);

describe("a repository another machine is using", () => {
  test("is waited for, and the backup is then made", async () => {
    const server = backedServer();
    setUpBackups(server);
    let tries = 0;

    const { value } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        yield* settledWith(server, hub, KEEPING);
        server.inJail = (argv) => {
          tries += argv[0] === "restic" ? 1 : 0;

          return argv[0] === "restic" && tries < 3
            ? Effect.succeed(LOCKED_OUT)
            : undefined;
        };

        return yield* backedUp(hub);
      })
    );

    expect(value?.last.last).toBe("ok");
    expect(tries).toBe(3);
  });

  test("is waited for too when it is asked what it holds, before the first backup here", async () => {
    const server = backedServer();
    const { respond } = server.m;
    let refused = 0;

    server.repo.exists = true;
    server.m.respond = (argv, env) => {
      if (argv[1] !== "snapshots" || refused === 2) {
        return respond(argv, env);
      }

      refused += 1;

      return LOCKED_OUT;
    };

    const { value } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        yield* settledWith(server, hub, KEEPING);
        setUpBackups(server);

        for (let round = 0; round < 3; round += 1) {
          yield* TestClock.adjust(LOCK_LOOK_MS);
        }

        return yield* rested(hub);
      })
    );

    expect(value?.last.last).toBe("ok");
    expect(refused).toBe(2);
  });

  test("fails the backup only after half an hour, and not one that merely could not prune", async () => {
    const server = backedServer();
    setUpBackups(server);
    const { respond } = server.m;

    const { err, value } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        yield* settledWith(server, hub, KEEPING);
        let tries = 0;

        server.inJail = (argv) => {
          if (argv[0] !== "restic") {
            return;
          }

          tries += 1;

          return Effect.succeed(LOCKED_OUT);
        };

        yield* askBackup(hub);
        yield* locksHeld;
        const held = yield* rested(hub);
        server.inJail = () => {};

        server.m.respond = (argv, env) =>
          argv[1] === "forget" ? LOCKED_OUT : respond(argv, env);

        yield* askBackup(hub);
        yield* locksHeld;

        return { held, tries, unpruned: yield* rested(hub) };
      })
    );

    expect(value.tries).toBe(LOCK_WAIT_MS / LOCK_LOOK_MS + 1);
    expect(value.held?.last.last).toBe("failed");
    expect(value.unpruned?.last.last).toBe("ok");
    expect(err).toContain("old backups go after the next one");
  });

  test("holds up no whole backup for long, which is then made again under the project's own tag", async () => {
    const server = backedServer();
    setUpBackups(server);
    const { respond } = server.m;
    let tries = 0;

    server.m.respond = (argv, env) => {
      tries += argv[1] === "tag" ? 1 : 0;

      return argv[1] === "tag" || argv[1] === "forget"
        ? LOCKED_OUT
        : respond(argv, env);
    };

    const { value } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        yield* settledWith(server, hub, KEEPING);
        yield* askBackup(hub);
        yield* locksHeld;

        return yield* rested(hub);
      })
    );

    expect(value?.last.last).toBe("ok");
    expect(tagsOf(server)).toEqual(["project-web.partial", "project-web"]);
    expect(tries).toBe(60_000 / LOCK_LOOK_MS + 1);
  });

  test("still has a backup that missed a file set apart, when it was made again under the project's own tag", async () => {
    const server = backedServer();
    setUpBackups(server);
    const { respond } = server.m;
    let isLocked = true;

    server.m.respond = (argv, env) =>
      isLocked && argv[1] === "tag" ? LOCKED_OUT : respond(argv, env);

    server.inJail = (argv) => {
      if (argv.includes("project-web") && argv[1] === "backup") {
        isLocked = false;

        return Effect.succeed({
          code: 3,
          stderr: "open a.txt: permission denied",
          stdout: respond(argv)?.stdout ?? "",
        });
      }
    };

    const { value } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        yield* settledWith(server, hub, KEEPING);

        return yield* backedUp(hub);
      })
    );

    expect(value?.last.last).toBe("failed");
    expect(server.repo.kept.map(({ tag }) => tag)).toEqual([
      "project-web.partial",
      "project-web.partial",
    ]);
  });
});

const untagged = async (server: BackedServer) => {
  setUpBackups(server);

  const { err, value } = await daemon(server, (hub) =>
    Effect.andThen(settledWith(server, hub, KEEPING), backedUp(hub))
  );

  return { err, last: value?.last.last };
};

describe("a backup restic could not tag", () => {
  test("is a failed one when restic says nothing of it, and the log says which tag is missing", async () => {
    const server = backedServer();
    server.repo.keepsTags = true;
    const { err, last } = await untagged(server);

    expect(last).toBe("failed");
    expect(err).toContain(
      "restic could not give the snapshot 00000001 the tag project-web"
    );
  });

  test("is a failed one with what restic said of it", async () => {
    const server = backedServer();
    const { respond } = server.m;

    server.m.respond = (argv, env) =>
      argv[1] === "tag"
        ? { code: 1, stderr: "Fatal: the storage took no write", stdout: "" }
        : respond(argv, env);

    const { err, last } = await untagged(server);

    expect(last).toBe("failed");
    expect(err).toContain("the storage took no write");
  });
});

describe("what a run that was killed leaves", () => {
  test("goes at the next one, whichever project that is of", async () => {
    const server = backedServer();
    setUpBackups(server);
    const { dir } = backupFiles(server, "gone");
    write(path.join(dir, "restic.env"), "RESTIC_PASSWORD=made-up");
    write(path.join(dir, "verify-a1b2/app.db"), "a copy");
    write(path.join(dir, "work/sqlite/app.db"), "a copy");
    write(path.join(dir, "last.json"), "{}");

    await daemon(server, (hub) =>
      Effect.andThen(settledWith(server, hub, KEEPING), backedUp(hub))
    );

    expect(readdirSync(dir)).toEqual(["last.json"]);
  });
});

describe("the backup of each night", () => {
  test.each([
    ["never backed up", null, NIGHT_MS + 1, true],
    ["backed up since the night began", NIGHT_MS + 5, NIGHT_MS + 10, false],
    ["backed up the day before", NIGHT_MS - 5, NIGHT_MS + 10, true],
    ["not yet night", 10, NIGHT_MS - 1, false],
    ["off for three nights", 10, 3 * DAY_MS, true],
    ["a clock that was ahead", 9 * DAY_MS, DAY_MS, true],
  ])("%s", (_, ended, now, due) => {
    expect(isDue(ended, now, 0)).toBe(due);
  });

  test("runs once a night for each project, one after another, and not for one with no folder", async () => {
    const server = backedServer();
    setUpBackups(server);

    const nights = await daemon(server, (hub) =>
      Effect.gen(function* () {
        yield* TestClock.setTime(NIGHT_MS - HOUR_MS);
        yield* settledWith(server, hub, KEEPING, API, {
          ...WEB,
          name: "bare",
          domains: ["bare.example.com"],
          data: [],
        });
        const counts: number[] = [];

        const lookTwice = Effect.gen(function* () {
          for (let look = 0; look < 6; look += 1) {
            yield* TestClock.adjust(DUE_MS);
            yield* rested(hub);
            yield* rested(hub, "api");
          }

          counts.push(uploads(server).length);
        });

        yield* lookTwice;
        yield* lookTwice;

        for (const night of [0, 1]) {
          yield* TestClock.setTime(night * DAY_MS + NIGHT_MS + SPREAD_MS);
          yield* lookTwice;
        }

        return counts;
      })
    );

    expect(nights.value).toEqual([2, 2, 4, 6]);
    expect(new Set(filedUnder(server))).toEqual(
      new Set(["project-api", "project-web"])
    );
  });

  test("one that devboxd was stopped in is no backup, is not running after, and is made up at the next start", async () => {
    const server = backedServer();
    setUpBackups(server);

    await daemon(server, (hub) =>
      Effect.gen(function* () {
        yield* settledWith(server, hub, KEEPING);
        server.inJail = failing("");
        yield* askBackup(hub);
        yield* aSecond;
      })
    );

    expect(existsSync(backupFiles(server, "web").last)).toBe(false);

    server.inJail = () => Effect.never;
    await daemon(server, (hub) =>
      Effect.andThen(hub.settled(), Effect.andThen(askBackup(hub), aSecond))
    );

    expect(server.bare.at(-1)).toEqual([
      "systemctl",
      "stop",
      "--no-block",
      "devboxd-backup.service",
    ]);
    expect(existsSync(backupFiles(server, "web").last)).toBe(false);

    server.inJail = () => {};

    const { value } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        const first = yield* hub.project();
        yield* aSecond;
        yield* TestClock.adjust(DUE_MS);
        yield* aSecond;

        return { first, made: yield* rested(hub) };
      })
    );

    expect(value.first.backup).toEqual({
      last: { last: "never" },
      running: false,
    });
    expect(value.made?.last.last).toBe("ok");
  });
});

const ALWAYS = [
  "TemporaryFileSystem=/:ro",
  "PrivateDevices=yes",
  "NoNewPrivileges=yes",
  "CapabilityBoundingSet=CAP_DAC_OVERRIDE CAP_CHOWN CAP_FOWNER",
];

describe("a volume, whose content a container chose", () => {
  test("is only ever opened in a sandbox that holds nothing else of the machine's", async () => {
    const server = backedServer();
    setUpBackups(server);

    await daemon(server, (hub) =>
      Effect.gen(function* () {
        yield* settledWith(server, hub, KEEPING);
        makeSqlite(path.join(folderOf(server), "app.db"), 2);
        yield* backedUp(hub);
      })
    );

    const folder = folderOf(server);
    const [snapshots, upload] = server.jails;

    expect(
      server.bare.filter((argv) => argv[0] !== "systemd-run").flat()
    ).not.toContainEqual(expect.stringContaining(folder));
    expect(server.jails).toHaveLength(2);

    for (const jail of server.jails) {
      expect(ALWAYS.filter((each) => !jail.properties.includes(each))).toEqual(
        []
      );
      expect(jail.properties.join(" ")).not.toContain(server.etc);
    }

    const system = upload?.properties
      .find((each) => each.startsWith("BindReadOnlyPaths="))
      ?.split(/[ =]/u);

    expect(system).toContain("-/etc/ssl/certs");
    expect(system).not.toContain("-/etc/ssl");
    expect(system).not.toContain("-/etc/pki");
    expect(snapshots?.properties).toContain("PrivateNetwork=yes");
    expect(snapshots?.env).toEqual({});
    expect(
      upload?.properties.find((each) => each.startsWith("BindReadOnlyPaths="))
    ).toContain(` ${folder}`);
    expect(
      upload?.properties.find((each) => each.startsWith("BindPaths="))
    ).not.toContain(folder);
  });

  test("a devboxd that cannot start again in the sandbox says so, and opens nothing", async () => {
    const server = backedServer();
    server.m.self = ["/usr/bin/bun", "/srv/devbox/packages/daemon/src/main.ts"];
    setUpBackups(server);

    const { err, value } = await daemon(server, (hub) =>
      Effect.andThen(settledWith(server, hub, KEEPING), backedUp(hub))
    );

    expect(value?.last.last).toBe("failed");
    expect(err).toContain("runs from a checkout backs nothing up");
    expect(server.jails).toEqual([]);
  });

  test("a mountpoint systemd would read as more than one path is refused", async () => {
    const server = backedServer();
    setUpBackups(server);
    const { respond } = server.m;
    server.m.respond = (argv, env) =>
      argv[1] === "volume" && argv[2] === "inspect"
        ? { code: 0, stderr: "", stdout: "/srv/a:/etc /b\n" }
        : respond(argv, env);

    const { err, value } = await daemon(server, (hub) =>
      Effect.andThen(settledWith(server, hub, KEEPING), backedUp(hub))
    );

    expect(value?.last.last).toBe("failed");
    expect(err).toContain("devboxd backs up from no path like");
    expect(server.jails).toEqual([]);
  });
});

describe("how a backup stands", () => {
  const m = makeMachine();
  const last = path.join(m.base, "last.json");

  beforeAll(() => {
    Bun.spawnSync(["mkfifo", last]);
  });

  test("is not the result of the one before when it ends while devboxd reads that", async () => {
    const { value } = await runWith(
      m,
      Effect.scoped(
        Effect.gen(function* () {
          const ends = yield* Deferred.make<boolean>();
          const ended = yield* Deferred.make<boolean>();
          let changes = 0;

          const backups = yield* backupsOf(
            { etc: m.base, state: m.base },
            {
              what: "project",
              last: () => last,
              backUp: () => Effect.asVoid(Deferred.await(ends)),
            },
            Effect.suspend(() => {
              changes += 1;

              return changes === 2
                ? Deferred.succeed(ended, true)
                : Effect.void;
            })
          );

          yield* backups.start("web");
          const standing = yield* Effect.forkChild(backups.standing("web"));

          const reading = yield* Effect.promise(
            async () => await open(last, "w")
          );

          yield* Deferred.succeed(ends, true);
          yield* Deferred.await(ended);

          yield* Effect.promise(async () => {
            await reading.write(
              '{"last":"ok","at":"2026-12-26T20:30:00.000Z"}'
            );
            await reading.close();
          });

          return yield* Fiber.join(standing);
        })
      )
    );

    expect(value).toMatchObject({ last: { last: "ok" }, running: true });
  });
});

describe("devboxd backup", () => {
  test.each([
    { asked: "run web" },
    { asked: "verify web" },
    { asked: "restore web /nowhere" },
  ])("$asked is root's", async ({ asked }) => {
    const server = backedServer();
    server.m.uid = 1000;
    const { code, err } = await cli(server, ...asked.split(" "));

    expect(code).not.toBe(0);
    expect(err).toContain("must run as root");
    expect(server.jails).toEqual([]);
  });

  test("a snapshot or a project that would read as a flag reaches nothing", async () => {
    const server = backedServer();
    setUpBackups(server);
    const target = path.join(server.m.base, "restored");

    const snapshot = await cli(
      server,
      "restore",
      "web",
      target,
      "--snapshot=--delete"
    );

    const project = await cli(server, "run", "../web");

    expect(snapshot.err).toContain("--delete is not a snapshot id");
    expect(project.code).not.toBe(0);
    expect(server.bare).toEqual([]);
    expect(existsSync(target)).toBe(false);
  });

  test("run refuses while another backup runs, and records nothing", async () => {
    const server = backedServer();
    setUpBackups(server);

    const { value } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        yield* settledWith(server, hub, KEEPING);
        server.inJail = () => Effect.never;
        yield* askBackup(hub);
        yield* aSecond;

        return yield* Effect.promise(
          async () => await cli(server, "run", "web")
        );
      })
    );

    expect(value.code).not.toBe(0);
    expect(value.err).toContain("another backup runs");
    expect(existsSync(backupFiles(server, "web").last)).toBe(false);
  });
});

const rows = (file: string) => {
  const db = new Database(file, { readonly: true });

  try {
    return db.query("select count(*) as n from t").get();
  } finally {
    db.close();
  }
};

const SECRET = "the machine's own secret";
const OTHERS = "not web's";
const DATABASE = "db/$HOME [1].db";

const contentsUnder: (dir: string) => readonly string[] = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const at = path.join(dir, entry.name);

    if (entry.isDirectory()) {
      return contentsUnder(at);
    }

    return entry.isFile() ? [readFileSync(at, "latin1")] : [];
  });

const fillWithTraps = (server: BackedServer) => {
  const folder = folderOf(server);
  const secret = path.join(server.m.base, "secret");
  makeSqlite(path.join(secret, "host.db"), 5);
  write(path.join(secret, "key"), SECRET);
  write(path.join(folder, "uploads/a file.txt"), "kept");
  symlinkSync(secret, path.join(folder, "link"));
  symlinkSync(path.join(secret, "host.db"), path.join(folder, "linked.db"));
  Bun.spawnSync(["mkfifo", path.join(folder, "pipe.db")]);
};

const openLive = (server: BackedServer) => {
  const file = path.join(folderOf(server), DATABASE);
  makeSqlite(file, 3, true);
  chmodSync(file, 0o640);
  const db = new Database(file);
  db.run("pragma journal_mode = wal");
  db.run("insert into t values (99)");

  return db;
};

const throughRealTools = async () => {
  const server = backedServer(true);
  const target = path.join(server.m.base, "restored");
  mkdirSync(target, { mode: 0o755 });
  setUpBackups(
    server,
    `RESTIC_REPOSITORY=${path.join(server.m.base, "repository")}\nRESTIC_PASSWORD=${PASSWORD}\n`
  );
  backedUpBefore(server, "web", "api");

  const nights = await daemon(server, (hub) =>
    Effect.gen(function* () {
      yield* settledWith(server, hub, KEEPING, API);
      fillWithTraps(server);
      write(path.join(folderOf(server, "api"), "other.txt"), OTHERS);
      const live = openLive(server);
      yield* backedUp(hub);
      const web = yield* backedUp(hub);
      const api = yield* backedUp(hub, "api");
      live.close();
      write(
        path.join(folderOf(server, "api"), "broken.db"),
        `SQLite format 3\0${"x".repeat(4096)}`
      );

      return { api, web, broken: yield* backedUp(hub, "api") };
    })
  );

  server.docker.answers = false;
  const restored = await cli(server, "restore", "web", target);
  const verified = await cli(server, "verify", "web");
  const again = await cli(server, "restore", "web", target);

  return {
    ...nights,
    again,
    restored,
    server,
    target,
    verified,
    back: path.join(target, folderOf(server)),
  };
};

const REPOSITORY = "repository";

const realServer = (repository?: string) => {
  const server = backedServer(true);
  const at = repository ?? path.join(server.m.base, REPOSITORY);
  setUpBackups(
    server,
    `RESTIC_REPOSITORY=${at}\nRESTIC_PASSWORD=${PASSWORD}\n`
  );

  return { server, at };
};

const isRoot = process.getuid?.() === 0;

const isMissing = Bun.which("restic") === null || Bun.which("sqlite3") === null;

const restoredFrom = async (server: BackedServer) => {
  const target = path.join(server.m.base, "restored");
  const { code } = await cli(server, "restore", "web", target);

  return { code, target };
};

const onNewMachine = async () => {
  const { at, server: old } = realServer();

  await daemon(old, (hub) =>
    Effect.gen(function* () {
      yield* settledWith(old, hub, KEEPING);
      write(path.join(folderOf(old), "kept.txt"), "kept");
      yield* backedUp(hub);
    })
  );

  const { server } = realServer(at);

  const { err, value } = await daemon(server, (hub) =>
    Effect.andThen(settledWith(server, hub, KEEPING), backedUp(hub))
  );

  const { target } = await restoredFrom(server);
  const byHand = await cli(server, "run", "web");

  const { value: after } = await daemon(server, (hub) =>
    Effect.andThen(hub.settled(), backedUp(hub))
  );

  return { after, byHand, err, target, value };
};

const withUnreadable = async () => {
  const { server } = realServer();

  const { err, value } = await daemon(server, (hub) =>
    Effect.gen(function* () {
      yield* settledWith(server, hub, KEEPING);
      const file = path.join(folderOf(server), "kept.txt");
      write(file, "kept");
      yield* backedUp(hub);
      chmodSync(file, 0);

      return yield* backedUp(hub);
    })
  );

  const { target } = await restoredFrom(server);

  return { err, target, value };
};

const NAMED_ODDLY = ["app.db", "deep/b.sqlite-shm", "lone.db-wal"];

const withOddNames = async () => {
  const { server } = realServer();
  const folder = folderOf(server);

  const { value } = await daemon(server, (hub) =>
    Effect.gen(function* () {
      yield* settledWith(server, hub, KEEPING);
      const made = path.join(server.m.base, "made.db");
      makeSqlite(made, 1);

      for (const name of [...NAMED_ODDLY, "app.db-wal"]) {
        write(path.join(folder, name), "");
        copyFileSync(made, path.join(folder, name));
      }

      return yield* backedUp(hub);
    })
  );

  const verified = await cli(server, "verify", "web");
  const { code, target } = await restoredFrom(server);

  return { code, folder, target, value, verified };
};

const allOfThem = async () => {
  const [moved, odd, unread] = await Promise.all([
    onNewMachine(),
    withOddNames(),
    withUnreadable(),
  ]);

  return { moved, odd, unread };
};

describe.skipIf(isMissing)("with this computer's restic and sqlite3", () => {
  let went: Awaited<ReturnType<typeof throughRealTools>>;
  let latest: Awaited<ReturnType<typeof allOfThem>>;

  beforeAll(async () => {
    [went, latest] = await Promise.all([throughRealTools(), allOfThem()]);
  }, 60_000);

  test("each project's backup works, beside a live database, links out of the volume and a pipe", () => {
    expect(went.value.web?.last.last).toBe("ok");
    expect(went.value.api?.last.last).toBe("ok");
  });

  test("a restore needs no docker, and brings back what a live database held, with its mode", () => {
    const database = path.join(went.back, DATABASE);

    expect(went.restored.err).toContain("put back 1 sqlite snapshot");
    expect(went.restored.code).toBe(0);
    expect(rows(database)).toEqual({ n: 4 });
    expect(statSync(database).mode % 0o1000).toBe(0o640);
    expect(
      readFileSync(path.join(went.back, "uploads/a file.txt"), "utf-8")
    ).toBe("kept");
  });

  test("a restore holds nothing a link led to and nothing of another project, and only root opens it", () => {
    const contents = contentsUnder(went.target);

    expect(contents.some((text) => text.includes("kept"))).toBe(true);
    expect(contents.some((text) => text.includes(SECRET))).toBe(false);
    expect(contents.some((text) => text.includes(OTHERS))).toBe(false);
    expect(statSync(went.target).mode % 0o1000).toBe(0o700);
  });

  test("a restore into a folder that holds something is refused", () => {
    expect(went.again.code).not.toBe(0);
    expect(went.again.err).toContain("is not empty");
  });

  test("verify opens each database of the latest backup", () => {
    expect(went.verified.err).toContain("verify ok: 1 sqlite file");
    expect(went.verified.code).toBe(0);
  });

  test("a file that is no database behind its header fails the backup, and the log says which", () => {
    expect(went.value.broken?.last.last).toBe("failed");
    expect(went.err).toContain("broken.db");
    expect(went.err).not.toContain("repository/");
  });

  test("a backup is not made by itself of a new machine's empty folders, where the repository has the old one's", () => {
    const { after, byHand, err, target, value } = latest.moved;

    expect(value?.last.last).toBe("failed");
    expect(err).toContain("that this machine did not make");
    expect(contentsUnder(target)).toContain("kept");
    expect(byHand.code).toBe(0);
    expect(after?.last.last).toBe("ok");
  });

  test.skipIf(isRoot)(
    "a backup is set apart when restic could not read every file",
    () => {
      const { err, target, value } = latest.unread;

      expect(value?.last.last).toBe("failed");
      expect(err).toContain("under the tag project-web.partial");
      expect(contentsUnder(target)).toContain("kept");
    }
  );

  test("a backup holds a database with a sidecar's name, and verify counts it", () => {
    const { code, folder, target, value, verified } = latest.odd;

    expect(value?.last.last).toBe("ok");
    expect(verified.err).toContain("verify ok: 3 sqlite files");
    expect(code).toBe(0);
    expect(
      NAMED_ODDLY.filter((name) => existsSync(path.join(target, folder, name)))
    ).toEqual(NAMED_ODDLY);
  });
});

describe.skipIf(isRoot)("a restore into a folder of another user's", () => {
  test("is refused", async () => {
    const { server } = realServer();
    const { code, err } = await cli(server, "restore", "web", "/usr");

    expect(code).not.toBe(0);
    expect(err).toContain("/usr belongs to another user");
  });
});
