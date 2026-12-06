import { DateTime, Schema } from "effect";

import { BARE_METAL, merge, T3Link, Tailnet } from "./snapshot.ts";
import type { Seen, Snapshot } from "./snapshot.ts";
import { dnsKey, SpokeFields } from "./vitals.ts";

const Peer = Schema.Struct({ name: Schema.String, ...Tailnet.fields });

/** What one spoke tells the hub about itself and the tailnet it sees. */
export const ReportFields = Schema.Struct({
  ...SpokeFields.fields,
  name: Schema.String,
  t3: Schema.NullOr(
    Schema.Struct({
      environmentId: Schema.String,
      label: Schema.String,
      version: Schema.NullOr(Schema.String),
      url: Schema.NullOr(Schema.String),
      latencyMs: Schema.Number,
    })
  ),
  platform: Schema.NullOr(Schema.String),
  links: Schema.Array(T3Link),
  tailnet: Schema.NullOr(
    Schema.Struct({ self: Tailnet, peers: Schema.Array(Peer) })
  ),
  /**
   * How long, in whole milliseconds, the hub took to answer this spoke's last report it answered.
   * Null before the hub has answered one on this socket. Absent from a spoke too old to time it.
   */
  hubMs: Schema.optional(
    Schema.NullOr(
      Schema.Number.pipe(Schema.check(Schema.isGreaterThanOrEqualTo(0)))
    )
  ),
});

/** A report as JSON text, parsed where the hub reads it. */
export const Report = Schema.fromJsonString(ReportFields);

export type Report = typeof Report.Type;

export interface Received {
  readonly report: Report;
  readonly receivedAt: DateTime.Utc;
}

const STALE_MS = 150_000;

const keyOf = (name: string) => name.toLowerCase();

const newestFresh = (received: readonly Received[], now: DateTime.Utc) => {
  const cutoff = DateTime.toEpochMillis(now) - STALE_MS;
  const newest = new Map<string, Received>();

  for (const r of received) {
    const at = DateTime.toEpochMillis(r.receivedAt);
    const key = keyOf(r.report.name);
    const kept = newest.get(key);

    if (
      at >= cutoff &&
      (kept === undefined || at > DateTime.toEpochMillis(kept.receivedAt))
    ) {
      newest.set(key, r);
    }
  }

  return [...newest.values()]
    .toSorted(
      (a, b) =>
        DateTime.toEpochMillis(b.receivedAt) -
        DateTime.toEpochMillis(a.receivedAt)
    )
    .map((r) => r.report);
};

const reported = (report: Report) =>
  ({
    name: report.name,
    here: false,
    tailscale: report.tailnet?.self ?? null,
    latencyMs: report.hubMs ?? null,
    t3: report.t3,
    platform: report.platform,
    spoke: {
      kind: report.kind,
      vitals: report.vitals,
      trusts: report.trusts,
      rex: report.rex,
      apps: report.apps,
      chosen: report.chosen,
      installed: report.installed,
      runs: report.runs,
      settingUp: report.settingUp,
      units: report.units,
      devbox: report.devbox,
    },
    rex: null,
  }) satisfies Seen;

const rostered = ({ name, ...tailscale }: typeof Peer.Type) =>
  ({
    name,
    tailscale,
    here: false,
    latencyMs: null,
    t3: null,
    platform: null,
    spoke: null,
    rex: null,
  }) satisfies Seen;

const dnsElseAddress = (at: { readonly ip: string; readonly dns: string }) => {
  if (at.dns !== "") {
    return [`dns:${dnsKey(at.dns)}`];
  }

  return at.ip === "" ? [] : [`ip:${at.ip}`];
};

const identities = (
  name: string,
  at: { readonly ip: string; readonly dns: string } | null
) => [`name:${keyOf(name)}`, ...(at === null ? [] : dnsElseAddress(at))];

const seenFrom = (reports: readonly Report[]) => {
  const peers = new Map<string, typeof Peer.Type>();

  for (const peer of reports.flatMap((r) => r.tailnet?.peers ?? [])) {
    if (!peers.has(keyOf(peer.name))) {
      peers.set(keyOf(peer.name), peer);
    }
  }

  const reporting = new Set(
    reports.flatMap((r) => identities(r.name, r.tailnet?.self ?? null))
  );

  return [
    ...reports.map(reported),
    ...[...peers.values()].flatMap((peer) =>
      identities(peer.name, peer).some((id) => reporting.has(id))
        ? []
        : [rostered(peer)]
    ),
  ];
};

/**
 * The snapshot the page reads, built from the reports received by `now`. A report older than
 * 150 s counts as none, and the newest report of a name wins. A machine with no report of its own
 * comes from the newest roster that lists it. A link reported twice counts once, the newest.
 */
export const fleetSnapshot = (
  received: readonly Received[],
  now: DateTime.Utc,
  hubKey?: string
) => {
  const reports = newestFresh(received, now);
  const links = new Map<string, T3Link>();

  for (const link of reports.flatMap((r) => r.links)) {
    if (!links.has(link.environmentId)) {
      links.set(link.environmentId, link);
    }
  }

  const snapshot: Snapshot = {
    generatedAt: DateTime.formatIso(now),
    tailscale: reports.some((r) => r.tailnet !== null),
    machines: merge(seenFrom(reports), [...links.values()], BARE_METAL, hubKey),
  };

  return snapshot;
};
