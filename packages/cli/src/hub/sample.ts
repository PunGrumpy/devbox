import {
  fleetSnapshot,
  nextRoster,
  Peer,
  ReportFields,
} from "@devbox/machine/fleet.ts";
import { Inventory } from "@devbox/machine/inventory.ts";
import { WorkspaceHalf } from "@devbox/machine/wire.ts";
import { DateTime, Option, Schema } from "effect";

import { backupTroublesOf } from "./backups.ts";
import { measuredAgain } from "./disks.ts";
import { HOST_PASSED_OVER, revoke, stillJoined } from "./enroll.ts";
import type { Kv } from "./enroll.ts";
import { nextKept } from "./fold.ts";
import { HISTORY_LIMIT, marked, SAMPLE_MS, SAMPLE_SECONDS } from "./history.ts";
import type { History } from "./history.ts";
import type { HubMachine, HubSnapshot } from "./hub.ts";
import { keptLatest } from "./latest.ts";
import { emptyMonth } from "./month.ts";
import { outagesOf, watchedOf } from "./outages.ts";
import { projectTroublesOf } from "./project-troubles.ts";
import type { Signer } from "./relay.ts";
import { dayAt, forgetRows, monthAt, moveOut } from "./rows.ts";
import { forgetIn, keptIn, readIn, serialize } from "./saved.ts";
import { dropSkills } from "./skill-lists.ts";
import { madeAt, tunnelOf } from "./tunnel.ts";
import type { Tunnels } from "./tunnel.ts";
import { loopingOf } from "./units.ts";

/** What the hub keeps on a spoke's socket: the machine it was enrolled as, and its latest report. */
export const Attachment = Schema.Struct({
  name: Schema.String,
  latest: Schema.NullOr(
    Schema.Struct({ report: ReportFields, receivedAt: Schema.Number })
  ),
});

export type Attachment = typeof Attachment.Type;

/** A machine's latest inventory, with when the hub received it, as an ISO time. */
export type ServedHost = Inventory & { readonly receivedAt: string };

/**
 * What the hub says of the half it merged into a machine: when it received that half, as an ISO
 * time, or null before it has read one, and why it passed over the latest half it was sent, or null
 * when it read it. Once the machine's devboxd says the half is missing, the hub takes none of `t3`,
 * `t3Work` and `otherAgents` from the half it kept, so a workspace that stopped answering never reads
 * as running T3 Code or an agent.
 */
export interface ServedHalf {
  readonly receivedAt: string | null;
  readonly passedOver: string | null;
}

/**
 * The snapshot the page reads. This hub hands out join codes, which `enroll` tells the page, so
 * the page offers one where the hub on a machine shows a command per machine on the tailnet. A
 * machine whose spoke has sent an inventory has its latest as `host`, and one that has not has no
 * `host`. While what it sends is longer than the hub reads, `host` is the last one that was not, and
 * `hostPassedOver` is when the hub passed over the first that was, as an ISO time. A machine whose
 * devboxd keeps a workspace has what the hub says of its half as `half`.
 */
export type Served = Omit<HubSnapshot, "key" | "machines"> & {
  readonly machines: readonly (HubMachine & {
    readonly host?: ServedHost;
    readonly hostPassedOver?: string;
    readonly half?: ServedHalf;
  })[];
  readonly key: string | null;
  readonly enroll: true;
};

/** What the hub has saved that the snapshot shows: the tunnels it made and its Cloudflare login. */
export interface Saved {
  readonly tunnels: Tunnels;
  readonly cloudflare: HubSnapshot["cloudflare"];
}

const NOTHING_SAVED: Saved = { tunnels: {}, cloudflare: null };

const SAMPLED = "sampled";
const SAVED = "saved";
const HOST = "host:";
const HALF = "half:";
const PEERS = "peers";

const PEER_STALE_MS = 150_000;

const PEER_FRESH_MS = 30_000;
const MAX_PEERS = 1000;
const MAX_PEER_NAME = 253;
const MAX_PEER_BYTES = 1024;

const KeptPeers = Schema.fromJsonString(
  Schema.Array(Schema.Struct({ at: Schema.Number, peer: Peer }))
);

const KeptHost = Schema.fromJsonString(
  Schema.Struct({ host: Inventory, receivedAt: Schema.Number })
);

const KeptHalf = Schema.fromJsonString(
  Schema.Struct({
    half: WorkspaceHalf,
    receivedAt: Schema.NullOr(Schema.Number),
    passedOver: Schema.NullOr(Schema.String),
  })
);

/** When the sample after the one due at `now` is due: the start of the next minute. */
export const nextSampleAt = (now: number) =>
  (Math.floor(now / SAMPLE_MS) + 1) * SAMPLE_MS;

const receivedOf = (attachments: readonly Attachment[]) =>
  attachments.flatMap(({ latest }) =>
    latest === null
      ? []
      : [
          {
            report: latest.report,
            receivedAt: DateTime.makeUnsafe(latest.receivedAt),
          },
        ]
  );

const sampledMinute = (kv: Kv) =>
  Option.filter(
    Option.map(Option.fromNullishOr(kv.get(SAMPLED)), Number),
    Number.isSafeInteger
  );

const readAt = (kv: Kv, at: number) =>
  Option.getOrUndefined(
    Option.flatMap(Option.fromNullishOr(kv.get(SAVED)), (text) =>
      readIn(text, at, HISTORY_LIMIT)
    )
  );

const keptOf = (kv: Kv) =>
  Option.getOrUndefined(
    Option.flatMap(Option.fromNullishOr(kv.get(SAVED)), keptIn)
  );

/**
 * Takes the sample for the minute `now` falls in, and the notices it brings. A minute already
 * sampled is skipped, since an alarm can run twice. Each minute between the last sample and this
 * one becomes unknown. Every machine that has reported is remembered, so one that stops reporting
 * samples as offline. An outage ends when its machine is said to be back, and a machine listed for
 * the first time is watched from this sample on.
 */
export const tick = (
  kv: Kv,
  attachments: readonly Attachment[],
  now: number
) => {
  const minute = Math.floor(now / SAMPLE_MS);
  const last = sampledMinute(kv);

  if (Option.isSome(last) && last.value >= minute) {
    return [];
  }

  const before = moveOut(
    kv,
    readAt(kv, (minute - 1) * SAMPLE_MS) ?? {},
    minute
  );

  const received = receivedOf(
    withPeers(kv, withHalves(halvesIn(kv), attachments), now)
  );

  const at = DateTime.makeUnsafe(now);
  const roster = nextRoster(before.roster, received, at);

  const snapshot = fleetSnapshot(received, at, undefined, roster);

  const { kept, notices } = nextKept(
    before,
    {
      ...snapshot,
      machines: snapshot.machines.map((m) => ({ ...m, ...hostIn(kv, m) })),
    },
    roster
  );

  kv.put(SAVED, serialize(kept, new Date(minute * SAMPLE_MS).toISOString()));
  kv.put(SAMPLED, String(minute));

  return notices;
};

const hostKey = (name: string) => `${HOST}${name.toLowerCase()}`;

const passedOverKey = (name: string) =>
  `${HOST_PASSED_OVER}${name.toLowerCase()}`;

const passedOverIn = (kv: Kv) => {
  const since = new Map(kv.list(HOST_PASSED_OVER));

  return (name: string) => since.get(passedOverKey(name));
};

/**
 * Keeps `host` as the latest inventory of the machine `name`, in place of the one before, with when
 * the hub received it, and ends what `passOverHost` said. A machine that holds no join token, such as
 * one the hub has just forgotten while its socket has yet to close, has nothing kept.
 */
export const keepHost = (
  kv: Kv,
  name: string,
  host: Inventory,
  receivedAt: number
) => {
  if (stillJoined(kv, [{ name }]).length > 0) {
    kv.put(hostKey(name), Schema.encodeSync(KeptHost)({ host, receivedAt }));

    if (passedOverIn(kv)(name) !== undefined) {
      kv.delete(passedOverKey(name));
    }
  }
};

/**
 * Keeps the inventory the machine `name` sent before, and since when the hub has passed over what it
 * sends, until it reads one again. Only the first one passed over is written, since a machine sends
 * one each minute.
 */
export const passOverHost = (kv: Kv, name: string, receivedAt: number) => {
  if (
    passedOverIn(kv)(name) === undefined &&
    stillJoined(kv, [{ name }]).length > 0
  ) {
    kv.put(passedOverKey(name), new Date(receivedAt).toISOString());
  }
};

const hostOf = (kv: Kv, name: string) =>
  Option.map(
    Option.flatMap(
      Option.fromNullishOr(kv.get(hostKey(name))),
      Schema.decodeUnknownOption(KeptHost)
    ),
    ({ host, receivedAt }) =>
      ({
        ...host,
        receivedAt: new Date(receivedAt).toISOString(),
      }) satisfies ServedHost
  );

const hostIn = (
  kv: Kv,
  { name, vitals }: Pick<HubMachine, "name" | "vitals">
) =>
  Option.match(hostOf(kv, name), {
    onNone: () => ({}),
    onSome: (host) => ({
      host: { ...host, disks: measuredAgain(host.disks, vitals) },
    }),
  });

const halfKey = (name: string) => `${HALF}${name.toLowerCase()}`;

const halfOf = (kv: Kv, name: string) =>
  Option.flatMap(
    Option.fromNullishOr(kv.get(halfKey(name))),
    Schema.decodeUnknownOption(KeptHalf)
  );

const keptHalf = (kv: Kv, name: string, kept: typeof KeptHalf.Type) => {
  if (stillJoined(kv, [{ name }]).length > 0) {
    kv.put(halfKey(name), Schema.encodeSync(KeptHalf)(kept));
  }
};

/**
 * Keeps `half` as the latest half of the workspace on the machine `name`, in place of the one
 * before, with when the hub received it. A machine that holds no join token has nothing kept.
 */
export const keepHalf = (
  kv: Kv,
  name: string,
  half: WorkspaceHalf,
  receivedAt: number
) => {
  keptHalf(kv, name, { half, receivedAt, passedOver: null });
};

/**
 * Keeps the half the machine `name` sent before, and says why the hub passed over the latest, until
 * it reads one again.
 */
export const passOverHalf = (kv: Kv, name: string, why: string) => {
  const kept = Option.getOrElse(halfOf(kv, name), () => ({
    half: {},
    receivedAt: null,
    passedOver: null,
  }));

  if (kept.passedOver !== why) {
    keptHalf(kv, name, { ...kept, passedOver: why });
  }
};

/** What the machine `name` can clear, as the latest half the hub kept of it says. */
export const storageOf = (kv: Kv, name: string) =>
  Option.getOrUndefined(halfOf(kv, name))?.half.storage;

const halvesIn = (kv: Kv) => {
  const read = new Map<string, ReturnType<typeof halfOf>>();

  return (name: string) => {
    const key = halfKey(name);
    const half = read.get(key) ?? halfOf(kv, name);
    read.set(key, half);

    return half;
  };
};

type Halves = ReturnType<typeof halvesIn>;

const withHalves = (halves: Halves, attachments: readonly Attachment[]) =>
  attachments.map((attachment) => {
    const { latest } = attachment;

    if (latest === null || latest.report.workspace === undefined) {
      return attachment;
    }

    const { report } = latest;
    const hasWorkspace = report.workspace?.missing === null;

    return Option.match(halves(attachment.name), {
      onNone: () => attachment,
      onSome: ({ half }) =>
        ({
          ...attachment,
          latest: {
            ...latest,
            report: {
              ...report,
              ...half,
              t3: hasWorkspace && half.t3 !== undefined ? half.t3 : report.t3,
              t3Work: hasWorkspace ? half.t3Work : undefined,
              otherAgents: hasWorkspace ? half.otherAgents : undefined,
            },
          },
        }) satisfies Attachment,
    });
  });

const peersOf = (kv: Kv) =>
  Option.getOrElse(
    Option.flatMap(
      Option.fromNullishOr(kv.get(PEERS)),
      Schema.decodeUnknownOption(KeptPeers)
    ),
    () => []
  );

/**
 * Keeps each device of `peers` in the one table every machine's reports share, with when it was
 * last listed. An entry stays as it is until it is 30 seconds old, so a minute of reports from a
 * fleet on one tailnet writes the table a few times, not once for each machine. An entry nobody has
 * listed for 150 seconds is dropped, as `fleetSnapshot` drops a report that old. A device whose
 * name or whose JSON is longer than any Tailscale name, and one past the thousandth, is left out,
 * so one machine's report cannot crowd the table.
 */
export const keepPeers = (kv: Kv, peers: readonly Peer[], now: number) => {
  const was = peersOf(kv);
  const kept = new Map<string, { at: number; peer: Peer }>();

  for (const entry of was) {
    if (now - entry.at <= PEER_STALE_MS) {
      kept.set(entry.peer.name.toLowerCase(), entry);
    }
  }

  let changed = kept.size !== was.length;

  const takes = (had: { readonly at: number } | undefined) =>
    had === undefined ? kept.size < MAX_PEERS : now - had.at >= PEER_FRESH_MS;

  for (const peer of peers) {
    const key = peer.name.toLowerCase();
    const had = kept.get(key);

    if (
      peer.name.length > MAX_PEER_NAME ||
      JSON.stringify(peer).length > MAX_PEER_BYTES ||
      !takes(had)
    ) {
      continue;
    }

    kept.set(key, { at: now, peer });
    changed = true;
  }

  if (changed) {
    kv.put(PEERS, Schema.encodeSync(KeptPeers)([...kept.values()]));
  }
};

const withPeers = (kv: Kv, attachments: readonly Attachment[], now: number) => {
  const fresh = peersOf(kv).flatMap(({ at, peer }) =>
    now - at <= PEER_STALE_MS ? [peer] : []
  );

  if (fresh.length === 0) {
    return attachments;
  }

  let newest: Attachment | undefined;

  for (const each of attachments) {
    const { latest } = each;
    const found = newest?.latest ?? null;

    if (
      latest !== null &&
      latest.report.tailnet !== null &&
      (found === null || latest.receivedAt > found.receivedAt)
    ) {
      newest = each;
    }
  }

  return attachments.map((each) => {
    const { latest } = each;

    if (each !== newest || latest === null || latest.report.tailnet === null) {
      return each;
    }

    const { tailnet } = latest.report;

    return {
      ...each,
      latest: {
        ...latest,
        report: {
          ...latest.report,
          tailnet: { self: tailnet.self, peers: [...tailnet.peers, ...fresh] },
        },
      },
    } satisfies Attachment;
  });
};

const NO_HALF = { receivedAt: null, passedOver: null } satisfies ServedHalf;

const servedHalfOf = (
  halves: Halves,
  machine: Pick<HubMachine, "name" | "workspace">
) => {
  if (machine.workspace === undefined) {
    return {};
  }

  return {
    half: Option.match(halves(machine.name), {
      onNone: () => NO_HALF,
      onSome: ({ receivedAt, passedOver }) =>
        ({
          receivedAt:
            receivedAt === null ? null : new Date(receivedAt).toISOString(),
          passedOver,
        }) satisfies ServedHalf,
    }),
  };
};

/**
 * Drops the inventory and the half the machine `name` sent and the list of its skills, once another
 * agent joins under its name, since they are what the agent before it said. A spoke sends no
 * inventory and no half, so it would show them for good.
 */
export const dropSent = (kv: Kv, name: string) => {
  kv.delete(hostKey(name));
  kv.delete(passedOverKey(name));
  kv.delete(halfKey(name));
  dropSkills(kv, name);
};

/**
 * Forgets the machine `name`: its join tokens and codes, so its socket cannot come back, its
 * samples, its month, its outages and since when it was watched, so its bars, charts, notices and
 * outages go with it, its inventory, its workspace's half, the list of its skills, and last what the hub remembers of it, so
 * it leaves the page once nothing else of it is left. Forgetting a machine the hub never knew
 * changes nothing.
 */
export const forget = (kv: Kv, name: string) => {
  revoke(kv, name);
  dropSent(kv, name);
  forgetRows(kv, name);

  const forgotten = Option.flatMap(
    Option.fromNullishOr(kv.get(SAVED)),
    (text) => forgetIn(text, name)
  );

  if (Option.isSome(forgotten)) {
    kv.put(SAVED, forgotten.value);
  }
};

/** The month of hourly usage, empty while the hub has none. */
export const servedMonth = (kv: Kv, now: number) => {
  const month = keptOf(kv)?.month;

  return month === undefined ? emptyMonth(now) : monthAt(kv, month);
};

const noHistory = (startedAt: string) =>
  ({
    startedAt,
    sampleSeconds: SAMPLE_SECONDS,
    states: {},
    latency: {},
    vitals: {},
  }) satisfies History;

const servedPassedOver = (hostPassedOver: string | undefined) =>
  hostPassedOver === undefined ? {} : { hostPassedOver };

const seenAt = (
  kv: Kv,
  attachments: readonly Attachment[],
  now: number,
  signer: Pick<Signer, "key" | "fingerprint"> | null,
  saved: Saved
) => {
  const sampled = sampledMinute(kv);

  const end = Option.match(sampled, {
    onNone: () => now,
    onSome: (minute) => Math.max(minute * SAMPLE_MS, now - SAMPLE_MS),
  });

  const kept = readAt(kv, end);
  const resumed = Option.isSome(sampled) ? kept : undefined;
  const halves = halvesIn(kv);
  const passedOver = passedOverIn(kv);

  const snapshot = fleetSnapshot(
    receivedOf(withPeers(kv, withHalves(halves, attachments), now)),
    DateTime.makeUnsafe(now),
    signer?.fingerprint,
    kept?.roster
  );

  return {
    day: {
      end,
      isSampled: Option.contains(sampled, Math.floor(end / SAMPLE_MS)),
      kept: resumed?.history,
    },
    machines: {
      ...snapshot,
      machines: snapshot.machines.map((m) => ({
        ...m,
        tunnel: tunnelOf(saved.tunnels, m.name),
        ...hostIn(kv, m),
        ...servedPassedOver(passedOver(m.name)),
        ...servedHalfOf(halves, m),
      })),
      looping: loopingOf(resumed?.units),
      backupTroubles: backupTroublesOf(resumed?.backups),
      projectTroubles: projectTroublesOf(resumed?.projects),
      outages: outagesOf(kept?.outages, resumed?.watch, snapshot.machines),
      watched: watchedOf(kept?.watched, snapshot.machines),
      latest: keptLatest(kv),
      key: signer?.key ?? null,
      tunnels: madeAt(saved.tunnels),
      cloudflare: saved.cloudflare,
      enroll: true,
    } satisfies Omit<Served, "history">,
  };
};

/**
 * `served` without the history of the samples, for what does not show it. The day's samples are most
 * of what the hub keeps, so reading them is most of what `served` costs.
 */
export const servedNow = (
  kv: Kv,
  attachments: readonly Attachment[],
  now: number,
  signer: Pick<Signer, "key" | "fingerprint"> | null = null,
  saved: Saved = NOTHING_SAVED
) => seenAt(kv, attachments, now, signer, saved).machines;

const withDay = (
  kv: Kv,
  { day: { end, kept }, machines }: ReturnType<typeof seenAt>
) => {
  const newest = Math.floor(end / SAMPLE_MS);

  const history: History =
    kept === undefined
      ? noHistory(machines.generatedAt)
      : dayAt(kv, kept, newest);

  return { newest, shown: { ...machines, history } satisfies Served };
};

/**
 * The machines whose sockets are open, as their reports say, and every other machine the hub
 * remembers, as offline, each with the latest inventory the hub kept of it, the history of the
 * samples, the units the last sample found restarting over and over, what it found wrong with their
 * backups and with their projects, the outages of the last 30 days, since when each machine has been watched, and the newest
 * T3 Code and t3os it was last told of. With the hub's key, it says which machines trust it.
 */
export const served = (
  kv: Kv,
  attachments: readonly Attachment[],
  now: number,
  signer: Pick<Signer, "key" | "fingerprint"> | null = null,
  saved: Saved = NOTHING_SAVED
) => withDay(kv, seenAt(kv, attachments, now, signer, saved)).shown;

/**
 * `served` with its history marked, for a page that asks later for only the samples after it. The
 * number of a sample is its minute, and a run is the minute the hub took its first sample in. There
 * is no mark while the last minutes are blank for want of a sample, since a clock that is set back
 * can still bring one.
 */
export const servedMarked = (
  kv: Kv,
  attachments: readonly Attachment[],
  now: number,
  signer: Pick<Signer, "key" | "fingerprint"> | null = null,
  saved: Saved = NOTHING_SAVED
) => {
  const seen = seenAt(kv, attachments, now, signer, saved);
  const { newest, shown } = withDay(kv, seen);

  if (!seen.day.isSampled) {
    return shown;
  }

  const first = Date.parse(shown.history.startedAt);

  return {
    ...shown,
    history: marked(shown.history, Math.floor(first / SAMPLE_MS), newest),
  };
};
