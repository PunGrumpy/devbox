import { Effect, Option, Schema } from "effect";

import { Report } from "../hub/fleet.ts";
import { askT3, linksOf, tailnet } from "../hub/machines.ts";
import type { Seen } from "../hub/snapshot.ts";
import { keepable } from "../hub/wire.ts";
import { Host } from "../machine/host.ts";
import { appsOf, probeApps } from "./apps.ts";
import { chosenHere, installedHere, settingUpHere } from "./chosen.ts";
import { rexHere } from "./rex.ts";
import { runsHere } from "./runs.ts";
import { unitsHere } from "./units.ts";
import type { Run, SelfKind } from "./vitals.ts";

export interface ReportOptions {
  readonly kind: SelfKind;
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

const rosterOf = (seen: readonly Seen[]) => {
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

/** What this machine tells the hub each minute, as the frame it sends. */
export const reportHere = (options: ReportOptions) =>
  Effect.gen(function* () {
    const host = yield* Host;

    const [
      nodes,
      links,
      vitals,
      rex,
      probed,
      chosen,
      installed,
      runs,
      settingUp,
      units,
    ] = yield* Effect.all(
      [
        tailnet,
        linksOf(options.t3),
        host.vitals(options.home),
        rexHere(options.home),
        probeApps(options.home),
        chosenHere(options.home),
        installedHere(options.home),
        runsHere(options.home),
        settingUpHere(options.home),
        unitsHere,
      ],
      { concurrency: 10 }
    );

    const roster = Option.getOrNull(Option.map(nodes, rosterOf));
    const apps = appsOf(probed, rex);

    const said = yield* askT3(
      options.t3Host,
      options.t3Port,
      roster === null ? options.t3Host : roster.self.dns || roster.self.ip
    );

    const report = {
      vitals,
      links,
      rex,
      apps,
      chosen,
      installed,
      settingUp,
      units,
      name: host.hostname,
      kind: options.kind,
      trusts: options.trusts(),
      t3: Option.match(said, { onNone: () => null, onSome: (s) => s.t3 }),
      platform: Option.match(said, {
        onNone: () => null,
        onSome: (s) => s.platform,
      }),
      tailnet: roster,
      runs: [],
    } satisfies Report;

    const frameOf = (kept: readonly Run[]) =>
      Schema.encodeSync(Report)({ ...report, runs: kept });

    return frameOf(fitRuns(runs, (kept) => keepable(frameOf(kept))));
  });
