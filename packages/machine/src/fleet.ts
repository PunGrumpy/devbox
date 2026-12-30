import { DateTime, Schema } from "effect";

import { BARE_METAL, merge, T3Link, Tailnet } from "./snapshot.ts";
import type { Seen, Snapshot } from "./snapshot.ts";
import { Storage } from "./storage.ts";
import { Daemon, dnsKey, SpokeFields, WorkspaceStatus } from "./vitals.ts";

/** One device a spoke sees on its tailnet: its name and where the tailnet says it is. */
export const Peer = Schema.Struct({ name: Schema.String, ...Tailnet.fields });

export type Peer = typeof Peer.Type;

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
  /** The devboxd that sent this report. Absent from a spoke, and from a devboxd too old to say. */
  daemon: Schema.optionalKey(Daemon),
  /** The workspace devboxd keeps here. Absent from a spoke, and from a devboxd that keeps none. */
  workspace: Schema.optionalKey(WorkspaceStatus),
  /** What the machine can clear. Absent from one too old to look, and until its agent says. */
  storage: Schema.optional(Storage),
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

/**
 * What the hub keeps of a machine whose spoke or T3 Code answered: when it last answered, the kind
 * the hub saw, its tailnet address or null off the tailnet, and the T3 Code its spoke
 * last reported, kept through later reports that have none, since a link elsewhere still points
 * at T3 Code that stopped. `t3` is absent when it never reported one, and from a roster saved
 * before the hub kept it.
 */
export const Known = Schema.Struct({
  lastHeard: Schema.String,
  kind: Schema.Union([SpokeFields.fields.kind, Schema.Literal("windows")]),
  tailnet: Schema.NullOr(
    Schema.Struct({ ip: Schema.String, dns: Schema.String, os: Schema.String })
  ),
  t3: Schema.optionalKey(
    Schema.Struct({ environmentId: Schema.String, label: Schema.String })
  ),
});

export type Known = typeof Known.Type;

/** What the hub remembers about each machine, by name. */
export const Roster = Schema.Record(Schema.String, Known);

export type Roster = typeof Roster.Type;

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

  return [...newest.values()].toSorted(
    (a, b) =>
      DateTime.toEpochMillis(b.receivedAt) -
      DateTime.toEpochMillis(a.receivedAt)
  );
};

const knownOf = ({ report, receivedAt }: Received, before?: Known) => {
  const known: Known = {
    lastHeard: DateTime.formatIso(receivedAt),
    kind: report.kind,
    tailnet:
      report.tailnet === null
        ? null
        : {
            ip: report.tailnet.self.ip,
            dns: report.tailnet.self.dns,
            os: report.tailnet.self.os,
          },
  };

  const t3 = report.t3 ?? before?.t3;

  return (
    t3 === undefined
      ? known
      : {
          ...known,
          t3: { environmentId: t3.environmentId, label: t3.label },
        }
  ) satisfies Known;
};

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

const reportingIds = (reports: readonly Report[]) =>
  new Set(reports.flatMap((r) => identities(r.name, r.tailnet?.self ?? null)));

const silentIn = (roster: Roster, reporting: ReadonlySet<string>) =>
  Object.entries(roster).filter(
    ([name, known]) =>
      !identities(name, known.tailnet).some((id) => reporting.has(id))
  );

/**
 * The roster after the reports received by `now`. Each machine with a fresh report is written as
 * it reports now, under the name it reports now, and every other machine is kept as it was. A
 * machine that reports from the tailnet address of one remembered under another name replaces it.
 */
export const nextRoster = (
  previous: Roster | undefined,
  received: readonly Received[],
  now: DateTime.Utc
) => {
  const fresh = newestFresh(received, now);

  const roster: Roster = Object.fromEntries([
    ...silentIn(previous ?? {}, reportingIds(fresh.map((r) => r.report))),
    ...fresh.map(
      (r) => [r.report.name, knownOf(r, previous?.[r.report.name])] as const
    ),
  ]);

  return roster;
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
      backup: report.backup,
      devbox: report.devbox,
      t3Work: report.t3Work,
      otherAgents: report.otherAgents,
      accounts: report.accounts,
      copying: report.copying,
      os: report.os,
      doctor: report.doctor,
      users: report.users,
      backupSetup: report.backupSetup,
      dotfiles: report.dotfiles,
      skills: report.skills,
    },
    rex: null,
    daemon: report.daemon,
    workspace: report.workspace,
    storage: report.storage,
  }) satisfies Seen;

const rostered = ({ name, ...tailscale }: Peer) =>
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

const asOffline = (tailnet: Known["tailnet"]) =>
  tailnet === null ? null : { ...tailnet, online: false, lastSeen: null };

const remembered = (name: string, known: Known, peer: Peer | undefined) =>
  ({
    name,
    here: false,
    tailscale:
      peer === undefined ? asOffline(known.tailnet) : rostered(peer).tailscale,
    latencyMs: null,
    t3:
      known.t3 === undefined
        ? null
        : { ...known.t3, version: null, url: null, latencyMs: null },
    platform: null,
    spoke: null,
    rex: null,
    remembered: { kind: known.kind, lastHeard: known.lastHeard },
  }) satisfies Seen;

const seenFrom = (reports: readonly Report[], roster: Roster) => {
  const peers = new Map<string, Peer>();

  for (const peer of reports.flatMap((r) => r.tailnet?.peers ?? [])) {
    if (!peers.has(keyOf(peer.name))) {
      peers.set(keyOf(peer.name), peer);
    }
  }

  const reporting = reportingIds(reports);

  const silent = silentIn(roster, reporting).map(([name, known]) => {
    const ids = new Set(identities(name, known.tailnet));

    const peer = [...peers.values()].find((p) =>
      identities(p.name, p).some((id) => ids.has(id))
    );

    if (peer !== undefined) {
      peers.delete(keyOf(peer.name));
    }

    return remembered(name, known, peer);
  });

  return [
    ...reports.map(reported),
    ...silent,
    ...[...peers.values()].flatMap((peer) =>
      identities(peer.name, peer).some((id) => reporting.has(id))
        ? []
        : [rostered(peer)]
    ),
  ];
};

/**
 * The snapshot the page reads, built from the reports received by `now`. A report older than
 * 150 s counts as none, and the newest report of a name wins. A machine in `roster` with no fresh
 * report shows offline, with when the hub last heard from it, unless a reporting machine's tailnet
 * says otherwise, and a link to the T3 Code it last reported joins it. Any other machine with no
 * report of its own comes from the newest tailnet that lists it. A link reported twice counts once,
 * the newest.
 */
export const fleetSnapshot = (
  received: readonly Received[],
  now: DateTime.Utc,
  hubKey?: string,
  roster: Roster = {}
) => {
  const reports = newestFresh(received, now).map((r) => r.report);
  const links = new Map<string, T3Link>();

  for (const link of reports.flatMap((r) => r.links)) {
    if (!links.has(link.environmentId)) {
      links.set(link.environmentId, link);
    }
  }

  const snapshot: Snapshot = {
    generatedAt: DateTime.formatIso(now),
    tailscale: reports.some((r) => r.tailnet !== null),
    machines: merge(
      seenFrom(reports, roster),
      [...links.values()],
      BARE_METAL,
      hubKey
    ),
  };

  return snapshot;
};
