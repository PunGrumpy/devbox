import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";

import { NoneShown, Toolbar, ToolSearch } from "@/components/list";
import { TopologySkeleton } from "@/components/skeleton";
import type { OnMap } from "@/components/talk-list";
import { PickedPanel, WholePanel } from "@/components/topology-panel";
import { QuietSite } from "@/components/topology-quiet";
import { TopologySite } from "@/components/topology-site";
import type { SiteTalks } from "@/components/topology-talks";
import { NOT_ASKED, useTalks } from "@/components/use-talks";
import { useFilled } from "@/lib/filled";
import { daemonHubOf } from "@/lib/host";
import { useKeptWords } from "@/lib/kept";
import type { Machine } from "@/lib/machines";
import { useMay } from "@/lib/my-role";
import { isFocusFree } from "@/lib/page-focus";
import type { ProjectsState } from "@/lib/projects-store";
import { router } from "@/lib/route";
import { foundOn, graphOf, idOf, walk } from "@/lib/topology";
import type { Fleet, Site, ThingName } from "@/lib/topology";
import { heightOf, QUIET_PX } from "@/lib/topology-flow";
import { placesOf } from "@/lib/topology-order";
import type { Places } from "@/lib/topology-order";
import { ANSWERS, answerOf, answersText } from "@/lib/topology-words";

const FEW_MACHINES = 8;

const QUIET_LABEL =
  "The hub does not know what runs on these. devboxd tells it, as root on Linux with systemd.";

const placeOf = (id: string) =>
  document.querySelector<HTMLElement>(`[data-thing="${CSS.escape(id)}"]`);

const usePicked = (id: string | null) => {
  const spot = useRef<HTMLElement>(null);
  const last = useRef<string | null | undefined>(undefined);

  useEffect(() => {
    const before = last.current;

    last.current = id;

    if (before === undefined) {
      if (id !== null) {
        placeOf(id)?.scrollIntoView({ block: "center" });
      }
    } else if (id !== null) {
      spot.current?.focus({ preventScroll: true });
      placeOf(id)?.scrollIntoView({ block: "nearest" });
    } else if (before !== null && isFocusFree()) {
      placeOf(before)?.focus({ preventScroll: true });
    }
  }, [id]);

  const isPicked = id !== null;

  useEffect(() => {
    if (!isPicked) {
      return () => null;
    }

    const onKey = ({ defaultPrevented, key, target }: KeyboardEvent) => {
      const isOnMap =
        target instanceof Element && target.matches("main :not(input)");

      if (key === "Escape" && !defaultPrevented && isOnMap) {
        router.navigate({ kind: "topology" });
      }
    };

    document.addEventListener("keydown", onKey);

    return () => {
      document.removeEventListener("keydown", onKey);
    };
  }, [isPicked]);

  return spot;
};

const Answers = ({ machines }: { machines: readonly Machine[] }) => (
  <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs tabular-nums">
    {ANSWERS.flatMap((each) => {
      const count = machines.filter(
        (machine) => answerOf(machine).answer === each
      ).length;

      return count === 0
        ? []
        : [<li key={each}>{answersText(count, each)}</li>];
    })}
  </ul>
);

const Heads = () => (
  <div aria-hidden="true" className="topology-heads text-muted text-xs">
    <span>Domains</span>
    <span>Projects</span>
    <span>Databases</span>
  </div>
);

interface MapProps {
  id: string | null;
  isFull: boolean;
  isOpen: boolean;
  lit: ReadonlySet<string> | null;
  near: ReadonlySet<string> | null;
  onMap: OnMap;
  sites: readonly Site[];
  talks: ReadonlyMap<string, SiteTalks> | null;
  words: string;
}

const holds = ({ machine, things }: Site, id: string | null) =>
  machine.id === id || things.some((thing) => thing.id === id);

const usePlaces = (sites: readonly Site[], isFree: (site: Site) => boolean) => {
  const [kept, setKept] = useState<Places>(() => new Map());
  const raised = useRef<string | null>(null);
  const places = placesOf(kept, sites, isFree);

  if (places !== kept) {
    setKept(places);
  }

  useEffect(() => {
    if (raised.current !== null) {
      placeOf(raised.current)?.focus();
      raised.current = null;
    }
  });

  const onShow = useCallback(({ machine: { id, name } }: Site) => {
    raised.current = id;
    setKept((before) => new Map([...before, [name, true]]));
  }, []);

  return { onShow, places };
};

const Sites = ({
  id,
  isFull,
  isOpen,
  lit,
  near,
  onMap,
  sites,
  talks,
  words,
}: MapProps) => {
  const found = useMemo(
    () =>
      new Map(
        words === "" ? [] : sites.map((site) => [site, foundOn(site, words)])
      ),
    [sites, words]
  );

  const { onShow, places } = usePlaces(
    sites,
    (site) => words !== "" || holds(site, id)
  );

  const telling = sites.filter(
    ({ machine }) => places.get(machine.name) === true
  );

  const quiet = sites.filter(
    ({ machine }) => places.get(machine.name) !== true
  );

  const all = [...telling, ...quiet];
  const reach = all.findIndex((site) => holds(site, id));
  const { left } = useFilled(all, { reach });

  const viewOf = (site: Site) => {
    const isLit = lit?.has(site.machine.id) === true;

    return {
      found: found.get(site) ?? null,
      lit: isLit ? lit : null,
      near: near?.has(site.machine.id) === true ? near : null,
      picked: isLit ? id : null,
    };
  };

  const isWide = (site: Site) => {
    const { found: hits, lit: own } = viewOf(site);

    return (
      isFull ||
      (own !== null && isOpen) ||
      [...(hits ?? [])].some((hit) => hit.startsWith("service/"))
    );
  };

  return (
    <div className="topology-map" data-picked={lit === null ? undefined : ""}>
      <ul>
        {telling.map((site) =>
          left.has(site) ? (
            <li
              key={site.machine.name}
              style={{ height: heightOf(site, talks !== null) }}
            />
          ) : (
            <TopologySite
              {...viewOf(site)}
              isFull={isWide(site)}
              key={site.machine.name}
              onMap={onMap}
              site={site}
              talks={
                talks === null
                  ? null
                  : (talks.get(site.machine.name) ?? NOT_ASKED)
              }
            />
          )
        )}
      </ul>
      {quiet.length === 0 ? null : (
        <section aria-labelledby="topology-quiet">
          <h2
            className="text-muted border-line border-t pt-4 pb-2 text-xs"
            id="topology-quiet"
          >
            {QUIET_LABEL}
          </h2>
          <ul>
            {quiet.map((site) =>
              left.has(site) ? (
                <li key={site.machine.name} style={{ height: QUIET_PX }} />
              ) : (
                <QuietSite
                  {...viewOf(site)}
                  key={site.machine.name}
                  onShow={onShow}
                  site={site}
                />
              )
            )}
          </ul>
        </section>
      )}
    </div>
  );
};

interface TopologyProps extends Pick<Fleet, "machines" | "tunnels"> {
  enroll: boolean;
  hubKey: string | null;
  phase: ProjectsState["phase"];
  pick: ThingName | undefined;
  projects: ProjectsState["projects"];
}

const NONE: ProjectsState["projects"] = [];

const Known = ({
  enroll,
  hubKey,
  machines,
  phase,
  pick,
  projects,
  tunnels,
}: TopologyProps) => {
  const [query, setQuery] = useKeptWords("search", "");
  const id = pick === undefined ? null : idOf(pick);
  const spot = usePicked(id);

  const graph = useMemo(
    () => graphOf({ machines, tunnels, projects: projects ?? NONE }),
    [machines, projects, tunnels]
  );

  const thing = id === null ? undefined : graph.things.get(id);
  const isFew = machines.length <= FEW_MACHINES;
  const mayAsk = useMay()("connections");

  const { bySite, near, onMap, picked } = useTalks({
    graph,
    id,
    isFew,
    machines,
    mayAsk,
    pick,
  });

  const lit = useMemo(
    () =>
      thing === undefined
        ? null
        : new Set([
            thing.id,
            ...walk(graph, thing.id, "needs").map((each) => each.id),
            ...walk(graph, thing.id, "neededBy").map((each) => each.id),
          ]),
    [graph, thing]
  );

  const words = query.trim().toLocaleLowerCase("en");

  const sites = useMemo(
    () =>
      words === ""
        ? graph.sites
        : graph.sites.filter((site) => foundOn(site, words) !== null),
    [graph, words]
  );

  return (
    <div className="@container flex flex-col gap-4">
      <Toolbar
        end={<Answers machines={sites.map(({ machine }) => machine.of)} />}
      >
        <ToolSearch label="Search the map" onChange={setQuery} value={query} />
      </Toolbar>
      {phase === "failed" && projects === null ? (
        <p className="text-muted text-sm">
          The hub could not list its projects, so they are not on the map.
        </p>
      ) : null}
      <div className="topology">
        {pick === undefined ? (
          <WholePanel graph={graph} isFew={isFew} mayAsk={mayAsk} />
        ) : (
          <PickedPanel
            graph={graph}
            hub={daemonHubOf(enroll, hubKey)}
            key={id}
            mayAsk={mayAsk}
            onMap={onMap}
            pick={pick}
            spot={spot}
            talks={picked}
            thing={thing}
          />
        )}
        {sites.length === 0 ? (
          <NoneShown
            onClear={() => {
              setQuery("");
            }}
            query={query}
            searched="name or port on the map"
          />
        ) : (
          <div className="@container min-w-0">
            {(projects ?? []).length === 0 ? null : <Heads />}
            <Sites
              id={id}
              isFull={isFew}
              isOpen={thing?.kind === "machine" || thing?.kind === "service"}
              lit={lit}
              near={near}
              onMap={onMap}
              sites={sites}
              talks={bySite}
              words={words}
            />
          </div>
        )}
      </div>
    </div>
  );
};

const Shown = (props: TopologyProps) =>
  props.phase === "asking" && props.projects === null ? (
    <div aria-busy="true">
      <output className="sr-only">Asking the hub for its projects.</output>
      <div inert>
        <TopologySkeleton />
      </div>
    </div>
  ) : (
    <Known {...props} />
  );

/**
 * The map: every machine with what runs on it, what leads to what, and from where it is reached. One
 * thing picked shows what stops with it. The address names the thing.
 */
export const Topology = memo(Shown);
