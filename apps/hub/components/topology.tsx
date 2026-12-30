import "@/app/topology.css";
import {
  memo,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { KeyboardEvent as KeyPress, PointerEvent, RefObject } from "react";

import { TAP } from "@/components/frame";
import { ListBar, NoneShown, ToolSearch } from "@/components/list";
import { PageLink } from "@/components/page-link";
import { Clipped } from "@/components/popover";
import { TopologySkeleton } from "@/components/skeleton";
import { Legend } from "@/components/topology-legend";
import { TopologyMap } from "@/components/topology-map";
import { PickedPanel } from "@/components/topology-panel";
import { TopologyStage } from "@/components/topology-stage";
import { Wires } from "@/components/topology-wires";
import {
  rollTo,
  scrollTo,
  useKeptPlace,
  usePicked,
  usePickedFrom,
} from "@/components/use-picked";
import { useTalks } from "@/components/use-talks";
import {
  useHeard,
  useMeasure,
  useOpened,
  useOut,
  usePlanned,
  useRoom,
  useStageRoom,
  useWhole,
} from "@/components/use-topology-map";
import type { Seen } from "@/components/use-topology-map";
import { countText } from "@/lib/count";
import { countWords, daemonHubOf } from "@/lib/host";
import { useKeptWords } from "@/lib/kept";
import { machineCounts } from "@/lib/machines";
import type { Snapshot } from "@/lib/machines";
import { useMay } from "@/lib/my-role";
import type { ProjectsState } from "@/lib/projects-store";
import { pickHref, router } from "@/lib/route";
import { APART, MOVING } from "@/lib/stage";
import type { StageControl } from "@/lib/stage";
import {
  foundIn,
  graphOf,
  idOf,
  nameOf,
  OUTSIDES,
  pickIdOf,
  WAYS_IN,
} from "@/lib/topology";
import type { Fleet, Graph, PickName } from "@/lib/topology";
import { linksOf, partsOf } from "@/lib/topology-links";
import {
  createLight,
  linesNow,
  seatingOf,
  unseenIn,
  withBoxes,
} from "@/lib/topology-lit";
import type { Bright } from "@/lib/topology-lit";
import { nearestTo } from "@/lib/topology-near";
import { firstOf, partIn, partsLit } from "@/lib/topology-parts";
import type { Plan } from "@/lib/topology-plan";
import { TROUBLE_TONE } from "@/lib/topology-rows";
import { allWires, sceneOf, wholeOf } from "@/lib/topology-scene";
import type { Scene } from "@/lib/topology-scene";
import type { Measure } from "@/lib/topology-text";
import { around, tallFor } from "@/lib/topology-view";
import type { Box } from "@/lib/topology-view";
import { loudIn, wantedIn } from "@/lib/topology-wanted";
import { wayTo } from "@/lib/topology-way";
import type { Step } from "@/lib/topology-way";

const FEW_ASKED = 8;

const useHovered = () => {
  const [hovered, setHovered] = useState<string | null>(null);

  return {
    hovered,
    onLeave: useCallback(() => {
      setHovered(null);
    }, []),
    onOver: useCallback(({ buttons, pointerType, target }: PointerEvent) => {
      if (
        pointerType === "mouse" &&
        buttons === 0 &&
        target instanceof Element &&
        target.closest(`[${MOVING}]`) === null
      ) {
        const thing = target.closest<HTMLElement>("[data-thing]");

        setHovered(thing?.dataset.thing ?? null);
      }
    }, []),
  };
};

const ENDS = new Map([
  ["End", -1],
  ["Home", 0],
]);

const onStep = (event: KeyPress<HTMLElement>) => {
  const { currentTarget, key, target } = event;

  const from =
    target instanceof Element ? target.closest("[data-thing]") : null;

  if (from === null) {
    return;
  }

  const all = [...currentTarget.querySelectorAll<HTMLElement>("[data-thing]")];
  const end = ENDS.get(key);

  const at =
    end ??
    nearestTo(
      key,
      from.getBoundingClientRect(),
      all.map((each) => each.getBoundingClientRect())
    );

  if (at !== null) {
    event.preventDefault();
    all.at(at)?.focus();
  }
};

const Sum = ({ graph, id }: { graph: Graph; id: string | null }) => {
  const { all, others } = machineCounts(
    graph.sites.map(({ machine }) => machine.of)
  );

  const wanted = wantedIn(graph);

  const next =
    wanted[wanted.findIndex((each) => each.id === id) + 1] ?? wanted[0];

  return (
    <span className="flex gap-1">
      <Clipped className="shrink-999">
        {[
          countWords(all, "machine"),
          ...(others === 0 ? [] : [countWords(others, "other device")]),
        ].join(", ")}
        {next === undefined ? "" : ", "}
      </Clipped>
      {next === undefined ? null : (
        <PageLink
          className={`min-w-0 underline-offset-3 hover:underline ${TROUBLE_TONE[wanted.some(({ trouble }) => trouble === "failed") ? "failed" : "look"]} ${TAP}`}
          href={pickHref(next)}
        >
          <Clipped>
            {`${countText(wanted.length)} ${wanted.length === 1 ? "needs" : "need"} a look`}
          </Clipped>
        </PageLink>
      )}
    </span>
  );
};

interface TopologyProps extends ProjectsState, Pick<Fleet, "machines"> {
  pick: PickName | undefined;
  snapshot: Pick<
    Snapshot,
    "cloudflare" | "enroll" | "key" | "latest" | "tunnels"
  >;
}

const NONE: ProjectsState["projects"] = [];
const NONE_TOLD: readonly Step[] = [];

const useFind = (graph: Graph) => {
  const [query, setQuery] = useKeptWords("search", "");
  const words = useDeferredValue(query.trim().toLocaleLowerCase("en"));

  const found = useMemo(
    () => (words === "" ? null : foundIn(graph, words)),
    [graph, words]
  );

  return { found, query, setQuery };
};

const onOf = (pick: PickName | undefined) =>
  pick === undefined || !("machine" in pick)
    ? null
    : idOf({ kind: "machine", machine: pick.machine, name: pick.machine });

const useScene = (
  graph: Graph,
  links: ReturnType<typeof linksOf>,
  on: string | null
) => {
  const isServer = partsOf(graph).servers.some(
    ({ machine }) => machine.id === on
  );

  const chosen = useWhole(graph, isServer ? on : null);
  const heard = useHeard(graph);

  return useMemo(
    () => sceneOf(graph, links, wholeOf(graph, chosen), heard),
    [chosen, graph, heard, links]
  );
};

interface View {
  readonly graph: Graph;
  readonly id: string | null;
  readonly links: ReturnType<typeof linksOf>;
  readonly on: string | null;
  readonly onMap: ReturnType<typeof useTalks>["onMap"];
  readonly pick: PickName | undefined;
  readonly scene: Scene;
  readonly talks: ReturnType<typeof useTalks>["picked"];
}

interface Mapped extends Pick<View, "graph" | "links" | "scene"> {
  readonly measure: Measure;
  readonly plan: Plan;
}

interface Wanting {
  readonly found: ReadonlySet<string> | null;
  readonly hovered: string | null;
  readonly id: string | null;
}

const pickOf = (graph: Graph, id: string) => {
  const thing = graph.things.get(id);
  const kind = [...WAYS_IN, ...OUTSIDES].find((each) => each === id);

  if (thing !== undefined) {
    return nameOf(thing);
  }

  return kind === undefined ? null : ({ kind } satisfies PickName);
};

const showPart = (
  part: Box | null,
  id: string,
  control: StageControl | null
) => {
  if (control === null) {
    scrollTo(id);
  } else if (part !== null) {
    control.show(part, false);
    rollTo([control.spotOf(part)]);
  }
};

const NO_STEPS: Bright["steps"] = new Map();

const useBright = (
  { graph, links, measure, plan, scene }: Mapped,
  { found, hovered, id }: Wanting
) => {
  const seatOf = useMemo(() => seatingOf(graph, plan), [graph, plan]);
  const light = useMemo(() => createLight(plan, measure), [measure, plan]);

  const isThere = id !== null && partIn(plan.layout, seatOf(id)) !== null;
  const picked = isThere ? id : null;
  const at = picked ?? (id === null && found === null ? hovered : null);

  const seats = useMemo(
    () => (found === null ? null : new Set([...found].map(seatOf))),
    [found, seatOf]
  );

  const way = useMemo(
    () =>
      at === null
        ? null
        : wayTo(graph, links, { drawn: allWires(scene), id: at }),
    [at, graph, links, scene]
  );

  const bright = useMemo(() => {
    if (way !== null) {
      return light(way, seatOf);
    }

    return seats === null
      ? null
      : ({
          ids: withBoxes(plan.layout, seats),
          isAlone: false,
          lines: [],
          steps: NO_STEPS,
          unseen: 0,
        } satisfies Bright);
  }, [light, plan, seatOf, seats, way]);

  const seat = picked === null ? null : seatOf(picked);

  const kept = useMemo(() => {
    const own = seat === null ? null : partIn(plan.layout, seat);

    if (own === null || bright === null) {
      return null;
    }

    const all = around([own, ...partsLit(plan.layout, bright.ids)]);

    return all === null ? null : { all, own };
  }, [bright, plan, seat]);

  return {
    at,
    bright,
    kept,
    seat,
    seatOf,
    seats,
    steps: picked === null || way === null ? NONE_TOLD : way.steps,
  };
};

interface DrawnProps extends Pick<
  TopologyProps,
  "phase" | "projects" | "snapshot"
> {
  from: RefObject<Element | null>;
  isOpening: boolean;
  openings: number;
  mayAsk: boolean;
  measure: Measure;
  onFold: (id: string) => void;
  onSeen: (seen: Seen) => void;
  opened: ReadonlySet<string>;
  plan: Plan;
  seen: Seen;
  view: View;
}

const Drawn = ({
  from,
  isOpening,
  mayAsk,
  measure,
  onFold,
  onSeen,
  opened,
  openings,
  phase,
  plan,
  projects,
  seen: { place, room },
  snapshot: { cloudflare, enroll, key, latest },
  view: { graph, id, links, on, onMap, pick, scene, talks },
}: DrawnProps) => {
  const frame = useRef<HTMLElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const control = useRef<StageControl>(null);

  useStageRoom(stage, onSeen);

  const { found, query, setQuery } = useFind(graph);
  const { hovered, onLeave, onOver } = useHovered();

  const { at, bright, kept, seat, seatOf, seats, steps } = useBright(
    { graph, links, measure, plan, scene },
    { found, hovered, id }
  );

  const lines = useMemo(() => linesNow(plan, scene.wires), [plan, scene]);
  const unseen = useMemo(() => unseenIn(plan, allWires(scene)), [plan, scene]);
  const looks = useMemo(() => new Set(lines.map(({ look }) => look)), [lines]);
  const isHidden = seat !== null && plan.hidden.has(seat);

  const spot = usePicked(
    { id, isHidden, on, seat },
    { control, frame, from, kept, place }
  );

  const { onBlur, onFocus } = useKeptPlace();

  const letGo = () => {
    if (id !== null) {
      router.navigate({ kind: "topology" });
    }
  };

  const first = found === null ? null : firstOf(graph, scene, found);
  const firstSeat = first === null ? null : seatOf(first);

  useEffect(() => {
    if (firstSeat !== null) {
      showPart(partIn(plan.layout, firstSeat), firstSeat, control.current);
    }
  }, [firstSeat, plan]);

  return (
    <section
      aria-label="Map"
      className="topology"
      data-picked={id === null ? undefined : ""}
      ref={frame}
    >
      <ListBar said={<Sum graph={graph} id={id} />}>
        <ToolSearch
          label="Find on the map"
          onChange={(next) => {
            setQuery(next);
            letGo();
          }}
          onEnter={() => {
            const next = first === null ? null : pickOf(graph, first);

            if (next !== null) {
              router.navigate({ kind: "topology", pick: next });
            }
          }}
          value={query}
        />
      </ListBar>
      {phase === "failed" && projects === null ? (
        <p className="text-muted mt-4 text-sm">
          The hub could not list its projects, so they are not on the map.
        </p>
      ) : null}
      <output className="sr-only">
        {found === null ? "" : `${countWords(found.size, "thing")} found`}
      </output>
      <TopologyStage
        isDim={bright !== null}
        isOpening={isOpening}
        layout={plan.layout}
        legend={<Legend looks={looks} unseen={unseen.get("")} />}
        onLetGo={letGo}
        onStage={(next) => {
          control.current = next;
        }}
        over={
          found?.size === 0 ? (
            <div className="topology-none" {...{ [APART]: "" }}>
              <NoneShown
                onClear={() => {
                  setQuery("");
                }}
                query={query}
                searched="name or port on the map"
              />
            </div>
          ) : null
        }
        panel={
          pick === undefined ? null : (
            <PickedPanel
              cloudflare={cloudflare}
              graph={graph}
              hub={daemonHubOf(enroll, key)}
              isOnMap={seat !== null}
              key={id}
              latest={latest.t3}
              links={links}
              mayAsk={mayAsk}
              onMap={onMap}
              pick={pick}
              spot={spot}
              steps={steps}
              talks={talks}
              unseen={bright?.unseen ?? 0}
              thing={id === null ? undefined : graph.things.get(id)}
            />
          )
        }
        room={stage}
        tall={room.form === "phone" ? null : tallFor(plan.layout, room)}
      >
        <Wires
          bright={bright}
          height={plan.layout.height}
          id={at}
          key={openings}
          lines={lines}
          width={plan.layout.width}
        />
        <div
          onBlur={onBlur}
          onFocus={onFocus}
          onKeyDown={onStep}
          onPointerLeave={onLeave}
          onPointerOver={onOver}
          role="presentation"
        >
          <TopologyMap
            bright={bright}
            found={seats}
            graph={graph}
            links={links}
            measure={measure}
            onFold={onFold}
            opened={opened}
            picked={seat}
            plan={plan}
            unseen={unseen}
          />
        </div>
      </TopologyStage>
    </section>
  );
};

const Waiting = ({
  onWait,
  says = "",
}: {
  onWait?: (page: HTMLElement | null) => void;
  says?: string;
}) => (
  <div aria-busy="true" ref={onWait}>
    <output className="sr-only">{says}</output>
    <div inert>
      <TopologySkeleton />
    </div>
  </div>
);

const Known = ({
  machines,
  measure,
  phase,
  pick,
  projects,
  snapshot,
}: TopologyProps & { measure: Measure }) => {
  const { tunnels } = snapshot;
  const { onSeen, onWait, seen } = useRoom();
  const id = pick === undefined ? null : pickIdOf(pick);
  const from = usePickedFrom(id);
  const on = onOf(pick);

  const graph = useMemo(
    () => graphOf({ machines, tunnels, projects: projects ?? NONE }),
    [machines, projects, tunnels]
  );

  const mayAsk = useMay()("connections");

  const { onMap, picked, talks } = useTalks({
    isFew: partsOf(graph).servers.length <= FEW_ASKED,
    graph,
    id,
    machines,
    mayAsk,
    pick,
  });

  const links = useMemo(() => linksOf(graph, talks), [graph, talks]);
  const scene = useScene(graph, links, on);
  const { onFold, opened } = useOpened();

  const ask = useMemo(
    () =>
      seen === null
        ? null
        : { measure, opened, scene, loud: loudIn(graph), room: seen.room },
    [graph, measure, opened, scene, seen]
  );

  const view = useMemo(
    () =>
      ({
        graph,
        id,
        links,
        on,
        onMap,
        pick,
        scene,
        talks: picked,
      }) satisfies View,
    [graph, id, links, on, onMap, pick, picked, scene]
  );

  const settled = usePlanned(ask, view);

  useOut(settled?.view.id ?? null, settled?.plan.hidden, onFold);

  return seen === null || settled === null ? (
    <Waiting onWait={onWait} />
  ) : (
    <Drawn
      from={from}
      isOpening={settled.isOpening}
      mayAsk={mayAsk}
      measure={measure}
      onFold={onFold}
      onSeen={onSeen}
      opened={opened}
      openings={settled.openings}
      phase={phase}
      plan={settled.plan}
      projects={projects}
      seen={seen}
      snapshot={snapshot}
      view={settled.view}
    />
  );
};

const Shown = (props: TopologyProps) => {
  const measure = useMeasure();
  const isAsking = props.phase === "asking" && props.projects === null;

  return isAsking || measure === null ? (
    <Waiting says={isAsking ? "Asking the hub for its projects." : ""} />
  ) : (
    <Known {...props} measure={measure} />
  );
};

/**
 * The map: the internet and what else is outside at the top, and under it the machines as boxes,
 * with a box in each for everything that the same people can reach. One thing picked shows the way
 * to it in numbered steps, and what a person can do about it. The address names the thing.
 */
export const Topology = memo(Shown);
