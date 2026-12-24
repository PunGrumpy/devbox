import { backupHere } from "@devbox/machine/backup.ts";
import { Report } from "@devbox/machine/fleet.ts";
import { Host } from "@devbox/machine/host.ts";
import { askT3, linksOf, tailnet } from "@devbox/machine/machines.ts";
import { rexHere } from "@devbox/machine/rex-client.ts";
import type { Seen } from "@devbox/machine/snapshot.ts";
import type { Devbox, Run, SelfKind } from "@devbox/machine/vitals.ts";
import { keepable, WorkspaceFrame } from "@devbox/machine/wire.ts";
import { MAX_AGENT_LINE_BYTES } from "@devbox/machine/workspace.ts";
import { Effect, Option, Schema } from "effect";

import { appsOf, probeApps } from "./apps.ts";
import { chosenHere, installedHere, settingUpHere } from "./chosen.ts";
import { runsHere } from "./runs.ts";
import { unitsHere } from "./units.ts";

export interface ReportOptions {
  readonly kind: SelfKind;
  readonly devbox: Devbox;
  /** Fingerprints of the hub keys this spoke trusts now, as a hub that leaves takes its key away. */
  readonly trusts: () => readonly string[];
  /** The directory whose disk the vitals measure. */
  readonly home: string;
  /** Where T3 Code answers on this machine. */
  readonly t3Host: string;
  readonly t3Port: number;
  /** The `t3` that lists this machine's links, or none to find one. */
  readonly t3: Option.Option<string>;
}

const withoutOldest = (runs: readonly Run[], lines: number) => {
  let left = lines;

  return runs
    .toReversed()
    .map((run) => {
      const drop = Math.min(left, run.tail.length);
      left -= drop;

      return { ...run, tail: run.tail.slice(drop) };
    })
    .toReversed();
};

/**
 * The most of `runs` for which `fits` holds. The oldest lines of the oldest runs go first, then
 * the oldest runs.
 */
export const fitRuns = (
  runs: readonly Run[],
  fits: (kept: readonly Run[]) => boolean
) => {
  const lines = runs.reduce((sum, run) => sum + run.tail.length, 0);

  const dropped = Array.from({ length: lines + 1 }, (_, n) => n).find((n) =>
    fits(withoutOldest(runs, n))
  );

  if (dropped !== undefined) {
    return withoutOldest(runs, dropped);
  }

  const bare = withoutOldest(runs, lines);

  const count =
    Array.from({ length: runs.length }, (_, i) => runs.length - i).find((n) =>
      fits(bare.slice(0, n))
    ) ?? 0;

  return bare.slice(0, count);
};

/** This machine and its peers on the tailnet, as a report carries them, or null off the tailnet. */
export const rosterOf = (seen: readonly Seen[]) => {
  const self = seen.find((s) => s.here)?.tailscale;

  if (self === undefined || self === null) {
    return null;
  }

  return {
    self,
    peers: seen.flatMap(({ here, name, tailscale }) =>
      here || tailscale === null ? [] : [{ name, ...tailscale }]
    ),
  };
};

/** What the workspace half is read with: the devbox that sends it, and where T3 Code answers. */
export type HalfOptions = Pick<
  ReportOptions,
  "devbox" | "home" | "t3Host" | "t3Port" | "t3"
>;

const workspaceRead = (options: HalfOptions) =>
  Effect.gen(function* () {
    const [
      nodes,
      links,
      rex,
      probed,
      chosen,
      installed,
      runs,
      settingUp,
      units,
      backup,
    ] = yield* Effect.all(
      [
        tailnet,
        linksOf(options.t3, options.home),
        rexHere(options.home),
        probeApps(options.home),
        chosenHere(options.home),
        installedHere(options.home),
        runsHere(options.home),
        settingUpHere(options.home),
        unitsHere,
        backupHere(options.home),
      ],
      { concurrency: 10 }
    );

    const roster = Option.getOrNull(Option.map(nodes, rosterOf));

    const said = yield* askT3(
      options.t3Host,
      options.t3Port,
      roster === null ? options.t3Host : roster.self.dns || roster.self.ip
    );

    const half = {
      links,
      rex,
      chosen,
      installed,
      settingUp,
      units,
      apps: appsOf(probed, rex),
      devbox: options.devbox,
      t3: Option.match(said, { onNone: () => null, onSome: (s) => s.t3 }),
      platform: Option.match(said, {
        onNone: () => null,
        onSome: (s) => s.platform,
      }),
    };

    return {
      roster,
      runs,
      half: backup === undefined ? half : { ...half, backup },
    };
  });

/**
 * What this machine tells the hub each minute, as the frame it sends, with how long the hub took
 * to answer the last report it answered.
 */
export const reportHere = (options: ReportOptions, hubMs: number | null) =>
  Effect.gen(function* () {
    const host = yield* Host;

    const [vitals, { roster, runs, half }] = yield* Effect.all(
      [host.vitals(options.home), workspaceRead(options)],
      { concurrency: 2 }
    );

    const report = {
      ...half,
      hubMs,
      vitals,
      name: host.hostname,
      kind: options.kind,
      trusts: options.trusts(),
      tailnet: roster,
      runs: [],
    } satisfies Report;

    const frameOf = (kept: readonly Run[]) =>
      Schema.encodeSync(Report)({ ...report, runs: kept });

    return frameOf(fitRuns(runs, (kept) => keepable(frameOf(kept))));
  });

const bytesOf = (text: string) => new TextEncoder().encode(text).length;

/**
 * The workspace's half as the line the agent sends devboxd, its oldest run lines dropped first until
 * it fits `MAX_AGENT_LINE_BYTES`, or none when it does not fit even without them.
 */
export const halfHere = (options: HalfOptions) =>
  Effect.map(workspaceRead(options), ({ runs, half }) => {
    const lineOf = (kept: readonly Run[]) =>
      Schema.encodeSync(WorkspaceFrame)({
        kind: "workspace",
        workspace: { ...half, runs: kept },
      });

    const fits = (kept: readonly Run[]) =>
      bytesOf(lineOf(kept)) <= MAX_AGENT_LINE_BYTES;

    const kept = fitRuns(runs, fits);

    return fits(kept) ? Option.some(lineOf(kept)) : Option.none<string>();
  });
