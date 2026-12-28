import {
  memo,
  useCallback,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { KeyboardEvent as KeyPress, PointerEvent, RefObject } from "react";

import { TAP } from "@/components/frame";
import { NoneShown, ToolSearch } from "@/components/list";
import { PageLink } from "@/components/page-link";
import { TopologySkeleton } from "@/components/skeleton";
import { Card } from "@/components/topology-card";
import type { Marked } from "@/components/topology-card";
import { FIND_LABEL, MapBar } from "@/components/topology-frame";
import { PickedPanel } from "@/components/topology-panel";
import { TopologyStage } from "@/components/topology-stage";
import { showPlace, useKeptPlace, usePicked } from "@/components/use-picked";
import { useTalks } from "@/components/use-talks";
import { countText } from "@/lib/count";
import { countWords, daemonHubOf } from "@/lib/host";
import { useKeptWords } from "@/lib/kept";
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
  pickIdOf,
  WAYS_IN,
} from "@/lib/topology";
import type { Fleet, Graph, PickName, Thing } from "@/lib/topology";
import { linksOf, litOf, partsOf } from "@/lib/topology-links";
import type { Lit } from "@/lib/topology-links";
import {
  FEW_MACHINES,
  firstOn,
  formOf,
  isWay,
  mapOf,
  troubledIn,
  wantedIn,
} from "@/lib/topology-map";
import type { Drawing, Form } from "@/lib/topology-map";
import { TROUBLE_TONE } from "@/lib/topology-rows";

const LETTERS = 16;

const useForm = (frame: RefObject<HTMLElement | null>) => {
  const [form, setForm] = useState<Form>("wide");

  useLayoutEffect(() => {
    const box = frame.current;

    if (box === null) {
      return () => null;
    }

    const measure = () => {
      const { fontSize } = getComputedStyle(document.documentElement);
      const letters = Number(fontSize.replace("px", "")) || LETTERS;

      setForm(formOf((box.clientWidth * LETTERS) / letters));
    };

    const watch = new ResizeObserver(measure);

    watch.observe(box);
    measure();

    return () => {
      watch.disconnect();
    };
  }, [frame]);

  return form;
};

const useWhole = (graph: Graph) => {
  const [whole, setWhole] = useState<ReadonlySet<string>>(new Set());
  const fresh = troubledIn(graph).filter((id) => !whole.has(id));

  if (fresh.length > 0) {
    setWhole(new Set([...whole, ...fresh]));
  }

  return whole;
};

const useOpen = () => {
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());

  const onFold = useCallback((id: string) => {
    setOpen((before) =>
      before.has(id)
        ? new Set([...before].filter((each) => each !== id))
        : new Set([...before, id])
    );
  }, []);

  return { onFold, open };
};

const useHovered = () => {
  const [hovered, setHovered] = useState<string | null>(null);

  return {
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
    hovered,
  };
};

const STEPS = new Map<string, (at: number, last: number) => number>([
  ["ArrowDown", (at, last) => Math.min(at + 1, last)],
  ["ArrowUp", (at) => Math.max(at - 1, 0)],
  ["End", (_, last) => last],
  ["Home", () => 0],
]);

const onStep = (event: KeyPress<HTMLElement>) => {
  const step = STEPS.get(event.key);

  const stops = [
    ...event.currentTarget.querySelectorAll<HTMLElement>("a, button"),
  ];

  const at =
    event.target instanceof HTMLElement ? stops.indexOf(event.target) : -1;

  if (step !== undefined && at !== -1) {
    event.preventDefault();
    stops[step(at, stops.length - 1)]?.focus();
  }
};

interface CardsProps {
  drawing: Drawing;
  graph: Graph;
  marked: Marked;
  onFold: (id: string) => void;
}

const SIDES = [
  { isWays: true, label: "Ways in" },
  { isWays: false, label: "Machines" },
];

const CardsView = ({ drawing, graph, marked, onFold }: CardsProps) => {
  const siteOf = useMemo(() => {
    const sites = new Map(graph.sites.map((site) => [site.machine.name, site]));

    return ({ machine }: Thing) => sites.get(machine);
  }, [graph]);

  return SIDES.map(({ isWays, label }) => (
    <ul aria-label={label} key={label}>
      {drawing.cards.map((card) =>
        isWay(card) === isWays ? (
          <Card
            card={card}
            graph={graph}
            isPhone={drawing.form === "phone"}
            key={card.id}
            marked={marked}
            onFold={onFold}
            siteOf={siteOf}
          />
        ) : null
      )}
    </ul>
  ));
};

const Cards = memo(CardsView);

const Sum = ({ graph, id }: { graph: Graph; id: string | null }) => {
  const { devices, servers } = partsOf(graph);
  const wanted = wantedIn(graph);

  const next =
    wanted[wanted.findIndex((each) => each.id === id) + 1] ?? wanted[0];

  return (
    <p className="text-muted flex min-w-0 flex-wrap gap-x-1 text-xs tabular-nums">
      <span className="topology-sum">
        {[
          countWords(servers.length, "machine"),
          ...(devices.length === 0
            ? []
            : [countWords(devices.length, "other device")]),
        ].join(", ")}
        {next === undefined ? "" : ","}
      </span>
      {next === undefined ? null : (
        <PageLink
          className={`underline-offset-3 hover:underline ${TROUBLE_TONE[wanted.some(({ trouble }) => trouble === "failed") ? "failed" : "look"]} ${TAP}`}
          href={pickHref(next)}
        >
          {`${countText(wanted.length)} ${wanted.length === 1 ? "needs" : "need"} a look`}
        </PageLink>
      )}
    </p>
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

const NOTHING: ReadonlySet<string> = new Set();

const FOUND_SHOWN = 60;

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

const brightOf = (
  lit: Lit | null,
  hinted: Lit | null,
  found: ReadonlySet<string> | null
) => {
  if (hinted !== null) {
    return hinted;
  }

  return lit ?? (found === null ? null : { ids: found, links: NOTHING });
};

const Known = ({
  machines,
  phase,
  pick,
  projects,
  snapshot: { cloudflare, enroll, key, latest, tunnels },
}: TopologyProps) => {
  const frame = useRef<HTMLElement>(null);
  const control = useRef<StageControl>(null);
  const form = useForm(frame);
  const id = pick === undefined ? null : pickIdOf(pick);
  const on = onOf(pick);
  const spot = usePicked({ id, on }, { control, form });

  const graph = useMemo(
    () => graphOf({ machines, tunnels, projects: projects ?? NONE }),
    [machines, projects, tunnels]
  );

  const mayAsk = useMay()("connections");

  const { onMap, picked, talks } = useTalks({
    isFew: partsOf(graph).servers.length <= FEW_MACHINES,
    graph,
    id,
    machines,
    mayAsk,
    pick,
  });

  const links = useMemo(() => linksOf(graph, talks), [graph, talks]);
  const { found, query, setQuery } = useFind(graph);
  const { hovered, onLeave, onOver } = useHovered();
  const { onFold, open } = useOpen();
  const whole = useWhole(graph);

  const drawing = useMemo(
    () =>
      mapOf(graph, links, {
        line: on,
        out: new Set([
          ...(id === null ? [] : [id]),
          ...(found === null || found.size > FOUND_SHOWN ? [] : found),
        ]),
        form,
        open,
        whole,
      }),
    [form, found, graph, id, links, on, open, whole]
  );

  const { onBlur, onFocus } = useKeptPlace();

  const lit = useMemo(
    () => (id === null ? null : litOf(graph, links, id)),
    [graph, id, links]
  );

  const hinted = useMemo(
    () => (hovered === null ? null : litOf(graph, links, hovered)),
    [graph, hovered, links]
  );

  const bright = brightOf(lit, hinted, found);

  const marked = useMemo(
    () => ({ lit: bright?.ids ?? null, picked: id, found }) satisfies Marked,
    [bright?.ids, found, id]
  );

  const letGo = () => {
    if (id !== null) {
      router.navigate({ kind: "topology" });
    }
  };

  const first = found === null ? null : firstOn(drawing, found);

  useEffect(() => {
    if (first !== null) {
      showPlace(first, control.current);
    }
  }, [first]);

  return (
    <section
      aria-label="Map"
      className="topology border-line rounded-panel border"
      data-picked={id === null ? undefined : ""}
      ref={frame}
    >
      <MapBar>
        <Sum graph={graph} id={id} />
        <ToolSearch
          label={FIND_LABEL}
          onChange={(next) => {
            setQuery(next);
            letGo();
          }}
          onEnter={() => {
            const thing = first === null ? undefined : graph.things.get(first);
            const way = WAYS_IN.find((each) => each === first);

            if (thing !== undefined) {
              router.navigate({ kind: "topology", pick: nameOf(thing) });
            } else if (way !== undefined) {
              router.navigate({ kind: "topology", pick: { kind: way } });
            }
          }}
          value={query}
        />
      </MapBar>
      {phase === "failed" && projects === null ? (
        <p className="border-line text-muted border-b px-4 py-2 text-sm">
          The hub could not list its projects, so they are not on the map.
        </p>
      ) : null}
      <output className="sr-only">
        {found === null ? "" : `${countWords(found.size, "thing")} found`}
      </output>
      <TopologyStage
        drawing={drawing}
        isDim={bright !== null}
        lit={bright?.links ?? null}
        onLetGo={letGo}
        onStage={(stage) => {
          control.current = stage;
        }}
        over={
          <>
            {found?.size === 0 ? (
              <div className="topology-none" {...{ [APART]: "" }}>
                <NoneShown
                  onClear={() => {
                    setQuery("");
                  }}
                  query={query}
                  searched="name or port on the map"
                />
              </div>
            ) : null}
            {pick === undefined ? null : (
              <PickedPanel
                cloudflare={cloudflare}
                graph={graph}
                hub={daemonHubOf(enroll, key)}
                key={id}
                latest={latest.t3}
                links={links}
                mayAsk={mayAsk}
                onMap={onMap}
                pick={pick}
                spot={spot}
                talks={picked}
                thing={id === null ? undefined : graph.things.get(id)}
              />
            )}
          </>
        }
      >
        <div
          onBlur={onBlur}
          onFocus={onFocus}
          onKeyDown={onStep}
          onPointerLeave={onLeave}
          onPointerOver={onOver}
          role="presentation"
        >
          <Cards
            drawing={drawing}
            graph={graph}
            marked={marked}
            onFold={onFold}
          />
        </div>
      </TopologyStage>
    </section>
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
 * The map: the ways in at the left, each machine with what is on it at the right, and who reaches
 * what between them. One thing picked shows what it needs, what needs it and what a person can do
 * about it. The address names the thing.
 */
export const Topology = memo(Shown);
