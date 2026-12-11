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
import { PANEL, Panel } from "@/components/frame";
import { RingGauge } from "@/components/gauge";
import { CopyIcon } from "@/components/icons";
import { SeverityMark } from "@/components/mark";
import { Clipped } from "@/components/popover";
import { LEVEL_SEVERITY } from "@/lib/attention";
import { staleNote } from "@/lib/host";
import { LEVEL_WORD } from "@/lib/machines";
import type { Cloudflare, Level, Machine } from "@/lib/machines";
import { liveOf, servicesOf, storageOf, summaryOf } from "@/lib/summary";
import type { Reading, SummaryRow, UnitLevel } from "@/lib/summary";

const LABEL = "text-muted text-[0.8125rem]";

const Note = ({ children }: { children: string }) => (
  <p className="text-nav text-muted px-4 py-6 text-center">{children}</p>
);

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
      <Clipped className="font-mono text-[0.8125rem]">{text}</Clipped>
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
  /** The machine's middle latency to the hub over the last day, when the hub has enough samples. */
  p50: number | null;
}

/**
 * What a machine is, four facts to a row from the `side` breakpoint and two below it: its system
 * with its logo, its size, the addresses it answers at to copy, what devbox and devboxd it runs,
 * how long it has been up and how T3 Code answers. A fact it did not send is left out. Over a
 * report the hub received long ago, it says once how old what the page shows is.
 */
export const Summary = ({ cloudflare, machine, now, p50 }: SummaryProps) => {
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
        {summaryOf(machine, now, cloudflare, p50).map((row) => (
          <Fact key={row.label} {...row} />
        ))}
      </dl>
    </Panel>
  );
};

const ReadingCell = ({ label, level, unit, value }: Reading) => (
  <div className="min-w-0">
    <dt className={`${LABEL} flex items-center gap-1.5`}>
      {LEVEL_SEVERITY[level] === null ? null : (
        <SeverityMark severity={LEVEL_SEVERITY[level]} />
      )}
      {label}
    </dt>
    <dd
      className={`mt-0.5 text-2xl leading-[1.15] tracking-[-0.02em] tabular-nums ${level === "high" ? "text-destructive" : ""}`}
    >
      {value}
      {unit === null ? null : (
        <small className="text-soft text-sm tracking-normal">{` ${unit}`}</small>
      )}
      <LevelWord level={level} />
    </dd>
  </div>
);

/**
 * What a machine's daemon said in its last report, which it sends once a minute: CPU and memory
 * as 124 px rings, then network, load and disk as numbers. Nothing in it moves when a reading
 * changes.
 */
export const Live = ({ machine }: { machine: Machine }) => {
  const live = liveOf(machine);

  return (
    <Panel
      meta={
        live.kind === "note" ? null : (
          <span className="text-muted">every minute</span>
        )
      }
      title="Live"
    >
      {live.kind === "note" ? (
        <Note>{live.note}</Note>
      ) : (
        <div className="flex flex-wrap items-center gap-x-8 gap-y-5 py-2">
          <div className="max-side:w-full flex justify-center gap-4">
            {live.gauges.map((gauge) => (
              <RingGauge key={gauge.label} {...gauge} size="large" />
            ))}
          </div>
          <dl className="grid min-w-56 flex-1 grid-cols-2 gap-x-6 gap-y-4">
            {live.readings.map((reading) => (
              <ReadingCell key={reading.label} {...reading} />
            ))}
          </dl>
        </div>
      )}
    </Panel>
  );
};

const DOT = {
  active: "bg-ink",
  failed: "bg-destructive",
  other: "bg-rule",
} satisfies Record<UnitLevel, string>;

/** The systemd units devbox keeps running on a machine, each with how it stands and its restarts. */
export const Services = ({ machine }: { machine: Machine }) => {
  const services = servicesOf(machine);

  return (
    <Panel
      meta={
        services.kind === "rows" ? (
          <span className="text-muted tabular-nums">
            {services.rows.length}
          </span>
        ) : null
      }
      title="Services"
    >
      {services.kind === "note" ? (
        <Note>{services.note}</Note>
      ) : (
        <ul className="text-nav -mb-1">
          {services.rows.map(({ level, restarts, state, unit }) => (
            <li
              className="border-rule-half flex items-center gap-2.5 border-t py-2.5 first:border-t-0"
              key={unit}
            >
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
      )}
    </Panel>
  );
};

/**
 * The disk that holds the home directory, as one bar of thin ticks filled to how much of it is
 * used. A machine with no report has no Storage.
 */
export const Storage = ({ machine }: { machine: Machine }) => {
  const storage = storageOf(machine.vitals);

  if (storage === null) {
    return null;
  }

  const { fill, level, percent, size } = storage;

  return (
    <section className={`${PANEL} px-4 pt-3.5 pb-3.5`}>
      <Meter getValueLabel={() => `${size}, ${percent}`} value={fill}>
        <header className="text-label flex items-baseline gap-3 text-[0.8125rem]">
          <h2>
            <MeterLabel>Storage</MeterLabel>
          </h2>
          <span className="text-soft tabular-nums">{size}</span>
          <MeterValue
            className={`ml-auto tabular-nums ${level === "high" ? "text-destructive" : "text-ink"}`}
          >
            {() => percent}
          </MeterValue>
        </header>
        <MeterTrack className="ticks bg-rule relative mt-3 h-6">
          <MeterIndicator className={`absolute inset-y-0 ${FILL[level]}`} />
        </MeterTrack>
      </Meter>
      <p className="text-muted mt-2 text-xs">
        The disk that holds the home directory.
      </p>
    </section>
  );
};
