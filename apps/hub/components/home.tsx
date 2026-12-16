import type { ReactNode } from "react";

import {
  ACTION,
  Card,
  CardFoot,
  EmptyCard,
  Frame,
  PLAIN_LINK,
} from "@/components/frame";
import { Logo } from "@/components/logo";
import { AgentMark, SeverityMark } from "@/components/mark";
import { PageLink } from "@/components/page-link";
import { Clipped } from "@/components/popover";
import type { FleetAgent } from "@/lib/agents";
import { countText } from "@/lib/count";
import {
  agentsAtWork,
  PERCENT_AXIS,
  TOP_COUNT,
  topByCpu,
  updatesWaiting,
} from "@/lib/home";
import type { Waiting } from "@/lib/home";
import { countWords } from "@/lib/host";
import type { Level, Machine } from "@/lib/machines";
import { hrefOf } from "@/lib/route";

const BAR = {
  high: "bg-destructive",
  ok: "bg-ink",
  warning: "bg-severity-warning",
} satisfies Record<Level, string>;

const QUIET =
  "text-soft hover:text-ink transition-[color] duration-(--speed-quick) ease-out";

/**
 * ServerOS's Top 5 by CPU, or By CPU when fewer machines report it: the busiest machines as bars on a 0 to 100% axis, each under its
 * figure and over its name, which opens the machine. A bar takes the page's colour for its level.
 * A screen reader hears one list, the names, each with its figure.
 */
export const TopByCpu = ({ machines }: { machines: readonly Machine[] }) => {
  const bars = topByCpu(machines);

  return (
    <Frame
      icon="machines"
      meta="now"
      title={
        bars.length > 0 && bars.length < TOP_COUNT
          ? "By CPU"
          : `Top ${TOP_COUNT} by CPU`
      }
    >
      {bars.length === 0 ? (
        <EmptyCard>No machine that is online reports its CPU.</EmptyCard>
      ) : (
        <Card className="flex-1 justify-end pt-7">
          <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3">
            <ol
              aria-hidden="true"
              className="text-muted -my-[0.6em] flex h-[calc(13rem+1.2em)] flex-col justify-between text-right text-xs tabular-nums"
            >
              {PERCENT_AXIS.map((mark) => (
                <li key={mark}>{mark === 0 ? "0" : `${mark}%`}</li>
              ))}
            </ol>
            <ol
              aria-hidden="true"
              className="border-rule-half grid h-52 auto-cols-fr grid-flow-col border-b"
            >
              {bars.map(({ height, level, name, text }) => (
                <li
                  className="flex h-full min-w-0 items-end justify-center px-1.5"
                  key={name}
                >
                  <span
                    className="relative flex w-full max-w-15 justify-center"
                    style={{ height: `${height}%` }}
                  >
                    <span className="text-soft absolute bottom-full mb-1 text-xs tabular-nums">
                      {text}
                    </span>
                    <span className={`w-full rounded-t-xs ${BAR[level]}`} />
                  </span>
                </li>
              ))}
            </ol>
            <ol className="col-start-2 grid auto-cols-fr grid-flow-col pt-2 text-xs">
              {bars.map(({ name, text }) => (
                <li className="relative min-w-0 px-0.5 text-center" key={name}>
                  <a
                    className={`${QUIET} block`}
                    href={hrefOf({ name, kind: "machine", tab: "overview" })}
                  >
                    <Clipped>{name}</Clipped>
                    <span className="sr-only">{`, ${text} CPU`}</span>
                  </a>
                </li>
              ))}
            </ol>
          </div>
        </Card>
      )}
    </Frame>
  );
};

const ROWS = 3;

const ROW =
  "border-rule-half grid min-h-12 grid-cols-[0.5rem_minmax(0,1fr)] items-center gap-x-3 border-t px-4 py-2 first:border-t-0";

const overviewOf = (name: string) =>
  hrefOf({ name, kind: "machine", tab: "overview" });

interface FootedProps {
  empty: string;
  foot: ReactNode;
  icon: "agents" | "updates";
  meta: ReactNode;
  rows: readonly ReactNode[];
  title: string;
}

const Footed = ({ empty, foot, icon, meta, rows, title }: FootedProps) => (
  <Frame icon={icon} meta={meta} title={title}>
    <Card className="flex-1" flush>
      {rows.length === 0 ? (
        <p className="text-nav text-soft flex-1 px-4 py-3">{empty}</p>
      ) : (
        <ol className="flex-1">{rows.slice(0, ROWS)}</ol>
      )}
      {foot}
    </Card>
  </Frame>
);

const STATUS_WORDS = {
  blocked: "Waiting for you",
  working: "Working",
} as const;

const AgentRow = ({ agent }: { agent: FleetAgent }) => {
  const { app, machine, name, session, status } = agent;

  return (
    <li className={ROW}>
      <span className="flex justify-center">
        <AgentMark status={status} />
      </span>
      <div className="min-w-0">
        <p className="text-nav flex min-w-0 items-center gap-1.5">
          <Logo className="text-soft" id={app ?? ""} name={name} size={14} />
          <span className="truncate">
            {session.label === null ? name : `${name} in ${session.label}`}
          </span>
        </p>
        <p className="text-soft text-xs">
          <a className={QUIET} href={overviewOf(machine)}>
            {machine}
          </a>
          {` · ${status === "blocked" ? STATUS_WORDS.blocked : STATUS_WORDS.working}`}
        </p>
      </div>
    </li>
  );
};

/**
 * The agents at work across the fleet, as a framed panel: those waiting for the person first,
 * then those working, a few of them, with how many of each in the head and View agents in the
 * foot.
 */
export const AgentsPanel = ({ machines }: { machines: readonly Machine[] }) => {
  const { waiting, working } = agentsAtWork(machines);
  const agents = [...waiting, ...working];
  const more = agents.length - ROWS;

  return (
    <Footed
      empty="No agent is waiting for you or working."
      foot={
        <CardFoot note={more > 0 ? `${more} more` : undefined}>
          <PageLink
            className={ACTION}
            href={hrefOf({ kind: "agents", machine: null })}
          >
            View agents
          </PageLink>
        </CardFoot>
      }
      icon="agents"
      meta={
        agents.length === 0 ? undefined : (
          <span className="tabular-nums">{`${waiting.length} waiting, ${working.length} working`}</span>
        )
      }
      rows={agents.map((agent) => (
        <AgentRow agent={agent} key={agent.key} />
      ))}
      title="Agents"
    />
  );
};

const updatesWords = ({ pending, reboot, security }: Waiting) =>
  [
    countWords(pending, "update", "updates"),
    security === 0 ? null : `${countText(security)} for security`,
    reboot ? "needs a restart" : null,
  ]
    .filter((part) => part !== null)
    .join(", ");

const UpdateRow = ({ waiting }: { waiting: Waiting }) => (
  <li className={ROW}>
    <span className="flex justify-center">
      <SeverityMark severity={waiting.security > 0 ? "warning" : "info"} />
    </span>
    <div className="min-w-0">
      <p className="text-nav truncate">
        <a
          className={PLAIN_LINK}
          href={hrefOf({ kind: "machine", name: waiting.name, tab: "updates" })}
        >
          {waiting.name}
        </a>
      </p>
      <p className="text-soft text-xs">{updatesWords(waiting)}</p>
    </div>
  </li>
);

const updatesEmpty = (reporting: number) =>
  reporting === 0
    ? "No machine reports its system updates."
    : "Every machine that reports its updates is up to date.";

/**
 * The machines with system updates waiting, as a framed panel: the most for security first, a few
 * of them, how many updates and how many for security in the head, and the worst machine's
 * Updates tab in the foot. A machine that sends no count of its updates is left out.
 */
export const UpdatesPanel = ({
  machines,
}: {
  machines: readonly Machine[];
}) => {
  const view = updatesWaiting(machines);
  const [worst] = view.machines;
  const more = view.machines.length - ROWS;

  return (
    <Footed
      empty={updatesEmpty(view.reporting)}
      foot={
        worst === undefined ? null : (
          <CardFoot
            note={
              more > 0
                ? countWords(more, "more machine", "more machines")
                : undefined
            }
          >
            <PageLink
              className={`${ACTION} block max-w-full truncate`}
              href={hrefOf({
                kind: "machine",
                name: worst.name,
                tab: "updates",
              })}
            >
              {`Open ${worst.name}'s updates`}
            </PageLink>
          </CardFoot>
        )
      }
      icon="updates"
      meta={
        worst === undefined ? undefined : (
          <span className="tabular-nums">
            {`${countText(view.pending)} waiting`}
            {view.security === 0 ? null : (
              <span className="text-severity-warning">{`, ${countText(view.security)} for security`}</span>
            )}
          </span>
        )
      }
      rows={view.machines.map((waiting) => (
        <UpdateRow key={waiting.name} waiting={waiting} />
      ))}
      title="Updates"
    />
  );
};
