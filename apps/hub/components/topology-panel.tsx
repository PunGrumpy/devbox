import { useId, useState } from "react";
import type { PropsWithChildren, RefObject } from "react";

import { PILL, UNDERLINED_LINK } from "@/components/frame";
import { CloseIcon } from "@/components/icons";
import { TEXT_LINK } from "@/components/list";
import { PageLink } from "@/components/page-link";
import type { OnMap } from "@/components/talk-list";
import { PickedTalks } from "@/components/topology-picked-talks";
import { TroubleMark } from "@/components/topology-site";
import type { SiteTalks } from "@/components/topology-talks";
import { countText } from "@/lib/count";
import { countWords } from "@/lib/host";
import type { DaemonHub } from "@/lib/host";
import { FIREWALL_NOTE } from "@/lib/reach";
import { hrefOf, pickHref } from "@/lib/route";
import type { Route } from "@/lib/route";
import { OWNERS_ONLY } from "@/lib/talk-words";
import { walk } from "@/lib/topology";
import type { Graph, Thing, ThingName } from "@/lib/topology";
import { doorsOf, KIND_LABEL, stopText } from "@/lib/topology-words";

const WHOLE = hrefOf({ kind: "topology" });

interface ThingsProps {
  few: number;
  isPlaced?: boolean;
  things: readonly Thing[];
  title?: string;
}

const Things = ({ few, isPlaced = false, things, title }: ThingsProps) => {
  const [isAll, setIsAll] = useState(false);
  const shown = isAll ? things : things.slice(0, few);

  return things.length === 0 ? null : (
    <div>
      {title === undefined ? null : (
        <h3 className="text-muted mb-1 text-xs">{title}</h3>
      )}
      <ul className="flex flex-col">
        {shown.map((thing) => (
          <li key={thing.id}>
            <PageLink
              className="hover:bg-fg/4 rounded-chip -mx-2 flex min-w-0 flex-wrap items-center gap-x-2 px-2 py-1 pointer-coarse:py-3"
              href={pickHref(thing)}
            >
              <span className="max-w-full wrap-anywhere">
                {thing.name}
                {isPlaced ? (
                  <span className="text-muted text-xs">{` on ${thing.machine}`}</span>
                ) : null}
              </span>
              <span className="text-muted ml-auto flex shrink-0 items-center gap-1 text-xs">
                <TroubleMark trouble={thing.trouble} />
                {thing.trouble === null ? KIND_LABEL[thing.kind] : thing.text}
              </span>
            </PageLink>
          </li>
        ))}
      </ul>
      {things.length > few ? (
        <button
          className={`${TEXT_LINK} mt-1 text-xs`}
          onClick={() => {
            setIsAll(!isAll);
          }}
          type="button"
        >
          {isAll ? `Show ${few}` : `Show all ${countText(things.length)}`}
        </button>
      ) : null}
    </div>
  );
};

const pageOf = (thing: Thing) => {
  const { kind, machine, name } = thing;

  switch (kind) {
    case "machine": {
      return { kind, name, tab: "overview" } satisfies Route;
    }

    case "project": {
      return { kind, machine, name, tab: "overview" } satisfies Route;
    }

    case "database": {
      return { kind, machine, name, tab: "overview" } satisfies Route;
    }

    case "service": {
      return { kind: "machine", name: machine, tab: "network" } satisfies Route;
    }

    case "domain": {
      return null;
    }

    default: {
      return kind satisfies never;
    }
  }
};

const Leave = ({ thing }: { thing: Thing }) => {
  const page = pageOf(thing);

  if (page === null) {
    return thing.kind === "domain" ? (
      <a className={PILL} href={thing.href} rel="noreferrer" target="_blank">
        Visit
      </a>
    ) : null;
  }

  return (
    <PageLink className={PILL} href={hrefOf(page)}>
      {`Open ${thing.kind === "service" ? thing.machine : thing.name}`}
    </PageLink>
  );
};

interface BoxProps extends PropsWithChildren {
  className?: string;
  says?: string;
  spot?: RefObject<HTMLElement | null>;
  title: string;
}

const Box = ({ children, className = "", says, spot, title }: BoxProps) => {
  const id = useId();

  return (
    <section
      aria-describedby={says}
      aria-labelledby={id}
      className={`topology-panel edge rounded-panel flex flex-col gap-4 p-4 text-sm outline-none [--fill:var(--surface)] ${className}`}
      ref={spot}
      tabIndex={-1}
    >
      <div className="flex items-start gap-2">
        <h2 className="font-heading min-w-0 flex-1 wrap-anywhere" id={id}>
          {title}
        </h2>
        {spot === undefined ? null : (
          <PageLink
            aria-label="Show the whole map"
            className="text-muted hover:text-fg relative after:absolute after:-inset-3"
            href={WHOLE}
          >
            <CloseIcon className="size-3.5" />
          </PageLink>
        )}
      </div>
      {children}
    </section>
  );
};

const Reach = ({ graph, thing }: { graph: Graph; thing: Thing }) => {
  const site = graph.sites.find(
    ({ machine }) => machine.name === thing.machine
  );

  const doors = site === undefined ? [] : doorsOf(graph, site, thing);

  return doors.length === 0 ? null : (
    <div>
      <h3 className="text-muted text-xs">Reached from</h3>
      <dl className="mt-1 grid gap-2">
        {doors.map(({ at, from, isTyped }) => (
          <div key={from}>
            <dt>{from}</dt>
            <dd
              className={`text-muted text-xs wrap-anywhere ${isTyped ? "font-mono" : ""}`}
            >
              {at.join(", ")}
            </dd>
          </div>
        ))}
      </dl>
      {doors.some(({ isOpen }) => isOpen) ? (
        <p className="text-muted mt-2 text-xs">{FIREWALL_NOTE}</p>
      ) : null}
    </div>
  );
};

interface PickedProps {
  graph: Graph;
  hub: DaemonHub | null;
  mayAsk: boolean;
  onMap: OnMap;
  pick: ThingName;
  spot: RefObject<HTMLElement | null>;
  talks: SiteTalks;
  thing: Thing | undefined;
}

/** What the map says of the one thing a person picked, in words. */
export const PickedPanel = ({
  graph,
  hub,
  mayAsk,
  onMap,
  pick,
  spot,
  talks,
  thing,
}: PickedProps) => {
  const says = useId();

  if (thing === undefined) {
    const on = pick.kind === "machine" ? "" : ` on ${pick.machine}`;

    return (
      <Box className="topology-picked" spot={spot} title={pick.name}>
        <p>
          {`The map has no ${pick.kind} of this name${on}. `}
          <PageLink className={UNDERLINED_LINK} href={WHOLE}>
            Show the whole map
          </PageLink>
        </p>
      </Box>
    );
  }

  const { id, kind, machine, name, text, trouble } = thing;
  const on = graph.sites.find((site) => site.machine.name === machine)?.machine;

  return (
    <Box className="topology-picked" says={says} spot={spot} title={name}>
      <div id={says}>
        <p className="text-muted flex flex-wrap items-center gap-x-2 text-xs">
          {kind === "machine" ? "Machine" : `${KIND_LABEL[kind]} on ${machine}`}
          <span className="flex items-center gap-1">
            <TroubleMark trouble={trouble} />
            {text}
          </span>
        </p>
        <p className="mt-2 text-pretty wrap-anywhere">
          {stopText(graph, thing)}
        </p>
      </div>
      <Things
        few={6}
        things={walk(graph, id, "neededBy").filter(
          (each) => each.kind !== "service"
        )}
        title="What needs it"
      />
      <Things few={6} things={walk(graph, id, "needs")} title="What it needs" />
      <Reach graph={graph} thing={thing} />
      <div className="flex">
        <Leave thing={thing} />
      </div>
      {kind === "domain" || on === undefined ? null : (
        <PickedTalks
          hub={hub}
          isWhole={kind === "machine"}
          machine={on.of}
          mayAsk={mayAsk}
          name={name}
          onMap={onMap}
          talks={talks}
        />
      )}
    </Box>
  );
};

const TALKS_NOTE = {
  few: "The last line of a machine says whom it talks to. A full dot is open now, an empty one was seen in the last day.",
  many: "The hub asks a machine whom it talks to once you pick it.",
};

const RANK = { failed: 0, look: 1 };

/** What the map says before a person picks anything: what is broken now, and what listens widest. */
export const WholePanel = ({
  graph: { sites },
  isFew,
  mayAsk,
}: {
  graph: Graph;
  isFew: boolean;
  mayAsk: boolean;
}) => {
  const things = sites.flatMap((site) => site.things);

  const broken = things
    .filter(({ trouble }) => trouble !== null)
    .toSorted((a, b) => RANK[a.trouble ?? "look"] - RANK[b.trouble ?? "look"]);

  const open = things.filter(
    (thing) => thing.kind === "service" && thing.of.reach === "every"
  );

  const on = new Set(open.map(({ machine }) => machine)).size;

  return (
    <Box
      title={
        broken.length === 0
          ? "Nothing that reports is broken"
          : "Broken or waiting"
      }
    >
      {broken.length === 0 ? null : <Things few={4} isPlaced things={broken} />}
      {open.length === 0 ? null : (
        <p>
          {`${countWords(open.length, "service")} on ${countWords(on, "machine")} ${open.length === 1 ? "listens" : "listen"} on every address. `}
          <span className="text-muted">{FIREWALL_NOTE}</span>
        </p>
      )}
      <p className="text-muted">
        Pick anything on the map to see what stops with it and how it is
        reached.
      </p>
      <p className="text-muted">
        {mayAsk ? TALKS_NOTE[isFew ? "few" : "many"] : OWNERS_ONLY}
      </p>
    </Box>
  );
};
