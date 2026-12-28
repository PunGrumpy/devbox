import { memo } from "react";
import type { CSSProperties, PropsWithChildren } from "react";

import { SystemMark } from "@/components/brand";
import { DocsLink } from "@/components/docs-link";
import { Badge } from "@/components/frame";
import { RunMark, SeverityMark, StateMark } from "@/components/mark";
import { PageLink } from "@/components/page-link";
import { Clipped } from "@/components/popover";
import { SubjectMark } from "@/components/subject-mark";
import type { OnMap } from "@/components/talk-list";
import { Talks } from "@/components/topology-talks";
import type { SiteTalks } from "@/components/topology-talks";
import { systemBrand } from "@/lib/brands";
import { countText, listed, msText } from "@/lib/count";
import { countWords } from "@/lib/host";
import { latencyOf } from "@/lib/machines";
import { REACHES, REACH_LABEL } from "@/lib/reach";
import type { Reach } from "@/lib/reach";
import { hrefOf, pickHref } from "@/lib/route";
import type { MachineThing, ServiceThing, Site, Thing } from "@/lib/topology";
import { flowOf, heightOf } from "@/lib/topology-flow";
import type { Drawn, LineLook, Placed } from "@/lib/topology-flow";
import {
  answerOf,
  portText,
  REACH_WORDS,
  silenceOn,
  unknownOn,
} from "@/lib/topology-words";

type Vars = CSSProperties & Record<`--${string}`, number>;

/** How a thing stands, by its mark, where it wants the person. */
export const TroubleMark = ({ trouble }: Pick<Thing, "trouble">) => {
  if (trouble === null) {
    return null;
  }

  return trouble === "failed" ? (
    <RunMark status="failed" />
  ) : (
    <SeverityMark severity="warning" />
  );
};

/** What the map shows of a search and of the thing picked, on one machine. */
export interface View {
  readonly found: ReadonlySet<string> | null;
  readonly lit: ReadonlySet<string> | null;
  /** What the thing picked talked to, which says nothing of what stops with it. */
  readonly near: ReadonlySet<string> | null;
  readonly picked: string | null;
}

interface PickProps extends PropsWithChildren {
  className?: string;
  thing: Thing;
  view: View;
}

/** Marks the name of a machine that has no border to mark, once what is picked talked to it. */
export const NEAR_NAME =
  "not-data-lit:data-near:underline decoration-dashed underline-offset-4";

/** A thing on the map, which a press picks. */
export const Pick = ({
  children,
  className = "",
  thing,
  view: { found, lit, near, picked },
}: PickProps) => (
  <PageLink
    aria-current={picked === thing.id ? "true" : undefined}
    className={`topology-thing not-data-lit:data-near:border-fg not-data-lit:data-near:border-dashed ${className}`}
    data-found={found?.has(thing.id) === true ? "" : undefined}
    data-lit={lit?.has(thing.id) === true ? "" : undefined}
    data-near={near?.has(thing.id) === true ? "" : undefined}
    data-thing={thing.id}
    href={pickHref(thing)}
  >
    {children}
  </PageLink>
);

const CHIP =
  "border-line rounded-chip inline-flex min-h-7 max-w-full min-w-0 items-center gap-2 border px-2 text-sm";

const DASHED = {
  failed: "text-destructive",
  idle: "text-muted",
  look: "text-severity-warning",
  whole: "text-muted",
} satisfies Record<LineLook, string>;

const curve = (x1: number, y1: number, x2: number, y2: number) => {
  const middle = (x1 + x2) / 2;

  return `M${x1} ${y1}C${middle} ${y1} ${middle} ${y2} ${x2} ${y2}`;
};

const wideOf = ({ from, line, to }: Drawn) => {
  const [y1, y2] = [from.y + 0.5, to.y + 0.5];

  return line.kind === "serves" ? curve(27, y1, 31, y2) : curve(65, y1, 69, y2);
};

const narrowOf = ({ from, line, to }: Drawn) => {
  const [y1, y2] = [from.yNarrow + 0.5, to.yNarrow + 0.5];

  return line.kind === "serves"
    ? `M2 ${y2 + 0.4}V${y1}H6`
    : curve(54, y1, 62, y2);
};

const VIEWS = [
  { className: "topology-wide", pathOf: wideOf },
  { className: "topology-narrow", pathOf: narrowOf },
] as const;

const lookedAlike = (lines: readonly Drawn[], lit: View["lit"]) =>
  Map.groupBy(lines, ({ line: { from, to }, look }) =>
    lit?.has(from) === true && lit.has(to) ? `${look} lit` : look
  );

const Lines = ({
  lines,
  lit,
  rows,
  rowsNarrow,
}: {
  lines: readonly Drawn[];
  lit: View["lit"];
  rows: number;
  rowsNarrow: number;
}) =>
  VIEWS.map(({ className, pathOf }) => (
    <svg
      aria-hidden="true"
      className={`topology-lines ${className}`}
      fill="none"
      key={className}
      preserveAspectRatio="none"
      stroke="currentColor"
      viewBox={`0 0 100 ${className === "topology-wide" ? rows : rowsNarrow}`}
    >
      {[...lookedAlike(lines, lit)].map(([key, alike]) => {
        const look = alike[0]?.look ?? "whole";

        return (
          <path
            className={DASHED[look]}
            d={alike.map(pathOf).join("")}
            data-lit={key === look ? undefined : ""}
            key={key}
            strokeDasharray={look === "whole" ? undefined : "4 3"}
            vectorEffect="non-scaling-stroke"
          />
        );
      })}
    </svg>
  ));

const Mark = ({ thing }: { thing: Thing }) => {
  if (thing.kind === "project") {
    return <SubjectMark subject={{ kind: "project", project: thing.of }} />;
  }

  return thing.kind === "database" ? (
    <SubjectMark subject={{ database: thing.of, kind: "database" }} />
  ) : null;
};

const SAYS = { serves: "Leads to", uses: "Uses" } as const;

const leadsText = (lines: readonly Drawn[], id: string) =>
  lines
    .flatMap(({ line, to }) =>
      line.from === id && line.kind !== "runs on"
        ? [
            `. ${SAYS[line.kind]} ${to.thing.name}${line.holds ? "" : ", not connected"}`,
          ]
        : []
    )
    .join("");

const isSaid = ({ isUp, kind, text, trouble }: Thing) =>
  kind !== "domain" && text !== "Offline" && (trouble !== null || !isUp);

const State = ({ leads = "", thing }: { leads?: string; thing: Thing }) =>
  thing.trouble === null && !isSaid(thing) ? (
    <span className="sr-only">{`, ${thing.text}${leads}`}</span>
  ) : (
    <>
      <span className="topology-state flex shrink-0 items-center gap-1 text-xs">
        <TroubleMark trouble={thing.trouble} />
        <span className={isSaid(thing) ? "" : "sr-only"}>{thing.text}</span>
      </span>
      {leads === "" ? null : <span className="sr-only">{leads}</span>}
    </>
  );

const Node = ({
  lines,
  place: { thing, y, yNarrow },
  view,
}: {
  lines: readonly Drawn[];
  place: Placed;
  view: View;
}) => {
  const at: Vars = { "--y": y, "--y-narrow": yNarrow };

  return (
    <li className="topology-node" data-kind={thing.kind} style={at}>
      <Pick className={`${CHIP} w-full`} thing={thing} view={view}>
        <Mark thing={thing} />
        <Clipped className="min-w-0 flex-1">{thing.name}</Clipped>
        <State leads={leadsText(lines, thing.id)} thing={thing} />
      </Pick>
    </li>
  );
};

const Row = ({ children, label }: PropsWithChildren<{ label: string }>) => (
  <div className="grid gap-x-4 gap-y-1 @lg:grid-cols-[8rem_minmax(0,1fr)]">
    <h3 className="text-muted flex items-center self-start text-xs @lg:min-h-7">
      {label}
    </h3>
    {children}
  </div>
);

const Chips = ({ things, view }: { things: readonly Thing[]; view: View }) => (
  <ul className="flex min-w-0 flex-wrap gap-2">
    {things.map((thing) => (
      <li className="min-w-0" key={thing.id}>
        <Pick className={CHIP} thing={thing} view={view}>
          <Mark thing={thing} />
          {thing.kind === "service" ? (
            <ServiceWords service={thing} />
          ) : (
            <>
              <Clipped>{thing.name}</Clipped>
              <State thing={thing} />
            </>
          )}
        </Pick>
      </li>
    ))}
  </ul>
);

const PORTS_SHOWN = 3;

const ServiceWords = ({ service }: { service: ServiceThing }) => {
  const { reach, sockets } = service.of;

  const shown = sockets
    .filter((socket) => socket.reach === reach)
    .slice(0, PORTS_SHOWN);

  const more = sockets.length - shown.length;

  return (
    <>
      {service.name.startsWith(":") ? null : <Clipped>{service.name}</Clipped>}
      <span className="text-muted shrink-0 font-mono text-xs">
        {shown.map(portText).join(" ")}
        {more === 0 ? null : (
          <>
            <span aria-hidden="true">{` +${more}`}</span>
            <span className="sr-only">{` and ${countWords(more, "more port")}`}</span>
          </>
        )}
      </span>
    </>
  );
};

const isService = (thing: Thing) => thing.kind === "service";

const reachText = (services: readonly ServiceThing[]) =>
  listed(
    REACHES.flatMap((reach) => {
      const count = services.filter(({ of }) => of.reach === reach).length;

      return count === 0 ? [] : [`${countText(count)} ${REACH_WORDS[reach]}`];
    })
  );

interface HeldProps extends Pick<Site, "lines" | "things">, View {
  isFull: boolean;
  machine: string;
}

const Reached = ({
  isFull,
  machine,
  things,
  view,
}: Omit<HeldProps, "lines" | keyof View> & { view: View }) => {
  const services = things.filter(isService);

  if (services.length === 0) {
    return null;
  }

  if (!isFull) {
    return (
      <Row label="Listening">
        <p className="flex min-h-7 items-center text-sm">
          <PageLink
            className="hover:text-fg text-muted relative pointer-coarse:after:absolute pointer-coarse:after:inset-x-0 pointer-coarse:after:-inset-y-3"
            href={hrefOf({
              kind: "topology",
              pick: { machine, kind: "machine", name: machine },
            })}
          >
            {`${countWords(services.length, "service")}: ${reachText(services)}`}
          </PageLink>
        </p>
      </Row>
    );
  }

  const byReach = (reach: Reach) =>
    services.filter(({ of }) => of.reach === reach);

  return REACHES.map((reach) => {
    const reached = byReach(reach);

    return reached.length === 0 ? null : (
      <Row key={reach} label={REACH_LABEL[reach]}>
        <Chips things={reached} view={view} />
      </Row>
    );
  });
};

/** Where a person reads how a machine comes to tell what runs on it. `on` names it for a screen reader. */
export const InstallLink = ({ on }: { on?: string }) => (
  <DocsLink to="daemon.md#install-the-daemon-as-root">
    Install devboxd as root
    {on === undefined ? null : <span className="sr-only">{` on ${on}`}</span>}
  </DocsLink>
);

const Nothing = ({ site }: { site: Site }) => {
  const unknown = unknownOn(site.machine.of);
  const silence = silenceOn(site);

  if (unknown === null) {
    return silence === null ? null : (
      <p className="text-muted text-sm">{silence}</p>
    );
  }

  return (
    <p className="text-muted text-sm">
      {`${unknown.why} `}
      {unknown.canInstall ? (
        <>
          <InstallLink />
          {" on Linux with systemd to see it here."}
        </>
      ) : (
        "devboxd, which tells it, runs only on Linux with systemd."
      )}
    </p>
  );
};

interface NamedProps extends View {
  machine: MachineThing;
}

const markText = ({ of }: MachineThing) =>
  `${of.kind} ${systemBrand(of)?.name ?? ""}`;

const isSameView = (had: View, next: View) =>
  had.found === next.found &&
  had.lit === next.lit &&
  had.near === next.near &&
  had.picked === next.picked;

const readsTheSame = (had: NamedProps, next: NamedProps) =>
  isSameView(had, next) &&
  had.machine.id === next.machine.id &&
  markText(had.machine) === markText(next.machine);

const Named = memo(
  ({ found, lit, machine, near, picked }: NamedProps) => (
    <h2 className="font-heading -mx-2 min-w-0 text-sm">
      <Pick
        className={`rounded-chip hover:bg-fg/4 inline-flex min-h-7 max-w-full min-w-0 items-center gap-2 px-2 ${NEAR_NAME}`}
        thing={machine}
        view={{ found, lit, near, picked }}
      >
        <SystemMark machine={machine.of} />
        <Clipped>{machine.name}</Clipped>
      </Pick>
    </h2>
  ),
  readsTheSame
);

Named.displayName = "Named";

const Head = ({ machine, view }: { machine: MachineThing; view: View }) => {
  const { of } = machine;
  const latency = latencyOf(of);

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
      <Named {...view} machine={machine} />
      {of.here ? <Badge>Hub</Badge> : null}
      <span className="text-muted flex flex-wrap items-center gap-x-3 text-xs tabular-nums">
        <span className="flex items-center gap-1">
          <StateMark state={of.state} />
          {machine.text}
        </span>
        <span>{answerOf(of).by}</span>
        {latency === null ? null : <span>{msText(latency)}</span>}
      </span>
    </div>
  );
};

const Held = memo(
  ({ found, isFull, lines, lit, machine, near, picked, things }: HeldProps) => {
    const flow = flowOf(things, lines);
    const { apart, placed, rows, rowsNarrow } = flow;
    const view = { found, lit, near, picked } satisfies View;
    const room: Vars = { "--rows": rows, "--rows-narrow": rowsNarrow };

    const tunnels = things.filter(
      ({ id, kind }) =>
        kind === "domain" && !placed.some(({ thing }) => thing.id === id)
    );

    return (
      <>
        {placed.length === 0 ? null : (
          <div className="topology-flow" style={room}>
            <Lines
              lines={flow.lines}
              lit={lit}
              rows={rows}
              rowsNarrow={rowsNarrow}
            />
            <ul>
              {placed.map((place) => (
                <Node
                  key={place.thing.id}
                  lines={flow.lines}
                  place={place}
                  view={view}
                />
              ))}
            </ul>
          </div>
        )}
        {apart.length === 0 ? null : (
          <Row label="No project">
            <Chips things={apart} view={view} />
          </Row>
        )}
        {tunnels.length === 0 ? null : (
          <Row label="Through Cloudflare">
            <Chips things={tunnels} view={view} />
          </Row>
        )}
        <Reached
          isFull={isFull}
          machine={machine}
          things={things}
          view={view}
        />
      </>
    );
  }
);

Held.displayName = "Held";

interface SiteProps extends View {
  isFull: boolean;
  onMap: OnMap;
  site: Site;
  talks: SiteTalks | null;
}

const Shown = ({
  found,
  isFull,
  lit,
  near,
  onMap,
  picked,
  site,
  talks,
}: SiteProps) => (
  <li
    className="topology-site border-line flex flex-col gap-3 border-t py-4"
    style={{
      containIntrinsicBlockSize: `auto ${heightOf(site, talks !== null)}px`,
    }}
  >
    <Head machine={site.machine} view={{ found, lit, near, picked }} />
    <Held
      found={found}
      isFull={isFull}
      lines={site.lines}
      lit={lit}
      machine={site.machine.name}
      near={near}
      picked={picked}
      things={site.things}
    />
    {talks === null ? null : (
      <Row label="Talks with">
        <Talks machine={site.machine.of} onMap={onMap} talks={talks} />
      </Row>
    )}
    <Nothing site={site} />
  </li>
);

/**
 * One machine of the map: how the hub hears from it, what its projects lead to and need, and from
 * where what listens on it can be reached.
 */
export const TopologySite = memo(Shown);
