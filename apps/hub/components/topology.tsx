import { memo, useEffect, useMemo, useRef } from "react";

import { NoneShown, Toolbar, ToolSearch } from "@/components/list";
import { TopologySkeleton } from "@/components/skeleton";
import { PickedPanel, WholePanel } from "@/components/topology-panel";
import { TopologySite } from "@/components/topology-site";
import { countText } from "@/lib/count";
import { useFilled } from "@/lib/filled";
import { useKeptWords } from "@/lib/kept";
import type { Machine } from "@/lib/machines";
import { isFocusFree } from "@/lib/page-focus";
import type { ProjectsState } from "@/lib/projects-store";
import { router } from "@/lib/route";
import { foundOn, graphOf, idOf, walk } from "@/lib/topology";
import type { Fleet, Site, ThingName } from "@/lib/topology";
import { heightOf } from "@/lib/topology-flow";
import { ANSWER_LABEL, ANSWERS, answerOf } from "@/lib/topology-words";

const FEW_MACHINES = 8;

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
        : [<li key={each}>{`${countText(count)} ${ANSWER_LABEL[each]}`}</li>];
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
  sites: readonly Site[];
  words: string;
}

const Sites = ({ id, isFull, isOpen, lit, sites, words }: MapProps) => {
  const found = useMemo(
    () =>
      new Map(
        words === "" ? [] : sites.map((site) => [site, foundOn(site, words)])
      ),
    [sites, words]
  );

  const reach = sites.findIndex(
    ({ machine, things }) =>
      machine.id === id || things.some((thing) => thing.id === id)
  );

  const { left } = useFilled(sites, { reach });

  return (
    <ul className="topology-map" data-picked={lit === null ? undefined : ""}>
      {sites.map((site) => {
        const { id: own, name } = site.machine;
        const isLit = lit?.has(own) === true;
        const hits = found.get(site) ?? null;

        return left.has(site) ? (
          <li key={name} style={{ height: heightOf(site) }} />
        ) : (
          <TopologySite
            found={hits}
            isFull={
              isFull ||
              (isLit && isOpen) ||
              [...(hits ?? [])].some((hit) => hit.startsWith("service/"))
            }
            key={name}
            lit={isLit ? lit : null}
            picked={isLit ? id : null}
            site={site}
          />
        );
      })}
    </ul>
  );
};

interface TopologyProps extends Pick<Fleet, "machines" | "tunnels"> {
  phase: ProjectsState["phase"];
  pick: ThingName | undefined;
  projects: ProjectsState["projects"];
}

const NONE: ProjectsState["projects"] = [];

const Known = ({ machines, phase, pick, projects, tunnels }: TopologyProps) => {
  const [query, setQuery] = useKeptWords("search", "");
  const id = pick === undefined ? null : idOf(pick);
  const spot = usePicked(id);

  const graph = useMemo(
    () => graphOf({ machines, tunnels, projects: projects ?? NONE }),
    [machines, projects, tunnels]
  );

  const thing = id === null ? undefined : graph.things.get(id);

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
          <WholePanel graph={graph} />
        ) : (
          <PickedPanel
            graph={graph}
            key={id}
            pick={pick}
            spot={spot}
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
              isFull={graph.sites.length <= FEW_MACHINES}
              isOpen={thing?.kind === "machine" || thing?.kind === "service"}
              lit={lit}
              sites={sites}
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
