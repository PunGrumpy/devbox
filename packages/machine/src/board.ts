import path from "node:path";

import { Data, Effect, FileSystem, Option, Schema } from "effect";

import type { AppId } from "./app-list.ts";
import { AppFailed } from "./apps.ts";
import { Host } from "./host.ts";
import type { RunOptions } from "./host.ts";
import { Output } from "./output.ts";
import { owe, readOwed, settle } from "./owed.ts";
import {
  processEnv,
  settingsFor,
  shellQuote,
  SYSTEM_PATH,
  systemctl,
  systemdQuote,
  unitEnvironment,
} from "./settings.ts";
import { skillsAddArgs, skillsRemoveArgs } from "./skills.ts";
import { runSystemctl, Started, watchStarted } from "./systemd.ts";
import type { ToolId } from "./tool-list.ts";
import { normalizeTools } from "./tools.ts";

export const BOARD_PACKAGE = "@vercel/board";

export const BOARD_SKILL = { repo: "vercel/board", skills: ["board"] } as const;

export const BOARD_PORT = 4100;

/** Where `vb serve` answers. It listens on loopback only, and the token it signs is good only here. */
export const BOARD_URL = `http://127.0.0.1:${BOARD_PORT}/api/board`;

export const BOARD_UNIT = "devbox-board.service";

const NODE_AT_LEAST = { major: 22, minor: 18 } as const;

const FIVE_MINUTES = 300_000;

const LOOPBACK = "127.0.0.1";

const SETTLE_ROUNDS = 20;

const PLAIN_VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/u;

/** `vb` alone, because `vb` on npm is an unrelated package and one on PATH may be it. */
export const boardBin = (data: string) =>
  path.join(data, ".local", "bin", "vb");

export const boardPackageJson = (data: string) =>
  path.join(
    data,
    ".local",
    "lib",
    "node_modules",
    ...BOARD_PACKAGE.split("/"),
    "package.json"
  );

/** The board's SQLite log and files, under `<data>` so it survives a rebuild. */
export const boardDir = (data: string) =>
  path.join(data, ".local", "share", "board");

/** Board's unit runs where T3 Code's does: a system unit as the user, or a user unit. */
export type BoardScope = "system" | "user";

export const boardUnitPath = (scope: BoardScope, home: string, etc: string) =>
  scope === "system"
    ? path.join(etc, "systemd", "system", BOARD_UNIT)
    : path.join(home, ".config", "systemd", "user", BOARD_UNIT);

/**
 * Which agents the skill went to, so the next run adds it only when that list changes. It names none
 * while the skill is being added or taken off, so after a run that stops there the skill still comes
 * off, and still goes back on.
 */
export const boardSkillStamp = (data: string) =>
  path.join(data, ".config", "devbox", "board-skill");

export const boardServeArgv = (data: string) => [
  boardBin(data),
  "serve",
  "--no-open",
  "--port",
  String(BOARD_PORT),
  "--dir",
  boardDir(data),
];

/** What this run of `devbox up` does with Board, settled before T3 Code's environment is written. */
export type BoardPlan = Data.TaggedEnum<{
  Off: {};
  /** `found` is what `node --version` printed, when there is a node. */
  OldNode: { readonly found: Option.Option<string> };
  /** Installed, with no systemd here to keep it running. */
  Unsupervised: {};
  /** Kept running by a unit in `scope`, so T3 Code's agents get BOARD_URL. */
  Served: { readonly scope: BoardScope };
}>;

export const BoardPlan = Data.taggedEnum<BoardPlan>();

/** What Board adds to the environment of T3 Code's agents and of a login shell: BOARD_URL only while a board runs. */
export const boardEnv = (board: BoardPlan) => {
  const env: Readonly<Record<string, string>> = BoardPlan.$is("Served")(board)
    ? { BOARD_URL }
    : {};

  return env;
};

/**
 * `vb` starts with `#!/usr/bin/env node`, so the unit gives it the PATH devbox's other units get,
 * and MISE_DATA_DIR so a mise shim finds its Node when `<data>` is not `$HOME`. HOME is the
 * user's, which systemd sets for `User=`: `vb serve` signs its token into
 * `$HOME/.config/board/local/`, where the agents look. That token lasts 30 days and is signed only
 * at start, so systemd restarts the board weekly.
 */
export const boardUnitFile = (scope: BoardScope, data: string, user: string) =>
  [
    "[Unit]",
    "Description=Vercel Board for this machine's agents, kept running by devbox",
    "",
    "[Service]",
    ...(scope === "system" ? [`User=${user}`] : []),
    ...unitEnvironment(processEnv(settingsFor(data), SYSTEM_PATH)),
    `ExecStart=${boardServeArgv(data).map(systemdQuote).join(" ")}`,
    "Restart=always",
    "RestartSec=5",
    "RuntimeMaxSec=7d",
    "",
    "[Install]",
    `WantedBy=${scope === "system" ? "multi-user.target" : "default.target"}`,
    "",
  ].join("\n");

const BoardPackage = Schema.fromJsonString(
  Schema.Struct({ version: Schema.String })
);

const nodeIsNewEnough = (version: string) => {
  const [major = 0, minor = 0] = version
    .replace(/^v/u, "")
    .split(".")
    .map(Number);

  return (
    major > NODE_AT_LEAST.major ||
    (major === NODE_AT_LEAST.major && minor >= NODE_AT_LEAST.minor)
  );
};

/**
 * Board needs a Node the board's unit finds, and a unit to run in. `scope` is the systemd scope
 * that runs T3 Code here, if any.
 */
export const planBoard = (
  apps: readonly AppId[],
  scope: Option.Option<BoardScope>,
  data: string
) =>
  Effect.gen(function* () {
    if (!apps.includes("board")) {
      return BoardPlan.Off();
    }

    const host = yield* Host;

    const node = yield* host.run(["node", "--version"], {
      env: processEnv(settingsFor(data), SYSTEM_PATH),
    });

    const version = node.stdout.trim();

    if (node.code !== 0 || !nodeIsNewEnough(version)) {
      return BoardPlan.OldNode({
        found: node.code === 0 ? Option.some(version) : Option.none(),
      });
    }

    return Option.match(scope, {
      onNone: () => BoardPlan.Unsupervised(),
      onSome: (served) => BoardPlan.Served({ scope: served }),
    });
  });

const must = (argv: readonly string[], options?: RunOptions) =>
  Effect.gen(function* () {
    const host = yield* Host;
    const ran = yield* host.run(argv, options);

    if (ran.code !== 0) {
      return yield* new AppFailed({
        id: "board",
        message: `${argv.join(" ")} exited with ${ran.code}`,
        hint: ran.stderr.trim() || undefined,
      });
    }

    return ran;
  });

const tooOld = (found: Option.Option<string>, tools: readonly ToolId[]) =>
  new AppFailed({
    id: "board",
    message: `Board needs Node.js ${NODE_AT_LEAST.major}.${NODE_AT_LEAST.minor} or later, and ${Option.match(
      found,
      {
        onNone: () => "there is no node on PATH",
        onSome: (version) => `node is ${version}`,
      }
    )}`,
    hint: tools.includes("node")
      ? "the node tool is chosen, and mise had not installed it when this run began. Run devbox up again"
      : `add the node tool: devbox up --tools ${normalizeTools([...tools, "node"]).join(",")}`,
  });

const stayedUp = (scope: BoardScope, log: string) =>
  Effect.gen(function* () {
    const host = yield* Host;

    const started = yield* watchStarted(
      scope,
      BOARD_UNIT,
      SETTLE_ROUNDS,
      host.answers(BOARD_PORT, LOOPBACK)
    );

    if (Started.$is("Down")(started)) {
      return yield* new AppFailed({
        id: "board",
        message: `Board did not stay up: ${BOARD_UNIT} is ${started.state} right after it started, most often because another program holds port ${BOARD_PORT}`,
        hint: `its log is in \`${log}\``,
      });
    }

    if (Started.$is("Stayed")(started)) {
      return yield* new AppFailed({
        id: "board",
        message: `Board started but does not answer on ${LOOPBACK}:${BOARD_PORT}`,
        hint: `its log is in \`${log}\``,
      });
    }
  });

const keepRunning = (
  scope: BoardScope,
  at: { readonly home: string; readonly data: string }
) =>
  Effect.gen(function* () {
    const host = yield* Host;
    const fs = yield* FileSystem.FileSystem;
    const out = yield* Output;
    const unitAt = boardUnitPath(scope, at.home, host.etc);
    const content = boardUnitFile(scope, at.data, host.user);
    const current = yield* fs.readFileString(unitAt).pipe(Effect.option);
    const wrote = !Option.contains(current, content);

    if (wrote) {
      yield* owe(at.home, BOARD_UNIT);
    }

    if (wrote && scope === "system") {
      yield* must(["sudo", "-n", "tee", unitAt], { stdin: content });
    } else if (wrote) {
      yield* fs.makeDirectory(path.dirname(unitAt), { recursive: true });
      yield* fs.writeFileString(unitAt, content);
    }

    const [active, enabled] = yield* Effect.all([
      host.run(systemctl(scope, ["is-active", BOARD_UNIT])),
      host.run(systemctl(scope, ["is-enabled", BOARD_UNIT])),
    ]);

    const isActive = active.stdout.trim() === "active";
    const owed = (yield* readOwed(at.home)).has(BOARD_UNIT);

    if (!owed && isActive && enabled.stdout.trim() === "enabled") {
      return 0;
    }

    yield* must(systemctl(scope, ["daemon-reload"]));
    yield* must(systemctl(scope, ["enable", BOARD_UNIT]));

    if (!isActive && (yield* host.answers(BOARD_PORT, LOOPBACK))) {
      return yield* new AppFailed({
        id: "board",
        message: `another program answers on ${LOOPBACK}:${BOARD_PORT}, where Board listens, so devbox did not start ${BOARD_UNIT}`,
        hint: `stop it and run devbox up again. \`ss -ltnp 'sport = :${BOARD_PORT}'\` names it`,
      });
    }

    yield* must(systemctl(scope, ["restart", BOARD_UNIT]));
    yield* settle(at.home, BOARD_UNIT);
    yield* stayedUp(
      scope,
      `journalctl ${scope === "user" ? "--user " : ""}-u ${BOARD_UNIT}`
    );
    yield* out.check(
      true,
      `started Board as ${BOARD_UNIT}, for this machine's agents at ${BOARD_URL}`
    );

    return 1;
  });

interface At {
  readonly home: string;
  readonly data: string;
  readonly npm: string;
  /** The `npx skills --agent` names of the chosen agents that take skills. */
  readonly skillAgents: readonly string[];
  readonly tools: readonly ToolId[];
  readonly board: BoardPlan;
}

const addSkill = (
  at: At,
  added: boolean,
  env: Readonly<Record<string, string>>
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const out = yield* Output;
    const wanted = at.skillAgents.join(",");

    const stamp = yield* fs
      .readFileString(boardSkillStamp(at.data))
      .pipe(Effect.option);

    const had = Option.contains(
      Option.map(stamp, (s) => s.trim()),
      wanted
    );

    if (at.skillAgents.length === 0 || (had && !added)) {
      return 0;
    }

    yield* fs.makeDirectory(path.dirname(boardSkillStamp(at.data)), {
      recursive: true,
    });
    yield* fs.writeFileString(boardSkillStamp(at.data), "\n");
    yield* Effect.scoped(
      Effect.flatMap(fs.makeTempDirectoryScoped(), (cwd) =>
        must(skillsAddArgs(BOARD_SKILL, at.skillAgents), {
          env,
          cwd,
          timeoutMs: FIVE_MINUTES,
        })
      )
    );
    yield* fs.writeFileString(boardSkillStamp(at.data), `${wanted}\n`);
    yield* out.check(true, `added Board's skill for ${wanted}`);

    return 1;
  });

/**
 * Vercel Board from npm into `<data>/.local`, updated when npm has a newer one, its skill for the
 * chosen agents, and `vb serve` on loopback as devbox-board.service in the scope `at.board` names.
 * `added` is whether Board was not chosen before this run, so its skill goes in again even when
 * devbox's note says the agents had it.
 */
export const ensureBoard = (at: At, added: boolean) =>
  Effect.gen(function* () {
    const host = yield* Host;
    const fs = yield* FileSystem.FileSystem;
    const out = yield* Output;
    const env = processEnv(settingsFor(at.data), process.env.PATH ?? "");

    if (at.board._tag === "Off") {
      return 0;
    }

    if (at.board._tag === "OldNode") {
      return yield* tooOld(at.board.found, at.tools);
    }

    const installed = yield* fs
      .readFileString(boardPackageJson(at.data))
      .pipe(
        Effect.option,
        Effect.map(
          Option.flatMap((text) =>
            Schema.decodeUnknownOption(BoardPackage)(text)
          )
        ),
        Effect.map(Option.map((pkg) => pkg.version))
      );

    const view = yield* host.run([at.npm, "view", BOARD_PACKAGE, "version"], {
      env,
    });

    const latest = Option.filter(
      Option.some(view.stdout.trim()),
      (v) => view.code === 0 && PLAIN_VERSION.test(v)
    );

    let changes = 0;

    if (Option.isSome(latest) && !Option.contains(installed, latest.value)) {
      if (at.board._tag === "Served") {
        yield* owe(at.home, BOARD_UNIT);
      }

      yield* must(
        [
          at.npm,
          "install",
          "-g",
          "--prefix",
          path.join(at.data, ".local"),
          `${BOARD_PACKAGE}@${latest.value}`,
        ],
        { env, timeoutMs: FIVE_MINUTES }
      );
      changes += 1;
      yield* out.check(
        true,
        Option.match(installed, {
          onNone: () =>
            `installed Board ${latest.value} in ${path.dirname(boardBin(at.data))}`,
          onSome: (from) => `updated Board from ${from} to ${latest.value}`,
        })
      );
    } else if (Option.isNone(latest)) {
      if (Option.isNone(installed)) {
        return yield* new AppFailed({
          id: "board",
          message: `npm view ${BOARD_PACKAGE} version gave no version`,
          hint: view.stderr.trim() || "check that the npm registry answers",
        });
      }

      yield* out.note(
        `skipped updating Board: npm gave no version, keeping ${installed.value}`
      );
    }

    changes += yield* addSkill(at, added, env);

    if (at.board._tag === "Unsupervised") {
      yield* settle(at.home, BOARD_UNIT);
      yield* out.note(
        `skipped keeping Board running: no systemd runs T3 Code here, so nothing keeps it up. Run \`${boardServeArgv(at.data).join(" ")}\` yourself, and give your agents BOARD_URL=${BOARD_URL}`
      );

      return changes;
    }

    return changes + (yield* keepRunning(at.board.scope, at));
  }).pipe(
    Effect.catchTag("PlatformError", (error) =>
      Effect.fail(new AppFailed({ id: "board", message: error.message }))
    )
  );

const BOARD_SCOPES: readonly BoardScope[] = ["user", "system"];

const mustSystemctl = (scope: BoardScope, args: readonly string[]) =>
  Effect.flatMap(runSystemctl(scope, args), (ran) =>
    ran.code === 0
      ? Effect.void
      : Effect.fail(
          new AppFailed({
            id: "board",
            message: `${systemctl(scope, args).join(" ")} exited with ${ran.code}`,
            hint: ran.stderr.trim() || undefined,
          })
        )
  );

/**
 * Takes Board off a machine that no longer chooses it: its unit in whichever scope holds one, its
 * package, and its skill from the agents. The messages in `boardDir` are the user's, so they stay,
 * with a line that says how to delete them. Each step runs only when what it removes is there, so
 * a removal that stopped halfway finishes on the next run. Returns how many things changed.
 */
export const removeBoard = (
  at: {
    readonly home: string;
    readonly data: string;
    readonly npm: string;
  },
  own: ReadonlySet<string>
) =>
  Effect.gen(function* () {
    const host = yield* Host;
    const fs = yield* FileSystem.FileSystem;
    const out = yield* Output;
    const env = processEnv(settingsFor(at.data), process.env.PATH ?? "");

    const exists = (file: string) =>
      fs.exists(file).pipe(Effect.orElseSucceed(() => false));

    let changes = 0;

    for (const scope of BOARD_SCOPES) {
      const unitAt = boardUnitPath(scope, at.home, host.etc);

      if (yield* exists(unitAt)) {
        yield* mustSystemctl(scope, ["disable", "--now", BOARD_UNIT]);
        yield* scope === "system"
          ? must(["sudo", "-n", "rm", "-f", unitAt])
          : fs.remove(unitAt);
        yield* mustSystemctl(scope, ["daemon-reload"]);
        changes += 1;
        yield* out.check(true, `stopped Board and removed ${unitAt}`);
      }
    }

    if (
      !own.has(boardPackageJson(at.data)) &&
      (yield* exists(boardPackageJson(at.data)))
    ) {
      yield* must(
        [
          at.npm,
          "rm",
          "-g",
          "--prefix",
          path.join(at.data, ".local"),
          BOARD_PACKAGE,
        ],
        { env, timeoutMs: FIVE_MINUTES }
      );
      changes += 1;
      yield* out.check(
        true,
        `removed Board from ${path.dirname(boardBin(at.data))}`
      );
    }

    if (yield* exists(boardSkillStamp(at.data))) {
      yield* fs.writeFileString(boardSkillStamp(at.data), "\n");
      yield* Effect.scoped(
        Effect.flatMap(fs.makeTempDirectoryScoped(), (cwd) =>
          must(skillsRemoveArgs(BOARD_SKILL.skills), {
            env,
            cwd,
            timeoutMs: FIVE_MINUTES,
          })
        )
      );
      yield* fs.remove(boardSkillStamp(at.data));
      changes += 1;
      yield* out.check(true, "removed Board's skill from your agents");
    }

    if (yield* exists(boardDir(at.data))) {
      yield* out.note(
        `kept Board's messages in ${boardDir(at.data)}. \`rm -rf ${shellQuote(boardDir(at.data))}\` deletes them`
      );
    }

    return changes;
  }).pipe(
    Effect.catchTag("PlatformError", (error) =>
      Effect.fail(new AppFailed({ id: "board", message: error.message }))
    )
  );
