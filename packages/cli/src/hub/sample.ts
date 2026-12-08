import {
  fleetSnapshot,
  nextRoster,
  ReportFields,
} from "@devbox/machine/fleet.ts";
import { DateTime, Option, Schema } from "effect";

import { revoke } from "./enroll.ts";
import type { Kv } from "./enroll.ts";
import { HISTORY_LIMIT, nextHistory, SAMPLE_SECONDS } from "./history.ts";
import type { History } from "./history.ts";
import type { HubSnapshot } from "./hub.ts";
import { emptyMonth, nextMonth } from "./month.ts";
import { nextOutages, outagesOf } from "./outages.ts";
import { nextPrograms } from "./programs.ts";
import type { Signer } from "./relay.ts";
import {
  forgetIn,
  monthIn,
  outagesIn,
  restore,
  rosterIn,
  serialize,
} from "./saved.ts";
import { tunnelOf } from "./tunnel.ts";
import type { Tunnels } from "./tunnel.ts";
import { loopingOf, nextUnits } from "./units.ts";
import { nextUsage } from "./usage.ts";
import { nextWatch } from "./watch.ts";

/** What the hub keeps on a spoke's socket: the machine it was enrolled as, and its latest report. */
export const Attachment = Schema.Struct({
  name: Schema.String,
  latest: Schema.NullOr(
    Schema.Struct({ report: ReportFields, receivedAt: Schema.Number })
  ),
});

export type Attachment = typeof Attachment.Type;

/**
 * The snapshot the page reads. This hub hands out join codes, which `enroll` tells the page, so
 * the page offers one where the hub on a machine shows a command per machine on the tailnet.
 */
export type Served = Omit<HubSnapshot, "key"> & {
  readonly key: string | null;
  readonly enroll: true;
};

/** What the hub has saved that the snapshot shows: the tunnels it made and its Cloudflare login. */
export interface Saved {
  readonly tunnels: Tunnels;
  readonly cloudflare: HubSnapshot["cloudflare"];
}

const NOTHING_SAVED: Saved = { tunnels: {}, cloudflare: null };

const SAMPLE_MS = SAMPLE_SECONDS * 1000;
const SAMPLED = "sampled";
const SAVED = "saved";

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

const resumedAt = (kv: Kv, at: number) =>
  Option.flatMap(Option.fromNullishOr(kv.get(SAVED)), (text) =>
    restore(text, at, HISTORY_LIMIT)
  );

const savedMonth = (kv: Kv) =>
  Option.flatMap(Option.fromNullishOr(kv.get(SAVED)), monthIn);

const savedOutages = (kv: Kv) =>
  Option.getOrUndefined(
    Option.flatMap(Option.fromNullishOr(kv.get(SAVED)), outagesIn)
  );

const savedRoster = (kv: Kv) =>
  Option.getOrUndefined(
    Option.flatMap(Option.fromNullishOr(kv.get(SAVED)), rosterIn)
  );

/**
 * Takes the sample for the minute `now` falls in, and the notices it brings. A minute already
 * sampled is skipped, since an alarm can run twice. Each minute between the last sample and this
 * one becomes unknown. Every machine that has reported is remembered, so one that stops reporting
 * samples as offline. An outage ends when its machine is said to be back.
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

  const resumed = Option.getOrUndefined(
    resumedAt(kv, (minute - 1) * SAMPLE_MS)
  );

  const received = receivedOf(attachments);
  const at = DateTime.makeUnsafe(now);
  const roster = nextRoster(savedRoster(kv), received, at);
  const snapshot = fleetSnapshot(received, at, undefined, roster);
  const watched = nextWatch(resumed?.watch, snapshot);
  const told = nextPrograms(resumed?.programs, snapshot);
  const strained = nextUsage(resumed?.usage, snapshot);
  const restarted = nextUnits(resumed?.units, snapshot);
  const history = nextHistory(resumed?.history, snapshot);

  kv.put(
    SAVED,
    serialize(
      {
        history,
        roster,
        watch: watched.watch,
        programs: told.programs,
        usage: strained.usage,
        units: restarted.units,
        month: nextMonth(Option.getOrUndefined(savedMonth(kv)), history, now),
        outages: nextOutages(
          savedOutages(kv),
          resumed?.watch,
          watched.watch,
          snapshot.generatedAt
        ),
      },
      new Date(minute * SAMPLE_MS).toISOString()
    )
  );
  kv.put(SAMPLED, String(minute));

  return [
    ...watched.notices,
    ...told.notices,
    ...strained.notices,
    ...restarted.notices,
  ];
};

/**
 * Forgets the machine `name`: its join tokens and codes, so its socket cannot come back, its
 * samples, its month and its outages, so its bars, charts, notices and outages go with it, and what
 * the hub remembers of it, so it leaves the page. Forgetting a machine the hub never knew changes nothing.
 */
export const forget = (kv: Kv, name: string) => {
  revoke(kv, name);

  const forgotten = Option.flatMap(
    Option.fromNullishOr(kv.get(SAVED)),
    (text) => forgetIn(text, name)
  );

  if (Option.isSome(forgotten)) {
    kv.put(SAVED, forgotten.value);
  }
};

/** The month of hourly usage, empty while the hub has none. */
export const servedMonth = (kv: Kv, now: number) =>
  Option.getOrElse(savedMonth(kv), () => emptyMonth(now));

const noHistory = (startedAt: string) =>
  ({
    startedAt,
    sampleSeconds: SAMPLE_SECONDS,
    states: {},
    latency: {},
    vitals: {},
  }) satisfies History;

/**
 * The machines whose sockets are open, as their reports say, and every other machine the hub
 * remembers, as offline, the history of the samples, the units the last sample found restarting
 * over and over, and the outages of the last 30 days. With the hub's key, it says which machines trust it.
 */
export const served = (
  kv: Kv,
  attachments: readonly Attachment[],
  now: number,
  signer: Pick<Signer, "key" | "fingerprint"> | null = null,
  saved: Saved = NOTHING_SAVED
) => {
  const snapshot = fleetSnapshot(
    receivedOf(attachments),
    DateTime.makeUnsafe(now),
    signer?.fingerprint,
    savedRoster(kv)
  );

  const resumed = Option.flatMap(sampledMinute(kv), (minute) =>
    resumedAt(kv, Math.max(minute * SAMPLE_MS, now - SAMPLE_MS))
  );

  return {
    ...snapshot,
    machines: snapshot.machines.map((m) => ({
      ...m,
      tunnel: tunnelOf(saved.tunnels, m.name),
    })),
    history: Option.match(resumed, {
      onNone: () => noHistory(snapshot.generatedAt),
      onSome: (sampled) => sampled.history,
    }),
    looping: loopingOf(Option.getOrUndefined(resumed)?.units),
    outages: outagesOf(
      savedOutages(kv),
      Option.getOrUndefined(resumed)?.watch,
      snapshot.machines
    ),
    latest: { t3: null },
    key: signer?.key ?? null,
    cloudflare: saved.cloudflare,
    enroll: true,
  } satisfies Served;
};
