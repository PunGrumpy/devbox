import path from "node:path";

import { flagValue } from "@devbox/daemon/leave.ts";
import { anotherRunning, anyRunning, runsDir } from "@devbox/daemon/runs.ts";
import { lastSetUp, PortText, SUPERVISORS } from "@devbox/machine/config.ts";
import type { UpFlags, upFlags } from "@devbox/machine/config.ts";
import { Host } from "@devbox/machine/host.ts";
import { absolutePath } from "@devbox/machine/paths.ts";
import { Effect, FileSystem, Option, Schema } from "effect";
import type { Command } from "effect/cli";

/** The flags of one `devbox up` as its command line gave them. */
export type AskedFlags = Command.Command.Config.Infer<typeof upFlags>;

interface LastRun {
  readonly data: string;
  readonly up: readonly string[];
}

const readLast = ({ data, up }: LastRun) => {
  const all = (flag: string) =>
    up.flatMap((_, i) => {
      const found = flagValue(up, flag, i);

      return found === undefined ? [] : [found.value];
    });

  const one = (flag: string) => Option.fromUndefinedOr(all(flag).at(-1));

  const isOn = (flag: string) =>
    Option.liftPredicate(true, () => up.includes(flag));

  return {
    data: Option.liftPredicate(data, (dir) => dir !== ""),
    port: Option.flatMap(one("--port"), Schema.decodeUnknownOption(PortText)),
    baseDir: one("--base-dir"),
    workspace: one("--workspace"),
    host: one("--host"),
    publicUrl: one("--public-url"),
    setup: Option.map(isOn("--no-setup"), () => false),
    name: one("--name"),
    channel: one("--channel"),
    supervisor: Option.flatMap(
      one("--supervisor"),
      Schema.decodeUnknownOption(Schema.Literals(SUPERVISORS))
    ),
    hub: isOn("--hub"),
    spoke: isOn("--spoke"),
    tunnel: isOn("--tunnel"),
    rex: isOn("--rex"),
    trust: all("--trust"),
    hubUrl: one("--hub-url"),
  };
};

const NEVER_RUN: LastRun = { data: "", up: [] };

const flagText = (flag: string, value: string | number | boolean) => {
  if (value === true) {
    return `--${flag}`;
  }

  return value === false ? `--no-${flag}` : `--${flag} ${value}`;
};

const SERVICES = ["hub", "spoke", "tunnel"] as const;

/**
 * What a run of `devbox up` sets up: each flag it names, and for one it leaves out what the last run
 * set, so a line pasted from a guide changes what it names and nothing else. `--trust` adds to the
 * keys trusted before. The base dir and the workspace follow a new `--data` when they were its
 * defaults. `--public-url none` takes the tunnel with it, since that is what made the machine
 * public. `kept` is the flags of the last run that were left out here and are not the default,
 * `ended` the services it kept running that this one does not, and `was` where it put T3 Code.
 */
export const sinceLastRun = (
  asked: AskedFlags,
  last: Option.Option<LastRun>,
  usual: { readonly home: string; readonly hostname: string }
) => {
  const run = Option.getOrElse(last, () => NEVER_RUN);
  const before = readLast(run);
  const kept: string[] = [];

  const keep = <A extends string | number | boolean>(
    flag: string,
    now: Option.Option<A>,
    then: Option.Option<A>,
    byDefault?: A
  ) => {
    if (Option.isNone(now) && Option.isSome(then) && then.value !== byDefault) {
      kept.push(flagText(flag, then.value));
    }

    return Option.orElse(now, () => then);
  };

  const moves = Option.exists(
    asked.data,
    (dir) => absolutePath(dir) !== run.data
  );

  const inData = (dir: Option.Option<string>, byDefault: string) =>
    Option.filter(dir, (at) => !moves || at !== byDefault);

  const usualBaseDir = path.join(run.data, ".t3");
  const isSpoke = Option.getOrElse(asked.spoke, () => true);

  const address = (
    flag: string,
    now: Option.Option<Option.Option<string>>,
    then: Option.Option<string>
  ) =>
    Option.match(now, {
      onNone: () => keep(flag, Option.none<string>(), then),
      onSome: (named) => named,
    });

  const on = (
    flag: string,
    now: Option.Option<boolean>,
    then: Option.Option<boolean>,
    byDefault: boolean
  ) => Option.getOrElse(keep(flag, now, then, byDefault), () => byDefault);

  const spoke = on("spoke", asked.spoke, before.spoke, false);

  const tunnel = Option.orElse(asked.tunnel, () =>
    Option.exists(asked.publicUrl, Option.isNone)
      ? Option.some(false)
      : Option.none()
  );

  const stillTrusted = isSpoke ? before.trust : [];

  const flags = {
    spoke,
    agents: asked.agents,
    apps: asked.apps,
    tools: asked.tools,
    skills: asked.skills,
    join: asked.join,
    data: keep("data", asked.data, before.data, usual.home),
    port: Option.getOrElse(
      keep("port", asked.port, before.port, 3773),
      () => 3773
    ),
    baseDir: keep(
      "base-dir",
      asked.baseDir,
      inData(before.baseDir, usualBaseDir),
      usualBaseDir
    ),
    workspace: keep(
      "workspace",
      asked.workspace,
      inData(before.workspace, run.data),
      run.data
    ),
    host: keep("host", asked.host, before.host),
    publicUrl: address("public-url", asked.publicUrl, before.publicUrl),
    setup: on("setup", asked.setup, before.setup, true),
    name: keep("name", asked.name, before.name, usual.hostname),
    channel: Option.getOrElse(
      keep("channel", asked.channel, before.channel, "nightly"),
      () => "nightly"
    ),
    supervisor: Option.getOrElse(
      keep("supervisor", asked.supervisor, before.supervisor, "auto"),
      () => "auto" as const
    ),
    hub: on("hub", asked.hub, before.hub, false),
    tunnel: on("tunnel", tunnel, before.tunnel, false),
    rex: Option.getOrElse(
      Option.orElse(asked.rex, () => before.rex),
      () => false
    ),
    trust: [...new Set([...stillTrusted, ...asked.trust])],
    hubUrl: address(
      "hub-url",
      asked.hubUrl,
      isSpoke ? before.hubUrl : Option.none()
    ),
  } satisfies UpFlags;

  for (const key of stillTrusted) {
    if (!asked.trust.includes(key)) {
      kept.push(`--trust=${key}`);
    }
  }

  const was = Option.map(before.data, (data) => ({
    data,
    baseDir: absolutePath(Option.getOrElse(before.baseDir, () => usualBaseDir)),
  }));

  const ended = SERVICES.filter(
    (name) => Option.isSome(before[name]) && !flags[name]
  );

  return { flags, kept, ended, was };
};

/**
 * `asked` with a `--data` or `--base-dir` that is the last run's under another name, such as a link
 * to it, named as that run did. Every unit and link names it so, and nothing has to move.
 */
export const namedAsBefore = (
  asked: AskedFlags,
  last: Option.Option<LastRun>
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const real = (dir: string) => fs.realPath(dir).pipe(Effect.option);

    const named = (dir: Option.Option<string>, before: Option.Option<string>) =>
      Effect.gen(function* () {
        if (Option.isNone(dir) || Option.isNone(before)) {
          return dir;
        }

        const now = yield* real(absolutePath(dir.value));
        const then = yield* real(before.value);

        return Option.isSome(now) && Option.contains(then, now.value)
          ? before
          : dir;
      });

    const run = Option.map(last, readLast);
    const data = Option.flatMap(run, (before) => before.data);

    const baseDir = Option.orElse(
      Option.flatMap(run, (before) => before.baseDir),
      () => Option.map(data, (dir) => path.join(dir, ".t3"))
    );

    return {
      ...asked,
      data: yield* named(asked.data, data),
      baseDir: yield* named(asked.baseDir, baseDir),
    } satisfies AskedFlags;
  });

/**
 * Whether a hub started this `devbox up`, or the `devbox update` that did. Its flags are all it
 * wants, so one it leaves out is off, and whoever clicked was told what goes and what restarts.
 * Without `/proc` a process cannot tell which run it is part of, so there any run going counts.
 */
export const isHubsRun = (home: string) =>
  Effect.gen(function* () {
    const host = yield* Host;
    const last = yield* lastSetUp(home);

    if (Option.isNone(last)) {
      return false;
    }

    const dir = runsDir(last.value.data);

    return (
      (yield* anyRunning(dir)) &&
      (host.platform !== "linux" || !(yield* anotherRunning(dir)))
    );
  });
