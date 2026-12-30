import { createHash } from "node:crypto";
import path from "node:path";

import type { AccountDriver } from "@devbox/machine/accounts.ts";
import { lastSetUp } from "@devbox/machine/config.ts";
import type { Host } from "@devbox/machine/host.ts";
import type { Http } from "@devbox/machine/http.ts";
import { expandHome } from "@devbox/machine/paths.ts";
import type { RexHere } from "@devbox/machine/rex-client.ts";
import { recordedServer } from "@devbox/machine/t3-process.ts";
import type { OtherAgent, OtherAgents } from "@devbox/machine/vitals.ts";
import { Effect, FileSystem, Option } from "effect";

import { sendable } from "../redact.ts";
import {
  lastPart,
  named,
  t3BaseDir,
  TITLE_CHARS,
  within,
} from "../t3-reader.ts";
import type { AccountPlace, T3Reader } from "../t3-reader.ts";
import { claudeSessions } from "./claude.ts";
import { codexThreads } from "./codex.ts";
import { herdrAgents } from "./herdr.ts";
import { orcaAgents } from "./orca.ts";
import { rowsOf } from "./rows.ts";
import type { Row } from "./rows.ts";
import type { AgentHome } from "./said.ts";
import {
  withHerdr,
  withOrca,
  withRex,
  withThreads,
  withTmux,
} from "./stated.ts";
import { processTable } from "./table.ts";
import { tmuxSessions } from "./where.ts";

/** The most agents a report lists. Its counts cover the rest. */
export const MOST_AGENTS = 50;

const ID_CHARS = 12;

const CLAUDE_HOME = /^\.claude-(?<name>.+)$/u;

const ORDER = ["waiting", "running", "failed", "unknown", "idle"];

const homesOf = (
  places: readonly AccountPlace[],
  driver: AccountDriver,
  home: string,
  usual: string,
  others: readonly AgentHome[]
) => {
  const homes = new Map<string, AgentHome>();

  for (const each of [
    ...places.flatMap((place) =>
      place.driver === driver
        ? [
            {
              account: place.id,
              dir:
                place.dir === null
                  ? usual
                  : path.resolve(expandHome(place.dir, home)),
            },
          ]
        : []
    ),
    { account: null, dir: usual },
    ...others,
  ]) {
    if (!homes.has(each.dir)) {
      homes.set(each.dir, each);
    }
  }

  return [...homes.values()];
};

/** The folders `~/.claude-<name>`, each as the home of the account `<name>`, whatever is in them. */
export const claudeHomesBeside = (home: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;

    const names = yield* fs
      .readDirectory(home)
      .pipe(Effect.orElseSucceed(() => []));

    return names.flatMap((name) => {
      const account = CLAUDE_HOME.exec(name)?.groups?.name;

      return account === undefined
        ? []
        : [{ account, dir: path.join(home, name) } satisfies AgentHome];
    });
  });

const PATH = /^[~/]/u;

const agentToSend = (row: Row, home: string) => {
  const nameOf = (text: string | null) => {
    const name =
      text === null ? "" : named(PATH.test(text) ? lastPart(text) : text);

    return name === "" || name === null || name === path.basename(home)
      ? null
      : name;
  };

  const title = row.title === null ? "" : sendable(row.title, TITLE_CHARS);

  const agent = {
    account: named(row.account),
    agent: named(row.agent) ?? "",
    app: row.app,
    id: createHash("sha256").update(row.key).digest("hex").slice(0, ID_CHARS),
    place: nameOf(row.place),
    project: row.folder === "/" ? null : nameOf(row.folder),
    status: row.status ?? "unknown",
    title: title === "" ? null : title,
    updatedAt: row.updatedAt,
  } satisfies OtherAgent;

  return row.block === null ? agent : { ...agent, block: row.block };
};

const inOrder = (one: OtherAgent, other: OtherAgent) =>
  ORDER.indexOf(one.status) - ORDER.indexOf(other.status) ||
  (other.updatedAt ?? "").localeCompare(one.updatedAt ?? "") ||
  one.id.localeCompare(other.id);

/** What the agents outside T3 Code are found with. */
export interface AgentsAsked {
  readonly home: string;
  readonly t3Reader: T3Reader;
  /** What Rex says, or null while none answers. */
  readonly rex: Effect.Effect<RexHere | null, never, Host | Http>;
}

/**
 * The coding agents on this machine that T3 Code does not run, each once, those that wait for a
 * person first, or undefined where devbox cannot see its processes.
 *
 * An agent counts while its process runs as this user. What it says of itself comes first, then what
 * the app it runs in says, which wins. One that neither speaks for is at `unknown`. It asks and never
 * tells: it starts nothing, and reads no login, no message and no process's environment.
 */
export const otherAgentsHere = ({ home, rex, t3Reader }: AgentsAsked) =>
  Effect.gen(function* () {
    const table = yield* processTable;

    if (table.all.size === 0) {
      return;
    }

    const baseDir = yield* t3BaseDir(home);

    const [places, beside, server, setUp] = yield* Effect.all([
      t3Reader.places(baseDir),
      claudeHomesBeside(home),
      recordedServer(path.join(baseDir, "userdata", "server-runtime.json")),
      lastSetUp(home),
    ]);

    const claudes = homesOf(
      places,
      "claudeAgent",
      home,
      path.join(home, ".claude"),
      beside
    );

    const codexes = homesOf(
      places,
      "codex",
      home,
      path.join(home, ".codex"),
      []
    );

    const t3Pid = Option.match(server, {
      onNone: () => null,
      onSome: ({ pid }) => pid,
    });

    const [processes, threads, inHerdr, inRex] = yield* Effect.all(
      [
        Effect.flatMap(claudeSessions(claudes, table, home), (sessions) =>
          rowsOf(table, sessions, t3Pid)
        ),
        codexThreads(codexes),
        herdrAgents(home),
        rex,
      ],
      { concurrency: "unbounded" }
    );

    const known = yield* withHerdr(
      withThreads(processes, threads),
      inHerdr,
      table
    );

    const runsIn = (app: string) => known.some((row) => row.app === app);

    const data = Option.match(setUp, {
      onNone: () => home,
      onSome: (each) => each.data,
    });

    const [inOrca, sessions] = yield* Effect.all(
      [
        runsIn("orca") ? orcaAgents(data) : Effect.succeed([]),
        runsIn("tmux") ? tmuxSessions : Effect.succeed(new Map()),
      ],
      { concurrency: 2 }
    );

    const orcas = withOrca(known, inOrca);
    const rexes = inRex === null ? orcas : withRex(orcas, inRex, table);

    const agents = withTmux(rexes, sessions, table)
      .map((row) => agentToSend(row, home))
      .toSorted(inOrder);

    const counts = Object.fromEntries(
      [...Map.groupBy(agents, ({ status }) => status)].map(
        ([status, some]) => [status, some.length] as const
      )
    );

    return {
      counts,
      agents: agents.slice(0, MOST_AGENTS),
    } satisfies OtherAgents;
  }).pipe(Effect.catchCause(() => Effect.succeed(undefined)));

/**
 * As many of the agents, in their order, as take no more than `most` by `sizeOf`. The counts stay
 * whole, so they tell how many were left out.
 */
export const fitAgents = (
  others: OtherAgents,
  most: number,
  sizeOf: (json: string) => number
) =>
  ({
    ...others,
    agents: within(others.agents, most, sizeOf).kept,
  }) satisfies OtherAgents;
