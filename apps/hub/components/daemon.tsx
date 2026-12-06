"use client";

import {
  Meter,
  MeterIndicator,
  MeterLabel,
  MeterTrack,
  MeterValue,
} from "@ui-sdk/react/meter";

import { PANEL, Panel } from "@/components/frame";
import { SeverityMark } from "@/components/mark";
import { Clipped } from "@/components/popover";
import { LEVEL_SEVERITY } from "@/lib/attention";
import { LEVEL_WORD } from "@/lib/machines";
import type { Level, Machine } from "@/lib/machines";
import { liveOf, servicesOf, storageOf } from "@/lib/summary";
import type { Gauge, Reading, SummaryRow, UnitLevel } from "@/lib/summary";

const LABEL = "text-muted text-[0.8125rem]";

const Note = ({ children }: { children: string }) => (
  <p className="text-nav text-muted px-4 py-6 text-center">{children}</p>
);

const STROKE = {
  high: "stroke-destructive",
  ok: "stroke-soft",
  warning: "stroke-accent",
} satisfies Record<Level, string>;

const FILL = {
  high: "bg-destructive",
  ok: "bg-soft",
  warning: "bg-accent",
} satisfies Record<Level, string>;

const LevelWord = ({ level }: { level: Level }) =>
  LEVEL_WORD[level] === null ? null : (
    <span className="sr-only">{`, ${LEVEL_WORD[level]}`}</span>
  );

/** Every fact a machine's Summary holds, four to a row from the `side` breakpoint and two below it. */
export const Summary = ({ rows }: { rows: readonly SummaryRow[] }) => (
  <Panel title="Summary">
    <dl className="side:grid-cols-4 grid grid-cols-2 gap-x-4 gap-y-3 pb-1">
      {rows.map(({ clip, code, label, note, value }) => {
        const said = (
          <>
            {value}
            {code === null ? null : (
              <>
                {" · "}
                <span className="font-mono text-[0.8125rem]">{code}</span>
              </>
            )}
          </>
        );

        return (
          <div className="min-w-0" key={label}>
            <dt className={LABEL}>{label}</dt>
            <dd className="mt-0.5 tabular-nums">
              {clip ? <Clipped>{said}</Clipped> : said}
              {note === null ? null : (
                <span className="text-soft">{` ${note}`}</span>
              )}
            </dd>
          </div>
        );
      })}
    </dl>
  </Panel>
);

const ARC = "M 20.3 79.7 A 42 42 0 1 1 79.7 79.7";

const RING = "relative grid size-36 shrink-0 place-items-center";

const Arc = ({ className }: { className: string }) => (
  <path
    className={className}
    d={ARC}
    fill="none"
    pathLength={100}
    strokeLinecap="round"
    strokeWidth={7}
  />
);

const Face = ({ label, text }: { label: string; text: string }) => (
  <span className="flex flex-col items-center">
    <span className="text-2xl leading-[1.1] tracking-[-0.02em] tabular-nums">
      {text}
    </span>
    <span className="text-muted text-xs">{label}</span>
  </span>
);

const Ring = ({ label, level, percent, said, text }: Gauge) => {
  if (percent === null) {
    return (
      <div className={RING}>
        <svg
          aria-hidden="true"
          className="absolute inset-0"
          viewBox="0 0 100 100"
        >
          <Arc className="stroke-rule" />
        </svg>
        <Face label={label} text={text} />
      </div>
    );
  }

  return (
    <Meter className={RING} getValueLabel={() => said} value={percent}>
      <svg
        aria-hidden="true"
        className="absolute inset-0"
        viewBox="0 0 100 100"
      >
        <Arc className="stroke-rule" />
        <Arc
          className={`${STROKE[level]} [stroke-dasharray:var(--meter-value)_100%]`}
        />
      </svg>
      <span className="flex flex-col items-center">
        <MeterValue className="text-2xl leading-[1.1] tracking-[-0.02em] tabular-nums">
          {() => text}
        </MeterValue>
        <MeterLabel className="text-muted text-xs">
          {label}
          <LevelWord level={level} />
        </MeterLabel>
      </span>
    </Meter>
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
 * as rings, then network, load and disk as numbers. Nothing in it moves when a reading changes.
 * A ring's arc follows the meter's `--meter-value`: a dash in percent is that many units of the
 * ring's 100 unit box, and the arc's `pathLength` of 100 makes those units its share of the arc.
 */
export const Live = ({ machine }: { machine: Machine }) => {
  const live = liveOf(machine);

  return (
    <Panel
      aside={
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
              <Ring key={gauge.label} {...gauge} />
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
  active: "bg-accent",
  failed: "bg-destructive",
  other: "bg-rule",
} satisfies Record<UnitLevel, string>;

/** The systemd units devbox keeps running on a machine, each with how it stands and its restarts. */
export const Services = ({ machine }: { machine: Machine }) => {
  const services = servicesOf(machine);

  return (
    <Panel
      aside={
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
