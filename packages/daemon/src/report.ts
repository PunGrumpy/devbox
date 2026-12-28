import { backupHere } from "@devbox/machine/backup.ts";
import { Report } from "@devbox/machine/fleet.ts";
import { Host } from "@devbox/machine/host.ts";
import { askT3, linksOf, tailnet } from "@devbox/machine/machines.ts";
import { rexHere } from "@devbox/machine/rex-client.ts";
import type { Seen } from "@devbox/machine/snapshot.ts";
import type { Devbox, Run, SelfKind } from "@devbox/machine/vitals.ts";
import {
  keepable,
  MAX_FRAME_BYTES,
  storedBytes,
  WorkspaceFrame,
} from "@devbox/machine/wire.ts";
import { MAX_AGENT_LINE_BYTES, bytesOf } from "@devbox/machine/workspace.ts";
import { Effect, Option, Schema } from "effect";

import { appsOf, probeApps } from "./apps.ts";
import { chosenHere, installedHere, settingUpHere } from "./chosen.ts";
import { runsHere } from "./runs.ts";
import { fitT3, t3Said } from "./t3-reader.ts";
import type { T3Reader } from "./t3-reader.ts";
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
  readonly t3Reader: T3Reader;
}

/** What T3 Code's threads and accounts may take of a frame before the runs' last lines do. */
export const HALF_T3_BYTES = 20 * 1024;

const REPORT_T3_BYTES = 4 * 1024;

const SHARE = 1024;

const reportBytes = (json: string) =>
  Math.max(bytesOf(json), storedBytes(json));

const fitsAgent = (line: string) => bytesOf(line) <= MAX_AGENT_LINE_BYTES;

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

const fitFrame = (
  runs: readonly Run[],
  { first, most }: { readonly first: number; readonly most: number },
  frameOf: (t3Bytes: number, kept: readonly Run[]) => string,
  fits: (frame: string) => boolean
) => {
  const shares = Array.from(
    { length: most / SHARE + 1 },
    (_, i) => most - i * SHARE
  );

  const bare = runs.map((run) => ({ ...run, tail: [] }));

  const sure =
    shares.find((each) => each <= first && fits(frameOf(each, bare))) ??
    (fits(frameOf(0, [])) ? 0 : first);

  const kept = fitRuns(runs, (some) => fits(frameOf(sure, some)));

  return frameOf(
    shares.find((each) => each > sure && fits(frameOf(each, kept))) ?? sure,
    kept
  );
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
  "devbox" | "home" | "t3Host" | "t3Port" | "t3" | "t3Reader"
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
      t3Seen,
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
        t3Said(options.t3Reader, options.home),
      ],
      { concurrency: 11 }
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
      t3Seen,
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

    const [vitals, { roster, runs, t3Seen, half }] = yield* Effect.all(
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

    return fitFrame(
      runs,
      { first: REPORT_T3_BYTES, most: MAX_FRAME_BYTES },
      (t3Bytes, kept) =>
        Schema.encodeSync(Report)({
          ...report,
          ...fitT3(t3Seen, t3Bytes, reportBytes),
          runs: kept,
        }),
      keepable
    );
  });

/**
 * The workspace's half as the line the agent sends devboxd, or none when it does not fit
 * `MAX_AGENT_LINE_BYTES`. When it is too long, T3 Code's threads past `HALF_T3_BYTES` go first, then
 * the runs' oldest lines.
 */
export const halfHere = (options: HalfOptions) =>
  Effect.map(workspaceRead(options), ({ runs, t3Seen, half }) => {
    const line = fitFrame(
      runs,
      { first: HALF_T3_BYTES, most: MAX_AGENT_LINE_BYTES },
      (t3Bytes, kept) =>
        Schema.encodeSync(WorkspaceFrame)({
          kind: "workspace",
          workspace: {
            ...half,
            ...fitT3(t3Seen, t3Bytes, bytesOf),
            runs: kept,
          },
        }),
      fitsAgent
    );

    return fitsAgent(line) ? Option.some(line) : Option.none<string>();
  });
