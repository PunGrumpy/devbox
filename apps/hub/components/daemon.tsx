"use client";

import {
  Meter,
  MeterIndicator,
  MeterLabel,
  MeterTrack,
  MeterValue,
} from "@ui-sdk/react/meter";

import { BrandMark } from "@/components/brand";
import { useCopied } from "@/components/copy";
import { EmptyCard, Frame, Panel } from "@/components/frame";
import { RingGauge } from "@/components/gauge";
import { CopyIcon } from "@/components/icons";
import { SeverityMark } from "@/components/mark";
import { Clipped } from "@/components/popover";
import { Fill } from "@/components/vitals";
import { LEVEL_SEVERITY } from "@/lib/attention";
import { staleNote } from "@/lib/host";
import { LEVEL_WORD } from "@/lib/machines";
import type { Cloudflare, Level, Machine } from "@/lib/machines";
import { liveOf, servicesOf, storageOf, summaryOf } from "@/lib/summary";
import type {
  Reading,
  StorageDisk,
  SummaryRow,
  UnitLevel,
} from "@/lib/summary";

const FILL = {
  high: "bg-destructive",
  ok: "bg-soft",
  warning: "bg-accent",
} satisfies Record<Level, string>;

const LevelWord = ({ level }: { level: Level }) =>
  LEVEL_WORD[level] === null ? null : (
    <span className="sr-only">{`, ${LEVEL_WORD[level]}`}</span>
  );

const CopyValue = ({ text }: { text: string }) => {
  const { copied, copy } = useCopied(text);

  return (
    <span className="flex min-w-0 items-center gap-1.5">
      <span className="min-w-0 font-mono text-[0.8125rem] wrap-anywhere">
        {text}
      </span>
      <button
        aria-label={copied ? "Copied" : `Copy ${text}`}
        className="text-muted hover:text-ink press grid size-5 shrink-0 cursor-copy place-items-center rounded-full transition-[color] duration-(--speed-quick)"
        onClick={() => {
          void copy();
        }}
        type="button"
      >
        <CopyIcon className="size-3.5" copied={copied} />
      </button>
    </span>
  );
};

const Fact = ({ brand, code, copy, label, note, value }: SummaryRow) => (
  <div className="min-w-0">
    <dt className="text-muted text-xs">{label}</dt>
    <dd className="mt-1 flex min-w-0 items-center gap-1.5 tabular-nums">
      {brand === null ? null : <BrandMark brand={brand} className="size-3.5" />}
      {copy ? (
        <CopyValue text={value} />
      ) : (
        <Clipped>
          {value}
          {code === null ? null : (
            <>
              {" · "}
              <span className="font-mono text-[0.8125rem]">{code}</span>
            </>
          )}
          {note === null ? null : (
            <span className="text-soft">{` ${note}`}</span>
          )}
        </Clipped>
      )}
    </dd>
  </div>
);

interface SummaryProps {
  cloudflare: Cloudflare | null;
  machine: Machine;
  now: number;
}

/**
 * What a machine is, four facts to a row from the `side` breakpoint and two below it: its system
 * with its logo, its size, the addresses it answers at to copy, what devbox and devboxd it runs,
 * how long it has been up and how T3 Code answers. A fact it did not send is left out. Over a
 * report the hub received long ago, it says once how old what the page shows is.
 */
export const Summary = ({ cloudflare, machine, now }: SummaryProps) => {
  const stale = staleNote(machine, now);

  return (
    <Panel icon="summary" title="Summary">
      {stale === null ? null : (
        <p className="text-nav text-soft border-rule-half mb-4 flex items-start gap-2 border-b pb-3 leading-normal">
          <span className="mt-1.5 flex">
            <SeverityMark severity="warning" />
          </span>
          {stale}
        </p>
      )}
      <dl className="side:grid-cols-4 grid grid-cols-2 gap-x-5 gap-y-4">
        {summaryOf(machine, now, cloudflare).map((row) => (
          <Fact key={row.label} {...row} />
        ))}
      </dl>
    </Panel>
  );
};

const CELL =
  "border-rule-half min-w-0 px-4 py-3 even:border-l nth-[n+3]:border-t";

const ReadingCell = ({ label, level, unit, value }: Reading) => (
  <div className={CELL}>
    <dt className="text-muted flex items-center gap-1.5 text-xs">
      {LEVEL_SEVERITY[level] === null ? null : (
        <SeverityMark severity={LEVEL_SEVERITY[level]} />
      )}
      {label}
    </dt>
    <dd
      className={`text-heading mt-1 flex min-w-0 items-baseline gap-1.5 tabular-nums ${level === "high" ? "text-destructive" : ""}`}
    >
      {value}
      {unit === null ? null : (
        <>
          {" "}
          <span className="text-soft text-nav min-w-0 truncate">{unit}</span>
        </>
      )}
      <LevelWord level={level} />
    </dd>
  </div>
);

/**
 * What a machine said in its last reports, which it sends once a minute: CPU and memory as 124 px
 * rings, then its load, network and busiest process in a grid with rules between. A reading it did
 * not send is left out; with none, one line says why.
 */
export const Live = ({ machine }: { machine: Machine }) => {
  const live = liveOf(machine);

  if (live.kind === "note") {
    return (
      <Frame icon="live" title="Live">
        <EmptyCard>{live.note}</EmptyCard>
      </Frame>
    );
  }

  return (
    <Panel
      icon="live"
      meta={machine.state === "offline" ? null : "every minute"}
      title="Live"
    >
      <div className="flex flex-wrap items-center gap-x-6 gap-y-5">
        {live.gauges.length === 0 ? null : (
          <div className="max-side:w-full flex justify-center gap-4">
            {live.gauges.map((gauge) => (
              <RingGauge key={gauge.label} {...gauge} size="large" />
            ))}
          </div>
        )}
        {live.readings.length === 0 ? null : (
          <dl className="-my-1 grid min-w-56 flex-1 grid-cols-2">
            {live.readings.map((reading) => (
              <ReadingCell key={reading.label} {...reading} />
            ))}
          </dl>
        )}
      </div>
    </Panel>
  );
};

const DOT = {
  active: "bg-ink",
  failed: "bg-destructive",
  other: "bg-rule",
} satisfies Record<UnitLevel, string>;

/** The systemd units devbox keeps running on a machine, each with how it stands and its restarts. */
export const Units = ({ machine }: { machine: Machine }) => {
  const services = servicesOf(machine);

  if (services.kind === "note") {
    return (
      <Frame icon="services" title="Units">
        <EmptyCard>{services.note}</EmptyCard>
      </Frame>
    );
  }

  return (
    <Panel
      flush
      icon="services"
      meta={<span className="tabular-nums">{services.rows.length}</span>}
      title="Units"
    >
      <ul className="text-nav divide-rule-half divide-y">
        {services.rows.map(({ level, restarts, state, unit }) => (
          <li className="flex items-center gap-2.5 px-4 py-2.5" key={unit}>
            <span
              aria-hidden="true"
              className={`size-[7px] shrink-0 rounded-full ${DOT[level]}`}
            />
            <span className="min-w-0 font-mono text-[0.8125rem]">
              <Clipped>{unit}</Clipped>
            </span>
            <span
              className={`shrink-0 ${level === "failed" ? "text-destructive" : "text-soft"}`}
            >
              {state}
            </span>
            {restarts === null ? null : (
              <span className="text-soft ml-auto shrink-0 tabular-nums">
                {restarts}
              </span>
            )}
          </li>
        ))}
      </ul>
    </Panel>
  );
};

const DiskBar = ({ detail, meter, mount, path }: StorageDisk) => (
  <li className="min-w-0">
    <Meter
      getValueLabel={() =>
        [meter.value, meter.percent, LEVEL_WORD[meter.level]]
          .filter((part) => part !== null)
          .join(", ")
      }
      value={meter.fill}
    >
      <div className="flex min-w-0 items-baseline gap-2">
        <MeterLabel
          className={`text-ink ${path ? "font-mono text-[0.8125rem]" : "text-nav"}`}
        >
          {mount}
        </MeterLabel>
        {detail === null ? null : (
          <span className="text-muted min-w-0 truncate font-mono text-xs">
            {detail}
          </span>
        )}
      </div>
      <div className="mt-1.5 flex items-baseline gap-3">
        <span className="text-heading min-w-0 truncate tabular-nums">
          {meter.value}
        </span>
        <MeterValue
          className={`text-nav ml-auto tabular-nums ${meter.level === "high" ? "text-destructive" : "text-soft"}`}
        >
          {() => meter.percent}
        </MeterValue>
      </div>
      <MeterTrack className="ticks bg-rule relative mt-2.5 h-5.5 w-full">
        <MeterIndicator className={`absolute inset-y-0 ${FILL[meter.level]}`} />
      </MeterTrack>
    </Meter>
  </li>
);

/**
 * Every disk a machine has, each a segmented bar filled to how much of it is used, with how much
 * of all of them is used in the head, and the swap devboxd read under them. A machine that sent
 * no disk has no Storage.
 */
export const Storage = ({ machine }: { machine: Machine }) => {
  const storage = storageOf(machine);

  if (storage === null) {
    return null;
  }

  const { disks, swap, total, used } = storage;

  return (
    <Panel
      icon="storage"
      meta={
        <>
          <span className="tabular-nums">{used}</span>
          <span
            aria-hidden="true"
            className="text-ink ml-auto flex items-center gap-2 tabular-nums"
          >
            {total.percent}
            <span className="bg-wash block h-1 w-10 overflow-hidden rounded-full">
              <Fill
                className="rounded-full"
                fill={total.fill}
                level={total.level}
              />
            </span>
          </span>
        </>
      }
      title="Storage"
    >
      <ul
        className={`grid gap-x-8 gap-y-5 ${disks.length > 1 ? "side:grid-cols-2" : ""}`}
      >
        {disks.map((disk) => (
          <DiskBar key={disk.mount} {...disk} />
        ))}
      </ul>
      {swap === undefined ? null : (
        <p className="border-rule-half text-nav mt-4 flex items-baseline gap-3 border-t pt-3">
          <span>Swap</span>
          <span className="text-soft ml-auto tabular-nums">
            {swap === null ? "None" : swap.value}
          </span>
          {swap === null ? null : (
            <span className="w-10 text-right tabular-nums">{swap.percent}</span>
          )}
        </p>
      )}
    </Panel>
  );
};
