import { useId, useState } from "react";
import type { PropsWithChildren, ReactNode, RefObject } from "react";

import { DocsLink } from "@/components/docs-link";
import { SMALL_ACTION_LINK, UNDERLINED_LINK } from "@/components/frame";
import { CloseIcon } from "@/components/icons";
import { TEXT_LINK } from "@/components/list";
import { PageLink } from "@/components/page-link";
import type { OnMap } from "@/components/talk-list";
import { Acts } from "@/components/topology-acts";
import { ThingMark, TroubleMark, WayMark } from "@/components/topology-mark";
import { PickedTalks } from "@/components/topology-picked-talks";
import type { SiteTalks } from "@/components/use-talks";
import type { DaemonHub } from "@/lib/commands";
import { countText } from "@/lib/count";
import { countWords } from "@/lib/host";
import { LEVEL_WORD } from "@/lib/machines";
import type { Cloudflare, Machine } from "@/lib/machines";
import { FIREWALL_NOTE } from "@/lib/reach-words";
import { hrefOf } from "@/lib/route";
import { APART } from "@/lib/stage";
import { getNow } from "@/lib/store";
import { walk } from "@/lib/topology";
import type {
  Graph,
  Outside,
  PickName,
  Site,
  Thing,
  ThingName,
} from "@/lib/topology";
import { pickHref } from "@/lib/topology-href";
import { isOnTailnet, partsOf } from "@/lib/topology-links";
import type { Link } from "@/lib/topology-links";
import {
  atText,
  factOn,
  metersOf,
  nowText,
  TROUBLE_TONE,
} from "@/lib/topology-rows";
import { isFromGithub, outsideLabel } from "@/lib/topology-scene";
import { wayTitle } from "@/lib/topology-way";
import type { Step } from "@/lib/topology-way";
import {
  doorsOf,
  KIND_LABEL,
  peersText,
  silenceOn,
  stopText,
  unknownOn,
  WAY_LABEL,
} from "@/lib/topology-words";

const WHOLE = hrefOf({ kind: "topology" });

const FEW = 6;

const Part = ({ children, title }: PropsWithChildren<{ title?: string }>) => (
  <div className="topology-part border-line flex flex-col gap-2 border-t px-4 py-3">
    {title === undefined ? null : (
      <h3 className="text-muted text-xs">{title}</h3>
    )}
    {children}
  </div>
);

const Fact = ({ end, thing }: { end: string; thing: Thing }) => (
  <PageLink
    className="hover:bg-fg/4 rounded-chip -mx-2 flex min-w-0 items-start gap-2 px-2 py-1 pointer-coarse:py-3"
    href={pickHref(thing)}
  >
    <span className="flex h-5 items-center">
      <ThingMark thing={thing} />
    </span>
    <span className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-3">
      <span className="min-w-0 wrap-anywhere">{thing.name}</span>
      <span
        className={`min-w-0 text-xs wrap-anywhere ${thing.trouble === null ? "text-muted" : TROUBLE_TONE[thing.trouble]}`}
      >
        {thing.trouble === null ? end : thing.text}
      </span>
    </span>
  </PageLink>
);

interface FactsProps {
  endOf: (thing: Thing) => string;
  things: readonly Thing[];
}

const Facts = ({ endOf, things }: FactsProps) => {
  const [isAll, setIsAll] = useState(false);

  return (
    <>
      <ul className="flex flex-col">
        {(isAll ? things : things.slice(0, FEW)).map((thing) => (
          <li key={thing.id}>
            <Fact end={endOf(thing)} thing={thing} />
          </li>
        ))}
      </ul>
      {things.length > FEW ? (
        <button
          className={`${TEXT_LINK} self-start text-xs`}
          onClick={() => {
            setIsAll(!isAll);
          }}
          type="button"
        >
          {isAll ? `Show ${FEW}` : `Show all ${countText(things.length)}`}
        </button>
      ) : null}
    </>
  );
};

const Named = ({
  things,
  title,
}: Omit<FactsProps, "endOf"> & { title: string }) =>
  things.length === 0 ? null : (
    <Part title={title}>
      <Facts endOf={({ kind }) => KIND_LABEL[kind]} things={things} />
    </Part>
  );

const STEPS_SHOWN = 8;

const Steps = ({ steps }: { steps: readonly Step[] }) => {
  const [isAll, setIsAll] = useState(false);

  return steps.length === 0 ? null : (
    <>
      <ol className="flex flex-col gap-2">
        {(isAll ? steps : steps.slice(0, STEPS_SHOWN)).map(
          ({ number, on, text, trouble }) => (
            <li className="flex items-start gap-2" key={`${number} ${on}`}>
              <span className="topology-step" data-tone={trouble ?? undefined}>
                {number}
              </span>
              <span className="min-w-0 text-pretty wrap-anywhere">{text}</span>
            </li>
          )
        )}
      </ol>
      {steps.length > STEPS_SHOWN ? (
        <button
          className={`${TEXT_LINK} self-start text-xs`}
          onClick={() => {
            setIsAll(!isAll);
          }}
          type="button"
        >
          {isAll
            ? `Show ${STEPS_SHOWN}`
            : `Show all ${countText(steps.length)}`}
        </button>
      ) : null}
    </>
  );
};

interface WayProps {
  id: string;
  steps: readonly Step[];
  unseen: number;
}

const Way = ({ id, steps, unseen }: WayProps) =>
  steps.length === 0 && unseen === 0 ? null : (
    <Part title={steps.length === 0 ? "Its lines" : wayTitle(id)}>
      <Steps steps={steps} />
      {unseen === 0 ? null : (
        <p className="text-muted text-xs">
          {`The map has no room for ${countWords(unseen, "more line")}. Pick one thing here to see its own.`}
        </p>
      )}
    </Part>
  );

const Readings = ({ machine }: { machine: Machine }) => {
  const meters = metersOf(machine);

  return meters.length === 0 ? null : (
    <dl className="flex gap-6 text-xs">
      {meters.map(({ key, label, level, percent }) => (
        <div key={key}>
          <dt className="text-muted">{label}</dt>
          <dd
            className={`text-sm tabular-nums ${level === "ok" ? "" : TROUBLE_TONE[level === "high" ? "failed" : "look"]}`}
          >
            {percent}
            {level === "ok" ? null : (
              <span className="sr-only">{`, ${LEVEL_WORD[level]}`}</span>
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
};

const factsOf = (thing: Thing, machine: Machine) =>
  thing.trouble === null && thing.kind !== "machine"
    ? [nowText(thing, getNow()), factOn(thing, machine)].filter(
        (fact) => fact !== null
      )
    : [];

interface BoxProps extends PropsWithChildren {
  about?: ReactNode;
  mark?: ReactNode;
  says?: string;
  spot: RefObject<HTMLElement | null>;
  title: string;
}

const Box = ({ about, children, mark, says, spot, title }: BoxProps) => {
  const id = useId();

  return (
    <section
      aria-describedby={says}
      aria-labelledby={id}
      className="topology-panel enter bg-surface border-line rounded-panel border text-sm outline-none"
      ref={spot}
      tabIndex={-1}
      {...{ [APART]: "" }}
    >
      <div className="topology-panel-head bg-surface flex items-start gap-2 px-4 py-3">
        {mark === undefined ? null : (
          <span className="flex h-6 items-center">{mark}</span>
        )}
        <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2">
          <h2 className="font-heading text-base wrap-anywhere" id={id}>
            {title}
          </h2>
          {about}
        </div>
        <PageLink
          aria-label="Close"
          className="text-muted hover:text-fg relative mt-1 grid size-4 shrink-0 place-items-center after:absolute after:-inset-3"
          href={WHOLE}
        >
          <CloseIcon className="size-3.5" />
        </PageLink>
      </div>
      <div className="topology-parts">{children}</div>
    </section>
  );
};

const Reach = ({
  graph,
  site,
  thing,
}: {
  graph: Graph;
  site: Site;
  thing: Thing;
}) => {
  const doors = doorsOf(site, thing);
  const peers = peersText(graph, thing);

  return doors.length === 0 && peers === null ? null : (
    <Part title="Who can reach it">
      <dl className="grid gap-2">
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
        {peers === null ? null : (
          <div>
            <dt>Over Tailscale</dt>
            <dd className="text-muted text-xs wrap-anywhere">{peers}</dd>
          </div>
        )}
      </dl>
      {doors.some(({ isOpen }) => isOpen) ? (
        <p className="text-muted text-xs">{FIREWALL_NOTE}</p>
      ) : null}
    </Part>
  );
};

const Runs = ({ site }: { site: Site }) => {
  const unknown = unknownOn(site.machine.of);
  const silence = silenceOn(site);

  if (unknown === null) {
    return silence === null ? null : (
      <Part title="What runs here">
        <p className="text-muted text-pretty">{silence}</p>
      </Part>
    );
  }

  return (
    <Part title="What runs here">
      <p className="text-muted text-pretty">
        {`${unknown.why} `}
        {unknown.canInstall ? (
          <>
            <DocsLink to="daemon.md#install-the-daemon-as-root">
              Install devboxd as root
            </DocsLink>
            {" on Linux with systemd to see it here."}
          </>
        ) : (
          "devboxd, which tells it, runs only on Linux with systemd."
        )}
      </p>
    </Part>
  );
};

const About = ({ thing }: { thing: Thing }) => {
  if (thing.kind === "machine") {
    return (
      <span className="text-muted text-xs">
        {thing.trouble === null ? nowText(thing, getNow()) : "Online"}
      </span>
    );
  }

  const at = atText(thing);

  return (
    <span className="text-muted flex flex-wrap items-baseline gap-x-2 text-xs">
      {`${KIND_LABEL[thing.kind]} on ${thing.machine}`}
      {at === null ? null : <span className="font-mono">{at}</span>}
    </span>
  );
};

const Trouble = ({ thing: { text, trouble } }: { thing: Thing }) =>
  trouble === null ? null : (
    <p className={`flex items-center gap-2 ${TROUBLE_TONE[trouble]}`}>
      <TroubleMark trouble={trouble} />
      {text}
    </p>
  );

interface AskedProps {
  cloudflare: Cloudflare | null;
  graph: Graph;
  hub: DaemonHub | null;
  latest: string | null;
  mayAsk: boolean;
  onMap: OnMap;
  /** The way to it, which the map numbers. */
  steps: readonly Step[];
  talks: SiteTalks;
  /** How many lines of that way the map has no room for. */
  unseen: number;
}

interface ThingProps extends AskedProps {
  site: Site;
  spot: RefObject<HTMLElement | null>;
  thing: Thing;
}

const ThingPanel = ({
  cloudflare,
  graph,
  hub,
  latest,
  mayAsk,
  onMap,
  site,
  spot,
  steps,
  talks,
  thing,
  unseen,
}: ThingProps) => {
  const says = useId();
  const { machine } = site;
  const { id, kind, name } = thing;
  const facts = factsOf(thing, machine.of);

  return (
    <Box
      about={<About thing={thing} />}
      mark={<ThingMark thing={thing} />}
      says={says}
      spot={spot}
      title={name}
    >
      <Part>
        <Trouble thing={thing} />
        {kind === "machine" ? <Readings machine={machine.of} /> : null}
        {facts.length === 0 ? null : (
          <p className="text-muted">{facts.join(", ")}</p>
        )}
        <Acts
          cloudflare={cloudflare}
          latest={latest}
          machine={machine.of}
          thing={thing}
        />
      </Part>
      <Way id={id} steps={steps} unseen={unseen} />
      <Reach graph={graph} site={site} thing={thing} />
      <Part title="What stops with it">
        <p className="text-pretty wrap-anywhere" id={says}>
          {stopText(graph, thing)}
        </p>
      </Part>
      <Named
        things={walk(graph, id, "neededBy").filter(
          (each) => each.kind !== "service"
        )}
        title="What needs it"
      />
      <Named things={walk(graph, id, "needs")} title="What it needs" />
      {kind === "machine" ? <Runs site={site} /> : null}
      {kind === "domain" ? null : (
        <Part title="Talks with">
          <PickedTalks
            hub={hub}
            isWhole={kind === "machine"}
            machine={machine.of}
            mayAsk={mayAsk}
            name={name}
            onMap={onMap}
            talks={talks}
          />
        </Part>
      )}
    </Box>
  );
};

const stateText = (thing: Thing) => nowText(thing, getNow()) ?? thing.text;

const TAILSCALE_NOTE =
  "Tailscale has access rules of its own, which may still stop some of it.";

const DevicePanel = ({
  cloudflare,
  graph,
  hub,
  latest,
  mayAsk,
  onMap,
  site,
  spot,
  steps,
  talks,
  unseen,
}: Omit<ThingProps, "thing">) => {
  const { machine: device } = site;
  const says = useId();

  const reached = partsOf(graph).servers.flatMap(({ machine }) =>
    isOnTailnet(machine) ? [machine] : []
  );

  return (
    <Box
      about={<About thing={device} />}
      mark={<ThingMark thing={device} />}
      says={says}
      spot={spot}
      title={device.name}
    >
      <Part>
        <Acts
          cloudflare={cloudflare}
          latest={latest}
          machine={device.of}
          thing={device}
        />
      </Part>
      <Part title="Can reach over Tailscale">
        {reached.length === 0 ? (
          <p>No machine that is online now.</p>
        ) : (
          <Facts endOf={stateText} things={reached} />
        )}
        <p className="text-muted text-xs" id={says}>
          {TAILSCALE_NOTE}
        </p>
      </Part>
      <Way id={device.id} steps={steps} unseen={unseen} />
      {talks.rows.length === 0 ? null : (
        <Part title="Talks with">
          <PickedTalks
            hub={hub}
            isWhole
            machine={device.of}
            mayAsk={mayAsk}
            name={device.name}
            onMap={onMap}
            talks={talks}
          />
        </Part>
      )}
      {device.of.tailscale === null ? null : (
        <Part title="Its name on Tailscale">
          <p className="font-mono text-xs wrap-anywhere">
            {device.of.tailscale.dns}
          </p>
        </Part>
      )}
      <Runs site={site} />
    </Box>
  );
};

const placeText = (thing: Thing) => {
  const at = thing.kind === "service" ? atText(thing) : null;

  return at === null ? thing.machine : `${thing.machine} ${at}`;
};

const InternetPanel = ({
  graph: { things },
  links,
  spot,
}: Pick<ThingProps, "graph" | "spot"> & { links: readonly Link[] }) => {
  const leading = links.filter(({ from }) => from === "internet");

  const [known, open] = [false, true].map((isOpen) =>
    leading.flatMap(({ look, to }) => {
      const thing = things.get(to);

      return thing !== undefined && (look === "may") === isOpen ? [thing] : [];
    })
  );

  return (
    <Box
      about={<span className="text-muted text-xs">Anyone, from anywhere</span>}
      mark={<WayMark way="internet" />}
      spot={spot}
      title={WAY_LABEL.internet}
    >
      <Part title="What leads in">
        {known === undefined || known.length === 0 ? (
          <p>No domain the hub knows of.</p>
        ) : (
          <Facts endOf={placeText} things={known} />
        )}
      </Part>
      <Part title="What may be open">
        {open === undefined || open.length === 0 ? (
          <p>Nothing listens on every address.</p>
        ) : (
          <>
            <Facts endOf={placeText} things={open} />
            <p className="text-muted text-xs">{FIREWALL_NOTE}</p>
          </>
        )}
      </Part>
    </Box>
  );
};

const TailscalePanel = ({
  graph,
  spot,
}: Pick<ThingProps, "graph" | "spot">) => {
  const on = graph.sites.flatMap(({ machine }) =>
    machine.of.tailscale === null ? [] : [machine]
  );

  const online = on.filter(isOnTailnet).length;

  return (
    <Box
      about={
        <span className="text-muted text-xs">
          {`${countText(online)} of ${countText(on.length)} online`}
        </span>
      }
      mark={<WayMark way="tailscale" />}
      spot={spot}
      title={WAY_LABEL.tailscale}
    >
      <Part title="On it">
        <Facts endOf={stateText} things={on} />
      </Part>
      <Part title="What reaches what">
        <p className="text-pretty">
          Each of these can reach the others while both are online.
        </p>
        <p className="text-muted text-xs">{TAILSCALE_NOTE}</p>
      </Part>
    </Box>
  );
};

const OUTSIDE_SAYS = {
  github: "The hub knows GitHub from where the code of each project comes.",
  r2: "The agents’ memory is copied there, as each machine was set up.",
  repository: "The agents’ memory is copied there, as each machine was set up.",
  s3: "The agents’ memory is copied there, as each machine was set up.",
} satisfies Record<Outside, string>;

const OutsidePanel = ({
  graph,
  outside,
  spot,
  steps,
  unseen,
}: Pick<ThingProps, "graph" | "spot" | "steps" | "unseen"> & {
  outside: Outside;
}) => {
  const isCode = outside === "github";

  const projects = isCode
    ? [...graph.things.values()].filter(
        (thing) => thing.kind === "project" && isFromGithub(thing.of)
      )
    : [];

  return (
    <Box
      about={
        <span className="text-muted text-xs">
          {isCode ? "Holds code" : "Keeps backups"}
        </span>
      }
      mark={<WayMark way={outside} />}
      spot={spot}
      title={outsideLabel(outside)}
    >
      <Part>
        <p className="text-pretty">{OUTSIDE_SAYS[outside]}</p>
        {isCode ? null : (
          <PageLink
            className={`${SMALL_ACTION_LINK} self-start`}
            href={hrefOf({ kind: "backups" })}
          >
            Open backups
          </PageLink>
        )}
      </Part>
      <Way id={outside} steps={steps} unseen={unseen} />
      {projects.length === 0 ? null : (
        <Part title="Projects it holds the code of">
          <Facts endOf={({ machine }) => machine} things={projects} />
        </Part>
      )}
    </Box>
  );
};

const missingText = ({ kind, machine }: ThingName) => {
  const on = kind === "machine" ? "" : ` on ${machine}`;

  return `The map has no ${kind} of this name${on}. `;
};

const NOT_THERE = {
  github: "No project here has its code on GitHub. ",
  r2: "No machine keeps its agents’ memory there. ",
  repository: "No machine keeps its agents’ memory there. ",
  s3: "No machine keeps its agents’ memory there. ",
} satisfies Record<Outside, string>;

interface MissingProps extends Pick<ThingProps, "spot"> {
  says: string;
  title: string;
}

const Missing = ({ says, spot, title }: MissingProps) => (
  <Box spot={spot} title={title}>
    <Part>
      <p>
        {says}
        <PageLink className={UNDERLINED_LINK} href={WHOLE}>
          Show the whole map
        </PageLink>
      </p>
    </Part>
  </Box>
);

interface PickedProps extends AskedProps {
  /** Whether the map has an icon or a box for it. */
  isOnMap: boolean;
  links: readonly Link[];
  pick: PickName;
  spot: RefObject<HTMLElement | null>;
  thing: Thing | undefined;
}

/**
 * What the map says of the one thing a person picked, in words: how it stands, what they can do
 * about it, who reaches it, what stops with it and whom it talks to.
 */
export const PickedPanel = ({
  graph,
  isOnMap,
  links,
  pick,
  spot,
  thing,
  ...asked
}: PickedProps) => {
  if (!("machine" in pick)) {
    if (pick.kind === "internet") {
      return <InternetPanel graph={graph} links={links} spot={spot} />;
    }

    if (pick.kind === "tailscale") {
      return <TailscalePanel graph={graph} spot={spot} />;
    }

    return isOnMap ? (
      <OutsidePanel
        graph={graph}
        outside={pick.kind}
        spot={spot}
        steps={asked.steps}
        unseen={asked.unseen}
      />
    ) : (
      <Missing
        says={NOT_THERE[pick.kind]}
        spot={spot}
        title={outsideLabel(pick.kind)}
      />
    );
  }

  const site =
    thing === undefined
      ? undefined
      : graph.sites.find(({ machine }) => machine.name === thing.machine);

  if (thing === undefined || site === undefined) {
    return <Missing says={missingText(pick)} spot={spot} title={pick.name} />;
  }

  return partsOf(graph).devices.some(({ id }) => id === thing.id) ? (
    <DevicePanel graph={graph} site={site} spot={spot} {...asked} />
  ) : (
    <ThingPanel
      graph={graph}
      site={site}
      spot={spot}
      thing={thing}
      {...asked}
    />
  );
};
