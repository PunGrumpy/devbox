import { Effect, Option, Schema } from "effect";

import { Report } from "../hub/fleet.ts";
import { askT3, linksOf, tailnet } from "../hub/machines.ts";
import type { Seen } from "../hub/snapshot.ts";
import { Host } from "../machine/host.ts";
import { appsOf, probeApps } from "./apps.ts";
import { chosenHere } from "./chosen.ts";
import { rexHere } from "./rex.ts";
import type { SelfKind } from "./vitals.ts";

export interface ReportOptions {
  readonly kind: SelfKind;
  /** Fingerprints of the hub keys this spoke trusts. */
  readonly trusts: readonly string[];
  /** The directory whose disk the vitals measure. */
  readonly home: string;
  /** Where T3 Code answers on this machine. */
  readonly t3Host: string;
  readonly t3Port: number;
  /** The `t3` that lists this machine's links, or none to find one. */
  readonly t3: Option.Option<string>;
}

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

    const [nodes, links, vitals, rex, probed, chosen] = yield* Effect.all(
      [
        tailnet,
        linksOf(options.t3),
        host.vitals(options.home),
        rexHere(options.home),
        probeApps(options.home),
        chosenHere(options.home),
      ],
      { concurrency: 6 }
    );

    const roster = Option.getOrNull(Option.map(nodes, rosterOf));
    const apps = appsOf(probed, rex);

    const said = yield* askT3(
      options.t3Host,
      options.t3Port,
      roster === null ? options.t3Host : roster.self.dns || roster.self.ip
    );

    return Schema.encodeSync(Report)({
      vitals,
      links,
      rex,
      apps,
      chosen,
      name: host.hostname,
      kind: options.kind,
      trusts: options.trusts,
      t3: Option.match(said, { onNone: () => null, onSome: (s) => s.t3 }),
      platform: Option.match(said, {
        onNone: () => null,
        onSome: (s) => s.platform,
      }),
      tailnet: roster,
    });
  });
