"use client";

import { RunState } from "@/components/activity";
import { AgentPlace } from "@/components/agent-place";
import { AppLines } from "@/components/apps";
import { MachineAttention } from "@/components/attention";
import { useCopied } from "@/components/copy";
import { QUIET_LINK, Section } from "@/components/frame";
import { CopyIcon } from "@/components/icons";
import { Logo } from "@/components/logo";
import { MachineStorage } from "@/components/machine-storage";
import { PageLink } from "@/components/page-link";
import { ChartPeek, Clipped } from "@/components/popover";
import { DayStrip } from "@/components/strip";
import { T3osSection } from "@/components/t3os";
import { Usage } from "@/components/usage";
import { WithoutRoot } from "@/components/without-root";
import { runTitle } from "@/lib/activity";
import { appsWithT3Of } from "@/lib/apps";
import { saidOf } from "@/lib/attention";
import type { Item } from "@/lib/attention";
import { latelyOf } from "@/lib/home";
import { lacksRoot, staleNote } from "@/lib/host";
import { ago, isTailscaleOnly } from "@/lib/machines";
import type { Cloudflare, Machine, Outage } from "@/lib/machines";
import { outagePanel } from "@/lib/outages";
import type { LatencyDay } from "@/lib/readings";
import { hrefOf } from "@/lib/route";
import { summaryOf, troubledUnits } from "@/lib/summary";
import type { SummaryRow } from "@/lib/summary";
import { dayReadouts, percentText } from "@/lib/uptime";
import type { Uptime } from "@/lib/uptime";
import type { MachineUsage } from "@/lib/usage";
import { titleOf, whereHere } from "@/lib/work";

const CopyValue = ({ text }: { text: string }) => {
  const { copied, copy } = useCopied(text);

  return (
    <button
      aria-label={copied ? "Copied" : `Copy ${text}`}
      className="group relative flex max-w-full min-w-0 cursor-copy items-center gap-2 text-left after:absolute after:-inset-x-1 after:-inset-y-2"
      onClick={() => {
        void copy();
      }}
      type="button"
    >
      <Clipped>{text}</Clipped>
      <CopyIcon
        className={`text-muted size-3.5 shrink-0 transition-opacity duration-(--speed-quick) group-hover:opacity-100 group-focus-visible:opacity-100 pointer-coarse:opacity-100 ${copied ? "" : "opacity-0"}`}
        copied={copied}
      />
    </button>
  );
};

const Fact = ({ code, copy, label, note, value }: SummaryRow) => (
  <div className="flex min-w-0 items-baseline gap-4 @md:block">
    <dt className="text-muted w-24 shrink-0 @md:mb-1 @md:w-auto">{label}</dt>
    <dd className="min-w-0 leading-normal">
      {copy ? (
        <CopyValue text={value} />
      ) : (
        <span className="wrap-break-word tabular-nums">
          {value}
          {[code, note].map((part) =>
            part === null ? null : (
              <span className="text-muted" key={part}>{` ${part}`}</span>
            )
          )}
        </span>
      )}
    </dd>
  </div>
);

const monthSaid = ({ outages, percent }: Uptime) =>
  [
    ...(percent === null ? [] : [percentText(percent)]),
    outages === 0
      ? "no outages"
      : `${outages} ${outages === 1 ? "outage" : "outages"}`,
  ].join(", ");

interface UptimeSectionProps {
  month: Uptime | null;
  name: string;
  now: number;
  outages: readonly Outage[] | undefined;
}

const UptimeSection = ({ month, name, now, outages }: UptimeSectionProps) => {
  const { lines, more } = outagePanel(outages ?? [], now, name);

  return month === null && lines.length === 0 ? null : (
    <Section
      action={
        month === null ? undefined : (
          <span className="text-muted text-sm tabular-nums">
            {monthSaid(month)}
          </span>
        )
      }
      title="Uptime"
    >
      {month === null ? null : (
        <ChartPeek
          className="rounded-chip mb-3"
          label={`State of ${name} over the last 30 days`}
          readouts={dayReadouts(month)}
        >
          {(shown) => (
            <DayStrip className="h-6" days={month.days} shown={shown} />
          )}
        </ChartPeek>
      )}
      {lines.length === 0 ? null : (
        <ol>
          {lines.map(({ key, lasted, sentence }) => (
            <li
              className="flex min-h-8 items-center justify-between gap-4 text-sm"
              key={key}
            >
              <span className="min-w-0 leading-normal">{sentence}</span>
              <span className="text-muted shrink-0 tabular-nums">{lasted}</span>
            </li>
          ))}
        </ol>
      )}
      {more === null ? null : <p className="text-muted text-sm">{more}</p>}
    </Section>
  );
};

interface UnitsProps {
  items: readonly Item[];
  machine: Machine;
}

const Units = ({ items, machine }: UnitsProps) => {
  const units = troubledUnits(machine, items);

  return units.length === 0 ? null : (
    <Section title="Units not running">
      <ul>
        {units.map(({ state, unit }) => (
          <li
            className="flex min-h-8 items-center justify-between gap-4 text-sm"
            key={unit}
          >
            <Clipped>{unit}</Clipped>
            <span className="text-muted shrink-0 tabular-nums">{state}</span>
          </li>
        ))}
      </ul>
    </Section>
  );
};

const LINE = "flex min-h-8 items-center justify-between gap-4 text-sm";

const atOf = (status: string) => (status === "blocked" ? "Waiting" : "Working");

const Lately = ({ machine, now }: { machine: Machine; now: number }) => {
  const { agents, runs } = latelyOf(machine);

  return (
    <>
      {agents.length === 0 ? null : (
        <Section
          action={
            <PageLink
              className={QUIET_LINK}
              href={hrefOf({ kind: "agents", machine: machine.name })}
            >
              Factory
            </PageLink>
          }
          title="Now"
        >
          <ul>
            {agents.map((agent) => (
              <li className={LINE} key={agent.key}>
                <span className="flex min-w-0 items-center gap-3 py-1">
                  <Logo fit id={agent.app ?? ""} name={agent.name} size={16} />
                  <span className="min-w-0">
                    <Clipped>{titleOf(agent)}</Clipped>
                    <span className="text-muted block text-xs wrap-anywhere">
                      <AgentPlace agent={agent} where={whereHere(agent)} />
                    </span>
                  </span>
                </span>
                <span
                  className={`shrink-0 ${agent.status === "blocked" ? "text-fg" : "text-muted"}`}
                >
                  {atOf(agent.status)}
                </span>
              </li>
            ))}
          </ul>
        </Section>
      )}
      {runs.length === 0 ? null : (
        <Section
          action={
            <PageLink
              className={QUIET_LINK}
              href={hrefOf({
                kind: "machine",
                name: machine.name,
                tab: "activity",
              })}
            >
              Activity
            </PageLink>
          }
          title="Last runs"
        >
          <ol>
            {runs.map((run) => (
              <li className={LINE} key={run.id}>
                <Clipped>{runTitle(run)}</Clipped>
                {run.status === "ok" ? null : <RunState run={run} />}
                <time
                  className="text-muted shrink-0 tabular-nums"
                  dateTime={run.startedAt}
                >
                  {ago(run.startedAt, now)}
                </time>
              </li>
            ))}
          </ol>
        </Section>
      )}
    </>
  );
};

interface MachineOverviewProps {
  cloudflare: Cloudflare | null;
  /** Whether this is a hub on Cloudflare, the one devboxd reports to. */
  enroll: boolean;
  items: readonly Item[];
  latency: LatencyDay;
  /** The newest t3os, or null while the hub does not know it. */
  latestT3os: string | null;
  machine: Machine;
  /** Its last 30 days, or null from a hub too old to say since when it watched the machine. */
  month: Uptime | null;
  now: number;
  /** The outages the hub keeps, or undefined from a hub too old to keep any. */
  outages: readonly Outage[] | undefined;
  /** Whether the hub has samples of the machine at all. */
  sampled: boolean;
  usage: MachineUsage;
}

/**
 * A machine's Overview, which says each thing once: what needs the person, what the machine uses,
 * how it has stayed up, its apps, and its t3os, where it answers and what it runs, which a wide page
 * sets in a column of its own at the right. Only Usage has a border, since its tabs and chart are one
 * control. What another place lists, and what the bar over it already says, such as what the machine
 * is and how big, is left to them.
 */
export const MachineOverview = ({
  cloudflare,
  enroll,
  items,
  latency,
  latestT3os,
  machine,
  month,
  now,
  outages,
  sampled,
  usage,
}: MachineOverviewProps) => {
  const isToldBelow = items.some(({ kind }) => kind === "too-long");
  const stale = isToldBelow ? null : staleNote(machine, now);

  return (
    <div className="@container">
      <div className="grid gap-12 @5xl:grid-cols-[minmax(0,1fr)_21rem]">
        <div className="flex min-w-0 flex-col gap-12 empty:hidden">
          {stale === null ? null : (
            <p className="text-muted text-sm leading-normal">{stale}</p>
          )}
          {enroll && lacksRoot(machine) ? (
            <WithoutRoot key={machine.name} machine={machine} />
          ) : null}
          <MachineAttention items={items} machine={machine} now={now} />
          {isTailscaleOnly(machine) ? (
            <p className="text-muted text-sm leading-normal">
              Tailscale only. The hub can see this device on the network but has
              no CPU, memory or service reports.
            </p>
          ) : (
            <Usage
              latency={latency}
              machine={machine}
              now={now}
              sampled={sampled}
              usage={usage}
            />
          )}
          <MachineStorage
            isOffered={items.some(
              (item) => saidOf(item).action.kind === "clear"
            )}
            machine={machine}
            now={now}
          />
          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,24rem),1fr))] gap-x-16 gap-y-12 empty:hidden">
            <UptimeSection
              month={month}
              name={machine.name}
              now={now}
              outages={outages}
            />
            {appsWithT3Of(machine).length === 0 ? null : (
              <Section title="Apps">
                <AppLines machine={machine} />
              </Section>
            )}
            <Units items={items} machine={machine} />
          </div>
        </div>
        <div className="beside flex min-w-0 flex-col gap-8 self-start @5xl:sticky">
          <Lately machine={machine} now={now} />
          <T3osSection latest={latestT3os} machine={machine} now={now} />
          <Section title="Machine">
            <dl className="grid gap-x-8 gap-y-3 text-sm @md:grid-cols-2 @md:gap-y-4 @3xl:grid-cols-4">
              {summaryOf(machine, now, cloudflare, items).map((row) => (
                <Fact key={row.label} {...row} />
              ))}
            </dl>
          </Section>
        </div>
      </div>
    </div>
  );
};
