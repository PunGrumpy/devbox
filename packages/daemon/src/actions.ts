import path from "node:path";

import { SnapshotId } from "@devbox/machine/backup-plan.ts";
import {
  BACKUP_ACT_REFUSED,
  BACKUP_NOT_STARTED,
  BACKUP_SETTINGS_REFUSED,
  BACKUP_STILL_ON,
  BACKUP_UNOPENED,
  isBackupAct,
  NO_BACKUP_SETTINGS,
  NO_BACKUP_TIMER,
  openPlace,
  SNAPSHOT_REFUSED,
} from "@devbox/machine/backup-settings.ts";
import type { BackupAct } from "@devbox/machine/backup-settings.ts";
import type { BoardRead } from "@devbox/machine/board-read.ts";
import {
  CLEAN_BUSY,
  CLEAN_LIST_OLD,
  CLEAN_NO_LINE,
  CLEAN_NOT_LOOKED,
  CLEAN_REFUSED,
  cleanAskOf,
} from "@devbox/machine/clean-ask.ts";
import { lastSetUp } from "@devbox/machine/config.ts";
import { logReadOf } from "@devbox/machine/fields.ts";
import { currentTools } from "@devbox/machine/had.ts";
import { Host } from "@devbox/machine/host.ts";
import { Http } from "@devbox/machine/http.ts";
import { Output } from "@devbox/machine/output.ts";
import { Pairing, pairingUrl } from "@devbox/machine/pair.ts";
import { isSettingUp } from "@devbox/machine/setting-up.ts";
import type { SignInState } from "@devbox/machine/sign-in.ts";
import {
  ALREADY_RUNNING,
  moment,
  NO_SUCH_RUN,
  NOT_RECORDED,
  PAIR_MS,
  RUN_NOT_STARTED,
} from "@devbox/machine/signed.ts";
import type { Do, Fields } from "@devbox/machine/signed.ts";
import {
  ASIDE_FAILED,
  ASIDE_HALFWAY,
  ASIDE_REFUSED,
  ASIDE_TAKEN,
  asideAskOf,
} from "@devbox/machine/skill-aside.ts";
import type { AsideAsk, AsideTold } from "@devbox/machine/skill-aside.ts";
import {
  LINK_REFUSED,
  linkAskOf,
  LINKS_UNREADABLE,
  LINKS_UNWRITTEN,
} from "@devbox/machine/skill-link.ts";
import type { LinkAsk, LinkTold } from "@devbox/machine/skill-link.ts";
import {
  SKILLS_CHANGED,
  SKILLS_REFUSED,
  skillsAskOf,
} from "@devbox/machine/skills-list.ts";
import type { SkillsPage } from "@devbox/machine/skills-list.ts";
import type { CleanPage, Storage } from "@devbox/machine/storage.ts";
import { userManagerEnv } from "@devbox/machine/systemd.ts";
import {
  isTunnelToken,
  isTunnelUrl,
  tunnelTokenFile,
  withTunnel,
} from "@devbox/machine/tunnel.ts";
import type {
  AppStatus,
  Backup,
  BackupSetup,
  Chosen,
  Copying,
  Devbox,
  Doctor,
  DotfilesHere,
  Installed,
  Installing,
  Os,
  OtherAgents,
  Rex,
  Run,
  RunWhat,
  SelfKind,
  SkillsHere,
  UnitStatus,
  Users,
  Vitals,
} from "@devbox/machine/vitals.ts";
import { Effect, FileSystem, Option, Result, Schema } from "effect";

import { choicesOf, keepingOthers, withChoices } from "./apply.ts";
import {
  backupKeyHere,
  backupSetupHere,
  hasBackupTimer,
  startBackupHere,
  stopBackupsHere,
} from "./backup-here.ts";
import { readBoard } from "./board.ts";
import { clearInput, namedIn } from "./clean.ts";
import type { CleanReader, ClearAsk, Unfit } from "./clean.ts";
import { copyAskOf, copyInput } from "./copy.ts";
import { writeSecret } from "./dial.ts";
import { installingOf, installOf, scriptOf, sshArgv } from "./install.ts";
import type { Install } from "./install.ts";
import { forgetHub } from "./leave.ts";
import { readLog } from "./log.ts";
import type { LogChunk } from "./log.ts";
import { looksHere } from "./looks.ts";
import { anyRunning, beginRun, dataOf, runsDir } from "./runs.ts";
import type { RunFiles } from "./runs.ts";
import type { NotLinked, NotMoved, SkillsReader } from "./skills.ts";

/** What a spoke or a workspace agent answers a request with, as JSON. */
export type ReplyBody =
  | { readonly error: string }
  | { readonly asked: true }
  | { readonly asked: true; readonly run: string }
  | { readonly left: true }
  | LogChunk
  | BoardRead
  | { readonly url: string }
  | { readonly nonce: string }
  | { readonly signIn: SignInState }
  | { readonly looking: true }
  | { readonly looked: string }
  | CleanPage
  | AsideTold
  | SkillsPage
  | LinkTold
  | {
      readonly kind: SelfKind;
      readonly vitals: Vitals;
      readonly trusts: readonly string[];
      readonly rex: Rex | null;
      readonly apps: readonly AppStatus[];
      readonly chosen: Chosen;
      readonly installed: Installed;
      readonly runs: readonly Run[];
      readonly settingUp: boolean;
      readonly units: readonly UnitStatus[];
      /** Left out of the answer where no backups are set up. */
      readonly backup: Backup | undefined;
      readonly backupSetup: BackupSetup;
      readonly copying: Copying;
      readonly devbox: Devbox;
      /** Left out of the answer on a machine with no os-release. */
      readonly os: Os | undefined;
      /** Left out of the answer without t3os, and before its doctor has answered. */
      readonly doctor: Doctor | undefined;
      /** Left out of the answer on a Mac. */
      readonly users: Users | undefined;
      /** Null for none from a hub. Left out of the answer where the machine cannot tell. */
      readonly dotfiles: DotfilesHere | null | undefined;
      /** Left out of the answer where devbox cannot see the machine's processes. */
      readonly otherAgents: OtherAgents | undefined;
      readonly skills: SkillsHere;
      /** Left out of the answer where devbox cannot look at what fills the machine, as on a Mac. */
      readonly storage: Storage | undefined;
    };

/** A status and the body that goes with it. */
export interface Reply {
  readonly status: number;
  readonly body: ReplyBody;
}

export const reply = (status: number, body: ReplyBody) =>
  ({ status, body }) satisfies Reply;

export const refuse = (status: number, error: string) =>
  reply(status, { error });

/** What a spoke or an agent answers, with 400, to a request it has no action for. The hub reads it as "update it". */
export const NOT_DONE = "this spoke does not do that";

/** What an action takes from a request whose signature was checked. */
export interface Asked {
  readonly fields: Fields;
  /** Whether it also sent a field this build does not know, which is not in `fields`. */
  readonly hasMore: boolean;
  /** The trusted hub key that signed it. */
  readonly key: string;
  readonly via: "http" | "socket";
  /** The hub the machine reports to, which an install names and a leave over the socket forgets. */
  readonly hubUrl: Option.Option<string>;
}

export type Action = (
  asked: Asked
) => Effect.Effect<Reply, never, FileSystem.FileSystem | Host>;

/** What the actions need of whoever runs them. */
export interface ActionsOptions {
  readonly home: string;
  /** What the lines it says begin with, such as spoke. */
  readonly who: string;
  /** Stops trusting `key` here, once a leave it signed forgot its hub. */
  readonly untrust: (key: string) => void;
  readonly cleanReader: CleanReader;
  readonly skillsReader: SkillsReader;
}

const saveToken = (home: string, token: string) =>
  writeSecret(tunnelTokenFile(home), token).pipe(Effect.option);

const removeToken = (home: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    yield* fs.remove(tunnelTokenFile(home), { force: true });
  }).pipe(Effect.option);

const Paired = Schema.fromJsonString(Pairing);

const singleFlight = <A>(whileRunning: A) => {
  let running = false;

  return <E, R>(run: Effect.Effect<A, E, R>) =>
    Effect.suspend(() => {
      if (running) {
        return Effect.succeed(whileRunning);
      }

      running = true;

      return run.pipe(
        Effect.ensuring(
          Effect.sync(() => {
            running = false;
          })
        ),
        Effect.uninterruptible
      );
    });
};

const UNFIT = {
  malformed: refuse(400, CLEAN_REFUSED),
  "not-looked": refuse(409, CLEAN_NOT_LOOKED),
  old: refuse(409, CLEAN_LIST_OLD),
  "no-such-line": refuse(409, CLEAN_NO_LINE),
} as const satisfies Record<Unfit, Reply>;

const NOT_LINKED = {
  "no-place": refuse(400, LINK_REFUSED),
  busy: refuse(409, ALREADY_RUNNING),
  changed: refuse(409, SKILLS_CHANGED),
  unreadable: refuse(409, LINKS_UNREADABLE),
  unwritten: refuse(500, LINKS_UNWRITTEN),
} as const satisfies Record<NotLinked, Reply>;

const NOT_MOVED = {
  ...NOT_LINKED,
  "no-place": refuse(400, ASIDE_REFUSED),
  taken: refuse(409, ASIDE_TAKEN),
  failed: refuse(500, ASIDE_FAILED),
  halfway: refuse(500, ASIDE_HALFWAY),
} as const satisfies Record<NotMoved, Reply>;

const SETTLE_EVERY = "1 minute";

const FORGET_AGAIN_MS = 60 * 60 * 1000;

/**
 * What a hub may ask the workspace for, by name, each its action: start a run of `devbox up` or
 * `devbox update`, publish or unpublish T3 Code, pair, install devbox on another machine over ssh,
 * add what another machine has, read a run's log or the Board, back up what agents remember, look at
 * what can be cleared, list it and clear what of it a person picked, list the skills, link them for more accounts, take one off and put it back, and leave. One
 * run at a time: a second while one goes is refused. One that was taken goes to its end, though the
 * socket it came over drops. For as long as the scope lasts, the machine also looks by itself, as
 * `looksHere` says.
 */
export const actionsHere = ({
  cleanReader,
  home,
  who,
  skillsReader,
  untrust,
}: ActionsOptions) =>
  Effect.gen(function* () {
    const out = yield* Output;
    const computer = yield* Host;
    const http = yield* Http;

    const busy = refuse(409, ALREADY_RUNNING);
    const oneRunAtATime = singleFlight(busy);

    const begin = (
      data: string,
      what: RunWhat,
      install: Installing | undefined,
      spawn: (
        run: RunFiles
      ) => Effect.Effect<boolean, never, FileSystem.FileSystem | Host>
    ) =>
      Effect.gen(function* () {
        if (yield* anyRunning(runsDir(data))) {
          return Result.fail<Reply>(busy);
        }

        const run = yield* beginRun(data, what, install).pipe(Effect.option);

        if (Option.isNone(run)) {
          return Result.fail<Reply>(refuse(500, RUN_NOT_STARTED));
        }

        return (yield* spawn(run.value))
          ? Result.succeed<RunFiles>(run.value)
          : Result.fail<Reply>(refuse(500, RUN_NOT_STARTED));
      });

    const spawned = (
      run: RunFiles,
      argv: readonly string[],
      env: Readonly<Record<string, string>>,
      input: string
    ) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const stdin = `${run.log}.in`;

        return yield* writeSecret(stdin, input).pipe(
          Effect.andThen(
            computer.spawnDetached(argv, {
              env,
              stdin,
              log: run.log,
              exit: run.exit,
            })
          ),
          Effect.as(true),
          Effect.orElseSucceed(() => false),
          Effect.ensuring(fs.remove(stdin, { force: true }).pipe(Effect.ignore))
        );
      });

    const start = (
      what: RunWhat,
      said: string,
      args: (up: readonly string[], run: RunFiles) => readonly string[],
      prepare: Effect.Effect<
        Option.Option<Reply>,
        never,
        FileSystem.FileSystem
      >,
      input = ""
    ) =>
      Effect.gen(function* () {
        const setUp = yield* lastSetUp(home);

        if (Option.isNone(setUp)) {
          return refuse(409, NOT_RECORDED);
        }

        const { data, up } = setUp.value;

        if (yield* anyRunning(runsDir(data))) {
          return busy;
        }

        const failed = yield* prepare;

        if (Option.isSome(failed)) {
          return failed.value;
        }

        const env = yield* userManagerEnv;

        const begun = yield* begin(data, what, undefined, (run) => {
          const argv = [...computer.self, ...args(up, run)];

          return input === ""
            ? Effect.as(
                computer.spawnDetached(argv, {
                  env,
                  log: run.log,
                  exit: run.exit,
                }),
                true
              )
            : spawned(run, argv, env, input);
        });

        if (Result.isFailure(begun)) {
          return begun.failure;
        }

        yield* out.log(`${who}: ${said}`);

        return reply(202, { asked: true, run: begun.success.id });
      });

    const nothingFirst = Effect.succeed(Option.none<Reply>());

    const update = () =>
      oneRunAtATime(
        start(
          "update",
          "the hub asked for an update, running devbox update",
          () => ["update"],
          nothingFirst
        )
      );

    const tunnel = ({ fields: { token, url } }: Asked) => {
      if (token === undefined || !isTunnelToken(token)) {
        return Effect.succeed(
          refuse(400, "a tunnel request needs a tunnel token")
        );
      }

      if (url === undefined || !isTunnelUrl(url)) {
        return Effect.succeed(
          refuse(
            400,
            "a tunnel request needs an https origin with nothing after the host name"
          )
        );
      }

      return oneRunAtATime(
        start(
          "tunnel",
          `the hub asked to publish this machine at ${url}, running devbox up again`,
          (up) => ["up", ...withTunnel(up, Option.some(url))],
          Effect.map(saveToken(home, token), (saved) =>
            Option.isSome(saved)
              ? Option.none()
              : Option.some(
                  refuse(500, "this spoke could not save the tunnel token")
                )
          )
        )
      );
    };

    const untunnel = () =>
      oneRunAtATime(
        start(
          "untunnel",
          "the hub asked to take this machine off the internet, running devbox up again",
          (up) => ["up", ...withTunnel(up, Option.none())],
          Effect.map(removeToken(home), (removed) =>
            Option.isSome(removed)
              ? Option.none()
              : Option.some(
                  refuse(500, "this spoke could not delete the tunnel token")
                )
          )
        )
      );

    const apply = ({ fields }: Asked) =>
      Result.match(choicesOf(fields), {
        onFailure: (why) => Effect.succeed(refuse(400, why)),
        onSuccess: (choices) =>
          oneRunAtATime(
            Effect.gen(function* () {
              const had = yield* currentTools(home, yield* dataOf(home)).pipe(
                Effect.provideService(Output, out)
              );

              const kept = keepingOthers(choices, fields, had);

              return yield* start(
                "apply",
                "the hub asked to change what this machine has, running devbox up again",
                (up) => ["up", ...withChoices(up, kept)],
                nothingFirst
              );
            })
          ),
      });

    const pair = () =>
      Effect.gen(function* () {
        const ran = yield* computer.run(
          [...computer.self, "pair", "--json", "--label", "hub"],
          {
            timeoutMs: PAIR_MS,
          }
        );

        const pairing = Schema.decodeUnknownOption(Paired)(ran.stdout.trim());

        if (ran.code !== 0 || Option.isNone(pairing)) {
          return refuse(502, "devbox pair gave no pairing link");
        }

        yield* out.log(`${who}: the hub asked for a pairing link`);

        return reply(200, { url: pairingUrl(pairing.value) });
      });

    const installing = (install: Install, script: string) =>
      Effect.gen(function* () {
        const data = yield* dataOf(home);
        const env = yield* userManagerEnv;

        const begun = yield* begin(
          data,
          "install",
          installingOf(install),
          (run) => spawned(run, sshArgv(install), env, script)
        );

        if (Result.isFailure(begun)) {
          return begun.failure;
        }

        yield* out.log(
          `${who}: the hub asked to install devbox on ${install.user}@${install.host} as ${install.name}, running ssh`
        );

        return reply(202, { asked: true, run: begun.success.id });
      });

    const install = ({ fields, key, hubUrl }: Asked) =>
      Result.match(
        Result.flatMap(installOf(fields), (asked) =>
          Result.map(
            scriptOf(asked, { trust: key, hubUrl }),
            (script) => [asked, script] as const
          )
        ),
        {
          onFailure: (why) => Effect.succeed(refuse(400, why)),
          onSuccess: ([asked, script]) =>
            oneRunAtATime(installing(asked, script)),
        }
      );

    const setUpBackups = (settings: string) =>
      start(
        "backup",
        "the hub asked to turn nightly backups on, running devbox backup setup",
        () => ["backup", "setup"],
        nothingFirst,
        settings
      );

    const turnBackupsOn = (settings: string | undefined) =>
      Effect.gen(function* () {
        const { place, timer } = yield* backupSetupHere(home);

        if (timer === "none") {
          return refuse(409, NO_BACKUP_TIMER);
        }

        if (settings === undefined) {
          return place === null
            ? refuse(409, NO_BACKUP_SETTINGS)
            : yield* setUpBackups("");
        }

        const key = yield* backupKeyHere(home);

        if (Option.isNone(key)) {
          return refuse(409, BACKUP_UNOPENED);
        }

        const opened = yield* Effect.promise(
          async () => await openPlace(key.value, settings)
        );

        return Result.isFailure(opened)
          ? refuse(
              opened.failure === BACKUP_SETTINGS_REFUSED ? 400 : 409,
              opened.failure
            )
          : yield* setUpBackups(settings);
      });

    const runBackup = Effect.gen(function* () {
      const { off, place } = yield* backupSetupHere(home);

      if (place === null || off) {
        return refuse(409, NO_BACKUP_SETTINGS);
      }

      if (!(yield* hasBackupTimer(home))) {
        return refuse(409, NO_BACKUP_TIMER);
      }

      if (!(yield* startBackupHere(home))) {
        return refuse(502, BACKUP_NOT_STARTED);
      }

      yield* out.log(`${who}: the hub asked for a backup, started one`);

      return reply(202, { asked: true });
    });

    const restoreBackup = (snapshot: string | undefined) =>
      Effect.gen(function* () {
        const id = Schema.decodeUnknownOption(SnapshotId)(snapshot);

        if (Option.isNone(id)) {
          return refuse(400, SNAPSHOT_REFUSED);
        }

        if ((yield* backupSetupHere(home)).place === null) {
          return refuse(409, NO_BACKUP_SETTINGS);
        }

        return yield* start(
          "restore",
          `the hub asked to bring snapshot ${id.value} back, running devbox backup restore`,
          (_, run) => [
            "backup",
            "restore",
            path.join(home, `restored-${run.id}`),
            "--snapshot",
            id.value,
          ],
          nothingFirst
        );
      });

    const turnBackupsOff = Effect.gen(function* () {
      if ((yield* backupSetupHere(home)).place === null) {
        return refuse(409, NO_BACKUP_SETTINGS);
      }

      if (!(yield* hasBackupTimer(home))) {
        return refuse(409, NO_BACKUP_TIMER);
      }

      if (yield* anyRunning(runsDir(yield* dataOf(home)))) {
        return busy;
      }

      if (!(yield* stopBackupsHere(home))) {
        return refuse(502, BACKUP_STILL_ON);
      }

      yield* out.log(`${who}: the hub asked to turn nightly backups off`);

      return reply(200, { asked: true });
    });

    const backupMemory = ({ fields: { act, settings, snapshot } }: Asked) => {
      if (!isBackupAct(act)) {
        return Effect.succeed(refuse(400, BACKUP_ACT_REFUSED));
      }

      const acts = {
        "turn-on": turnBackupsOn(settings),
        run: runBackup,
        restore: restoreBackup(snapshot),
        "turn-off": turnBackupsOff,
      } satisfies Record<BackupAct, Effect.Effect<Reply, never, unknown>>;

      return oneRunAtATime(acts[act]);
    };

    const copy = ({ fields }: Asked) =>
      Result.match(copyAskOf(fields), {
        onFailure: (why) => Effect.succeed(refuse(400, why)),
        onSuccess: (asked) =>
          oneRunAtATime(
            start(
              "copy",
              "the hub asked to add what another machine has, running devbox copy",
              () => ["copy"],
              nothingFirst,
              copyInput(asked)
            )
          ),
      });

    const looks = yield* looksHere({ cleanReader, home, who });

    const beginLook = Effect.gen(function* () {
      if (yield* anyRunning(runsDir(yield* dataOf(home)))) {
        return busy;
      }

      yield* looks.begin;

      return reply(202, { looking: true });
    });

    const look = Effect.gen(function* () {
      const may = yield* looks.mayLook;

      if (may.kind === "busy") {
        return refuse(409, CLEAN_BUSY);
      }

      if (may.kind === "rests") {
        return reply(200, { looked: may.looked });
      }

      yield* out.log(`${who}: the hub asked for a look at what can be cleared`);

      return yield* beginLook;
    });

    const cleanPage = (from: number) =>
      Effect.flatMap(
        cleanReader.page(home, from),
        Option.match({
          onNone: () => Effect.succeed(refuse(409, CLEAN_NOT_LOOKED)),
          onSome: (page) => Effect.as(looks.wasRead, reply(200, page)),
        })
      );

    const clear = (asked: ClearAsk) =>
      Effect.gen(function* () {
        if (yield* looks.isBusy) {
          return refuse(409, CLEAN_BUSY);
        }

        const unfit = yield* cleanReader.unfit(home, namedIn(asked));

        return Option.isSome(unfit)
          ? UNFIT[unfit.value]
          : yield* start(
              "clean",
              "the hub asked to clear what a person picked from the list, running devbox clean listed",
              (_, run) => ["clean", "listed", run.id],
              nothingFirst,
              clearInput(asked)
            );
      });

    const clean = ({ fields, hasMore }: Asked) =>
      Result.match(hasMore ? Result.fail(CLEAN_REFUSED) : cleanAskOf(fields), {
        onFailure: (why) => Effect.succeed(refuse(400, why)),
        onSuccess: (asked) => {
          if (asked.act === "list") {
            return cleanPage(asked.from);
          }

          return oneRunAtATime(asked.act === "look" ? look : clear(asked));
        },
      });

    const skills = ({ fields, hasMore }: Asked) =>
      Result.match(
        hasMore ? Result.fail(SKILLS_REFUSED) : skillsAskOf(fields),
        {
          onFailure: (why) => Effect.succeed(refuse(400, why)),
          onSuccess: (asked) =>
            Effect.map(
              Effect.provideService(
                skillsReader.page(home, asked),
                Output,
                out
              ),
              Option.match({
                onNone: () => refuse(409, SKILLS_CHANGED),
                onSome: (page) => reply(200, page),
              })
            ),
        }
      );

    let forgetFrom = 0;

    const linkNow = (asked: LinkAsk) =>
      Effect.gen(function* () {
        const data = yield* dataOf(home);

        if ((yield* anyRunning(runsDir(data))) || (yield* isSettingUp(data))) {
          return busy;
        }

        return Result.match(
          yield* Effect.provideService(
            skillsReader.link(home, asked),
            Output,
            out
          ),
          {
            onFailure: (why) => NOT_LINKED[why],
            onSuccess: (told) => reply(200, told),
          }
        );
      });

    const link = ({ fields, hasMore }: Asked) =>
      Result.match(hasMore ? Result.fail(LINK_REFUSED) : linkAskOf(fields), {
        onFailure: (why) => Effect.succeed(refuse(400, why)),
        onSuccess: (asked) => oneRunAtATime(linkNow(asked)),
      });

    const isFree = Effect.gen(function* () {
      const data = yield* dataOf(home);

      return !(
        (yield* anyRunning(runsDir(data))) || (yield* isSettingUp(data))
      );
    });

    const asideNow = (asked: AsideAsk) =>
      Effect.gen(function* () {
        if (!(yield* isFree)) {
          return busy;
        }

        forgetFrom = 0;

        return Result.match(
          yield* Effect.provideService(
            skillsReader.aside(home, asked),
            Output,
            out
          ),
          {
            onFailure: (why) => NOT_MOVED[why],
            onSuccess: (told) => reply(200, told),
          }
        );
      });

    const aside = ({ fields, hasMore }: Asked) =>
      Result.match(hasMore ? Result.fail(ASIDE_REFUSED) : asideAskOf(fields), {
        onFailure: (why) => Effect.succeed(refuse(400, why)),
        onSuccess: (asked) => oneRunAtATime(asideNow(asked)),
      });

    const settle = Effect.gen(function* () {
      if (yield* isFree) {
        yield* skillsReader.settle(home);
      }
    });

    const forget = Effect.gen(function* () {
      const { steady } = yield* moment;

      if (steady >= forgetFrom && (yield* isFree)) {
        forgetFrom = Number.POSITIVE_INFINITY;

        if (!(yield* skillsReader.forget(home))) {
          forgetFrom = Math.min(forgetFrom, steady + FORGET_AGAIN_MS);
        }
      }
    });

    yield* settle.pipe(
      Effect.andThen(Effect.sleep(SETTLE_EVERY)),
      Effect.andThen(forget),
      Effect.forever,
      Effect.forkScoped
    );

    const canLook = computer.platform === "linux";

    if (canLook) {
      yield* looks.byItself(oneRunAtATime(beginLook));
    }

    const log = ({ fields }: Asked) =>
      Result.match(logReadOf(fields), {
        onFailure: (why) => Effect.succeed(refuse(400, why)),
        onSuccess: (read) =>
          Effect.gen(function* () {
            const chunk = yield* readLog(yield* dataOf(home), read);

            return Option.match(chunk, {
              onNone: () => refuse(404, NO_SUCH_RUN),
              onSome: (found) => reply(200, found),
            });
          }),
      });

    const board = () =>
      Effect.map(Effect.provideService(readBoard(home), Http, http), (read) =>
        reply(200, read)
      );

    const leave = ({ key, via, hubUrl }: Asked) =>
      oneRunAtATime(
        Effect.gen(function* () {
          const setUp = yield* lastSetUp(home);

          if (
            Option.isSome(setUp) &&
            (yield* anyRunning(runsDir(setUp.value.data)))
          ) {
            return busy;
          }

          const leaving = {
            key,
            hubUrl: via === "socket" ? hubUrl : Option.none<string>(),
          };

          const forgot = yield* forgetHub(
            home,
            Option.match(setUp, {
              onNone: () => [],
              onSome: ({ up }) => up,
            }),
            leaving
          ).pipe(Effect.option);

          if (Option.isNone(forgot)) {
            return refuse(500, "this spoke could not forget the hub");
          }

          untrust(key);
          yield* out.log(`${who}: a hub asked this machine to leave it`);

          if (Option.isNone(setUp) || Option.isNone(forgot.value)) {
            return reply(200, { left: true });
          }

          const up = forgot.value.value;
          const env = yield* userManagerEnv;

          const begun = yield* begin(
            setUp.value.data,
            "leave",
            undefined,
            (run) =>
              Effect.as(
                computer.spawnDetached([...computer.self, "up", ...up], {
                  env,
                  log: run.log,
                  exit: run.exit,
                }),
                true
              )
          );

          return Result.isFailure(begun)
            ? reply(200, { left: true })
            : reply(202, { asked: true, run: begun.success.id });
        })
      );

    return new Map<Do, Action>([
      ["update", update],
      ["pair", pair],
      ["tunnel", tunnel],
      ["untunnel", untunnel],
      ["apply", apply],
      ["install", install],
      ["log", log],
      ["board", board],
      ["leave", leave],
      ["backup-memory", backupMemory],
      ["copy", copy],
      ["skills", skills],
      ["link", link],
      ["aside", aside],
      ...(canLook ? ([["clean", clean]] as const) : []),
    ]) satisfies ReadonlyMap<string, Action>;
  });
