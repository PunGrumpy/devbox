"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { KeyboardEvent, ReactNode, Ref, RefObject } from "react";

import { ActionButton, UntrustedNote } from "@/components/actions";
import { Activity } from "@/components/activity";
import { APP_ROW, AppRows } from "@/components/apps";
import { MachineAttention } from "@/components/attention";
import { BoardSection } from "@/components/board";
import { Sparkline, StripChart } from "@/components/chart";
import {
  Badge,
  Dot,
  PANEL,
  Panel,
  PRIMARY,
  StateText,
  Tiles,
} from "@/components/frame";
import type { TileProps } from "@/components/frame";
import { KindIcon } from "@/components/icons";
import {
  Address,
  MachineNotice,
  PublicAt,
  useMachineControls,
} from "@/components/machine-card";
import type { MachineDetailProps } from "@/components/machine-card";
import { RunMark, SeverityMark } from "@/components/mark";
import { PageLink } from "@/components/page-link";
import { ChartNote, LatencyPanel, Uptime } from "@/components/pages";
import { Clipped } from "@/components/popover";
import { RemoveMachine } from "@/components/remove";
import { SetupSection, useApply } from "@/components/setup";
import { UsagePanel } from "@/components/usage";
import { newestRun, whyNoRuns } from "@/lib/activity";
import type { Item } from "@/lib/attention";
import { missingCount } from "@/lib/drift";
import type { latencyBands } from "@/lib/latency";
import {
  latencyTile,
  linkSentence,
  networkOf,
  NO_HISTORY,
  osLabel,
  sampled,
  t3Sentence,
  upFor,
  vitalsMeters,
} from "@/lib/machines";
import type { Machine, Vitals } from "@/lib/machines";
import { networkReadout, vitalReadout } from "@/lib/readout";
import { hrefOf, MACHINE_TABS, router, tabAfter } from "@/lib/route";
import type { MachineTab } from "@/lib/route";
import { applyMark } from "@/lib/setup";
import type { SetupState } from "@/lib/setup";
import { USAGES } from "@/lib/usage";
import type { MachineUsage } from "@/lib/usage";
import { needsUpdate } from "@/lib/version";

const UNKNOWN = "–";

const COMPACT_PX = 48;

const TAB_LABEL = {
  activity: "Activity",
  overview: "Overview",
  setup: "Setup",
} satisfies Record<MachineTab, string>;

const trendOf = ({ buckets, summary }: MachineUsage[keyof MachineUsage]) =>
  summary === null ? undefined : (
    <Sparkline
      level={summary.level}
      values={buckets.map((bucket) => bucket?.average ?? null)}
    />
  );

const vitalTiles = (vitals: Vitals | null, usage: MachineUsage) =>
  USAGES.map(({ key, label }) => {
    const trend = trendOf(usage[key]);
    const meters = vitals === null ? [] : vitalsMeters(vitals);
    const meter = meters.find((each) => each.key === key);

    const network =
      vitals === null || key !== "network" ? null : networkOf(vitals);

    if (meter !== undefined && vitals !== null) {
      const { level, percent, value } = meter;
      const of = value === percent ? undefined : value;

      return {
        label,
        level,
        of,
        trend,
        readout: of === undefined ? vitalReadout(meter, vitals) : undefined,
        value: percent,
      } satisfies TileProps;
    }

    if (network !== null) {
      return {
        label,
        trend,
        readout: networkReadout(network),
        value: network.value,
      } satisfies TileProps;
    }

    return { label, trend, value: UNKNOWN } satisfies TileProps;
  });

type Controls = ReturnType<typeof useMachineControls>;

interface OpenT3Props {
  away?: boolean;
  short?: boolean;
  url: string | null;
}

const OpenT3 = ({ away = false, short = false, url }: OpenT3Props) =>
  url === null ? null : (
    <a
      className={`${PRIMARY} whitespace-nowrap`}
      href={url}
      inert={away}
      rel="noreferrer"
      target="_blank"
    >
      Open
      <span className={short ? "sr-only" : ""}> T3 Code</span>
    </a>
  );

const STATE_PILL =
  "text-soft inline-flex shrink-0 items-center gap-1.75 rounded-full px-2.5 text-[0.8125rem] whitespace-nowrap";

const StateBadge = ({ machine, now }: { machine: Machine; now: number }) => {
  const up = upFor(machine, now);

  return (
    <span className={`${STATE_PILL} bg-wash py-0.5`}>
      <StateText machine={machine} now={now} />
      {up === null ? null : <span className="text-soft">{up}</span>}
    </span>
  );
};

const SqueezedState = ({ machine, now }: { machine: Machine; now: number }) => (
  <span className="flex h-6 min-w-6.75 flex-[1_1_0] flex-wrap content-start overflow-hidden">
    <span className={`${STATE_PILL} bg-wash h-6`}>
      <Dot state={machine.state} />
    </span>
    <span
      className={`${STATE_PILL} bg-surface -ml-6.75 h-6 shadow-[inset_0_0_0_1rem_var(--wash)]`}
    >
      <StateText machine={machine} now={now} />
    </span>
  </span>
);

interface HeaderProps {
  cloudflare: MachineDetailProps["cloudflare"];
  controls: Controls;
  machine: Machine;
  now: number;
  ref: Ref<HTMLElement> | undefined;
  stuck: boolean;
}

const Header = ({
  cloudflare = null,
  controls,
  machine,
  now,
  ref,
  stuck,
}: HeaderProps) => {
  const { action, actions } = controls;
  const url = machine.t3?.url ?? null;

  return (
    <header className="flex flex-col gap-1.5" ref={ref}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h1 className="side:text-2xl min-w-0 text-xl leading-[1.15] tracking-[-0.02em] wrap-anywhere">
          {machine.name}
        </h1>
        <StateBadge machine={machine} now={now} />
        {machine.here ? <Badge>this machine</Badge> : null}
        <div className="side:ml-auto max-side:w-full flex max-w-full flex-wrap items-center gap-2 empty:hidden">
          {actions.map((kind) => (
            <ActionButton
              action={kind}
              key={kind}
              onTrigger={action.handleTrigger}
              state={action.state}
            />
          ))}
          <OpenT3 away={stuck} url={url} />
        </div>
      </div>
      <p className="text-nav text-soft leading-normal">
        <Address machine={machine} />
        <PublicAt cloudflare={cloudflare} machine={machine} />
      </p>
      <MachineNotice
        cloudflare={cloudflare}
        controls={controls}
        name={machine.name}
      />
    </header>
  );
};

const Failed = ({ said }: { said: string }) => (
  <>
    <SeverityMark severity="urgent" />
    <span className="sr-only">{`, ${said}`}</span>
  </>
);

const Going = ({ said }: { said: string }) => (
  <>
    <RunMark status="running" />
    <span className="sr-only">{`, ${said}`}</span>
  </>
);

interface TabMarkProps {
  machine: Machine;
  setup: SetupState;
  tab: MachineTab;
}

const TabMark = ({ machine, setup, tab }: TabMarkProps) => {
  if (tab === "setup") {
    const mark = applyMark(setup);
    const count = missingCount(machine);

    if (mark === "applying") {
      return <Going said="a change is being applied" />;
    }

    return (
      <>
        {mark === "failed" ? <Failed said="the last change failed" /> : null}
        {count === 0 ? null : (
          <>
            <span className="sr-only">, </span>
            <Badge>{`${count} missing`}</Badge>
          </>
        )}
      </>
    );
  }

  const status = tab === "activity" ? newestRun(machine)?.status : undefined;

  if (status === "failed") {
    return <Failed said="the last run failed" />;
  }

  return status === "running" ? <Going said="a run is going" /> : null;
};

const shows = (element: HTMLElement | null) =>
  element !== null && getComputedStyle(element).display !== "none";

const useStuck = () => {
  const head = useRef<HTMLElement>(null);
  const compact = useRef<HTMLDivElement>(null);
  const [stuck, setStuck] = useState(false);

  useEffect(() => {
    const observer = new IntersectionObserver(
      ([entry]) => {
        setStuck(
          entry !== undefined &&
            !entry.isIntersecting &&
            entry.boundingClientRect.top < COMPACT_PX &&
            shows(compact.current)
        );
      },
      { rootMargin: `-${COMPACT_PX}px 0px 0px 0px` }
    );

    if (head.current) {
      observer.observe(head.current);
    }

    return () => {
      observer.disconnect();
    };
  }, []);

  return { compact, head, stuck };
};

const useUnderline = (tab: MachineTab) => {
  const list = useRef<HTMLDivElement>(null);
  const line = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const place = () => {
      const chosen = list.current?.querySelector<HTMLElement>(
        `[data-tab="${tab}"]`
      );

      if (chosen && line.current) {
        line.current.style.scale = `${chosen.offsetWidth} 1`;
        line.current.style.translate = `${chosen.offsetLeft}px`;
      }
    };

    place();
    const observer = new ResizeObserver(place);

    for (const child of list.current?.children ?? []) {
      observer.observe(child);
    }

    const frame = requestAnimationFrame(() => {
      if (line.current) {
        line.current.dataset.moves = "";
      }
    });

    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [tab]);

  return { line, list };
};

const gapUnder = (bar: HTMLElement | null, panel: string) => {
  const below = bar?.getBoundingClientRect().bottom;

  const top = document
    .querySelector(`#${CSS.escape(panel)}`)
    ?.getBoundingClientRect().top;

  return below === undefined || top === undefined ? null : top - below;
};

const useKeepPlace = (panel: string) => {
  const bar = useRef<HTMLDivElement>(null);
  const atRest = useRef<number | null>(null);

  useLayoutEffect(() => {
    const gap = gapUnder(bar.current, panel);

    if (gap !== null && atRest.current !== null && gap < atRest.current) {
      window.scrollBy(0, gap - atRest.current);
    }
  }, [panel]);

  useEffect(() => {
    atRest.current = gapUnder(bar.current, panel);
  }, [panel]);

  return bar;
};

const stuckBottom = (blocks: readonly (HTMLElement | null)[]) => {
  for (const block of blocks) {
    const style = block === null ? null : getComputedStyle(block);

    if (block !== null && style?.position === "sticky") {
      return Number(style.top.replace(/px$/u, "")) + block.offsetHeight;
    }
  }

  return null;
};

const useScrollPadding = (
  top: RefObject<HTMLDivElement | null>,
  bar: RefObject<HTMLDivElement | null>
) => {
  useLayoutEffect(() => {
    const root = document.documentElement;

    const place = () => {
      const bottom = stuckBottom([top.current, bar.current]);

      root.style.scrollPaddingTop = bottom === null ? "" : `${bottom}px`;
    };

    place();
    const observer = new ResizeObserver(place);

    for (const block of [top.current, bar.current]) {
      if (block !== null) {
        observer.observe(block);
      }
    }

    return () => {
      observer.disconnect();
      root.style.scrollPaddingTop = "";
    };
  }, [top, bar]);
};

type Ids = Record<MachineTab, { panel: string; tab: string }>;

const idsOf = (base: string) =>
  ({
    activity: { panel: `${base}-activity-panel`, tab: `${base}-activity` },
    overview: { panel: `${base}-overview-panel`, tab: `${base}-overview` },
    setup: { panel: `${base}-setup-panel`, tab: `${base}-setup` },
  }) satisfies Ids;

interface TabsProps {
  ids: Ids;
  machine: Machine;
  setup: SetupState;
  tab: MachineTab;
}

const Tabs = ({ ids, machine, setup, tab }: TabsProps) => {
  const { line, list } = useUnderline(tab);

  const move = (event: KeyboardEvent<HTMLAnchorElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
      return;
    }

    const next = tabAfter(event.key, tab);

    if (next === null) {
      return;
    }

    event.preventDefault();
    list.current
      ?.querySelector<HTMLAnchorElement>(`[data-tab="${next}"]`)
      ?.focus();
    router.navigate(
      { kind: "machine", name: machine.name, tab: next },
      { replace: true }
    );
  };

  return (
    <div
      aria-label={machine.name}
      className="relative flex [scrollbar-width:none] gap-5 overflow-x-auto"
      ref={list}
      role="tablist"
    >
      {MACHINE_TABS.map((key) => (
        <PageLink
          aria-controls={ids[key].panel}
          aria-selected={key === tab}
          className="text-soft hover:text-ink aria-selected:text-ink inline-flex shrink-0 items-center gap-1.5 rounded-none pt-2 pb-2.5 text-sm whitespace-nowrap transition-[color] duration-(--speed-quick)"
          data-tab={key}
          href={hrefOf({ kind: "machine", name: machine.name, tab: key })}
          id={ids[key].tab}
          key={key}
          onKeyDown={move}
          role="tab"
          tabIndex={key === tab ? 0 : -1}
        >
          {TAB_LABEL[key]}
          <TabMark machine={machine} setup={setup} tab={key} />
        </PageLink>
      ))}
      <span
        aria-hidden="true"
        className="bg-ink pointer-events-none absolute bottom-0 left-0 h-0.5 w-px origin-left scale-x-0 data-moves:duration-(--speed-enter) data-moves:ease-out motion-safe:data-moves:transition-[translate,scale]"
        ref={line}
      />
    </div>
  );
};

interface CompactProps {
  machine: Machine;
  now: number;
  ref: Ref<HTMLDivElement> | undefined;
  stuck: boolean;
}

const Compact = ({ machine, now, ref, stuck }: CompactProps) => (
  <div
    inert={!stuck}
    ref={ref}
    className={`side:hidden bg-surface absolute inset-x-0 bottom-full flex h-12 items-center gap-2.5 pr-14 pl-4 transition-[opacity,visibility] duration-(--speed-quick) ease-out motion-reduce:transition-none ${stuck ? "visible opacity-100" : "invisible opacity-0"}`}
  >
    <span aria-hidden="true" className="flex min-w-0 flex-1 items-center gap-2">
      <Clipped>{machine.name}</Clipped>
      <SqueezedState machine={machine} now={now} />
    </span>
    <OpenT3 short url={machine.t3?.url ?? null} />
  </div>
);

interface PanelProps {
  children: ReactNode;
  ids: Ids[MachineTab];
  shown: boolean;
}

const TabPanel = ({ children, ids, shown }: PanelProps) => (
  <section
    aria-labelledby={ids.tab}
    className="flex flex-col gap-4"
    hidden={!shown}
    id={ids.panel}
    role="tabpanel"
    tabIndex={0}
  >
    {children}
  </section>
);

interface MachineTopProps {
  cloudflare: MachineDetailProps["cloudflare"];
  compactRef?: Ref<HTMLDivElement>;
  headRef?: Ref<HTMLElement>;
  idBase: string;
  latest: string | null;
  machine: Machine;
  now: number;
  setup: SetupState;
  stuck: boolean;
  tab: MachineTab;
}

/**
 * The top of a machine's page: its header and tab list, and on a phone the one-line bar that
 * stands in for the header once it has scrolled away (`stuck`). Only the copy of Open T3 Code
 * a person can see is in the Tab order and the accessibility tree. While it shows, the page keeps
 * a scroll-padding-top as tall as what stays stuck, so focus never lands under it. The Setup tab marks how the
 * last Apply in `setup` goes, so a change that fails while another tab shows is not missed.
 */
export const MachineTop = ({
  cloudflare = null,
  compactRef,
  headRef,
  idBase,
  latest,
  machine,
  now,
  setup,
  stuck,
  tab,
}: MachineTopProps) => {
  const controls = useMachineControls(machine, latest, cloudflare);
  const ids = idsOf(idBase);
  const bar = useKeepPlace(ids[tab].panel);
  const top = useRef<HTMLDivElement>(null);

  useScrollPadding(top, bar);

  return (
    <div
      ref={top}
      className="side:sticky side:top-0 side:z-20 side:-mx-6 side:-mt-3 side:px-6 side:pt-3 side:bg-surface side:border-b side:border-rule-half max-side:contents flex flex-col gap-3"
    >
      <Header
        cloudflare={cloudflare}
        controls={controls}
        machine={machine}
        now={now}
        ref={headRef}
        stuck={stuck}
      />
      <div
        className="max-side:sticky max-side:top-12 max-side:z-20 max-side:-mx-4 max-side:px-4 max-side:bg-surface max-side:border-b max-side:border-rule-half relative"
        ref={bar}
      >
        <Compact machine={machine} now={now} ref={compactRef} stuck={stuck} />
        <Tabs ids={ids} machine={machine} setup={setup} tab={tab} />
      </div>
    </div>
  );
};

interface MachineViewProps extends MachineDetailProps {
  bands: ReturnType<typeof latencyBands>;
  /** Whether this is a hub on Cloudflare, which hands out join tokens and can forget a machine. */
  enroll?: boolean;
  items: readonly Item[];
  /** What the latency chart says when it has no line. */
  latencyNote: string;
  tab: MachineTab;
  uptime: number | null;
  /** The machine's load, CPU, memory, disk and network over the last day. */
  usage: MachineUsage;
}

/**
 * One machine's page: a header that stays at the top with its state, address and actions, and
 * three tabs under it. Every tab stays in the page while another shows, so what was ticked in
 * Setup is still there on the way back.
 */
export const MachineView = ({
  bands,
  barReadouts,
  bars,
  cloudflare = null,
  day,
  enroll = false,
  hubKey = null,
  items,
  latency,
  latencyNote,
  latest = null,
  machine,
  now,
  tab,
  uptime,
  usage,
}: MachineViewProps) => {
  const { compact, head, stuck } = useStuck();
  const idBase = useId();
  const setup = useApply(machine);
  const ids = idsOf(idBase);
  const tile = latencyTile(machine, latency.percentiles?.p50 ?? null);

  return (
    <>
      <MachineTop
        cloudflare={cloudflare}
        compactRef={compact}
        headRef={head}
        idBase={idBase}
        latest={latest}
        machine={machine}
        now={now}
        setup={setup.state}
        stuck={stuck}
        tab={tab}
      />
      <TabPanel ids={ids.overview} shown={tab === "overview"}>
        <MachineAttention items={items} machine={machine} now={now} />
        <p className="text-soft text-nav max-w-(--measure) leading-normal">
          {linkSentence(machine.t3?.link ?? null, now)}
          {day === "" ? null : ` ${day}`}
          <UntrustedNote
            hubKey={hubKey}
            name={machine.name}
            show={needsUpdate(machine, latest) && machine.spoke === "untrusted"}
          />
        </p>
        <Tiles
          tiles={[
            { label: tile.label, value: tile.value ?? UNKNOWN },
            ...vitalTiles(machine.vitals, usage),
          ]}
        />
        <div className="side:grid-cols-2 grid gap-4">
          <Panel aside={<Uptime uptime={uptime} />} title="State">
            {sampled(bars) ? (
              <StripChart
                bars={bars}
                label={`State of ${machine.name} over the last 24 hours`}
                readouts={barReadouts}
              />
            ) : (
              <ChartNote>{NO_HISTORY}</ChartNote>
            )}
          </Panel>
          <LatencyPanel
            bands={bands}
            label={`Latency between ${machine.name} and the hub, p50, p95 and p99, over the last 24 hours`}
            note={latencyNote}
            readouts={latency.readouts}
          />
        </div>
        <UsagePanel
          name={machine.name}
          now={now}
          sampled={sampled(bars)}
          usage={usage}
        />
        <h2 className="text-heading pt-4">Apps</h2>
        <ul className={PANEL}>
          <li className={`${APP_ROW} flex items-center gap-4`}>
            <KindIcon kind={machine.kind} state={machine.state} />
            <div className="min-w-0">
              <Clipped>{t3Sentence(machine, now)}</Clipped>
              <Clipped className="text-nav text-muted mt-0.5">
                {osLabel(machine)} {machine.kind}
              </Clipped>
            </div>
          </li>
          <AppRows machine={machine} />
        </ul>
      </TabPanel>
      <TabPanel ids={ids.setup} shown={tab === "setup"}>
        <SetupSection hubKey={hubKey} machine={machine} setup={setup} />
        <RemoveMachine enroll={enroll} hubKey={hubKey} machine={machine} />
      </TabPanel>
      <TabPanel ids={ids.activity} shown={tab === "activity"}>
        {machine.runs === null ? (
          <section className={`${PANEL} p-4`}>
            <p className="text-nav text-soft max-w-(--measure)">
              {whyNoRuns(machine)}
            </p>
          </section>
        ) : (
          <Activity name={machine.name} now={now} runs={machine.runs} />
        )}
        <BoardSection
          key={machine.name}
          machine={machine}
          now={now}
          shown={tab === "activity"}
        />
      </TabPanel>
    </>
  );
};
