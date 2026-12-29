import "./factory.css";
import {
  memo,
  useCallback,
  useDeferredValue,
  useEffect,
  useEffectEvent,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { RefObject } from "react";

import { NeedsYou } from "@/components/factory-card";
import type { IsSignedIn } from "@/components/factory-card";
import { hub } from "@/components/factory-hub";
import { FactoryList } from "@/components/factory-list";
import { LookPanel } from "@/components/factory-look";
import { FloorPart } from "@/components/factory-side";
import { useIsPhone } from "@/components/is-phone";
import { useRowFocus } from "@/components/row-focus";
import { useFactory } from "@/components/use-factory";
import { useLooking } from "@/components/use-looking";
import { useMeasured } from "@/components/use-measured";
import { useSame } from "@/components/use-same";
import { useWorldHere } from "@/components/world-parts";
import { fleetAccounts } from "@/lib/accounts";
import type { FleetAccount } from "@/lib/accounts";
import {
  agentsLeftOut,
  fleetAgentsView,
  noAgentsFrom,
  silentSentences,
} from "@/lib/agents";
import type { AgentStatus, FleetAgent } from "@/lib/agents";
import { signsInFirst, workIn } from "@/lib/factory";
import type { WorkFilter, WorkLine } from "@/lib/factory";
import { isTailscaleOnly } from "@/lib/machines";
import type { Machine } from "@/lib/machines";
import type { Station } from "@/lib/stations";
import type { Target } from "@/world/engine/sight";

const BESIDE = 880;
const GAP = 24;
const COLUMN = { most: 384, least: 336, part: 0.36 };
const MOST_ROOMS = 12;

const columnFor = (width: number) =>
  Math.round(
    Math.min(COLUMN.most, Math.max(COLUMN.least, width * COLUMN.part))
  );

interface Room {
  readonly hasFloor: boolean;
  readonly isPhone: boolean;
  readonly isShown: boolean;
  readonly width: number;
}

const layoutFor = ({ hasFloor, isPhone, isShown, width }: Room) => {
  const column = columnFor(width);

  return hasFloor && !isPhone && width >= BESIDE
    ? ({
        columns: `${column}px minmax(0, 1fr)`,
        floor: width - column - GAP,
        kind: "beside",
      } as const)
    : ({
        columns: "none",
        floor: width,
        kind: isShown && !isPhone ? "above" : "below",
      } as const);
};

const roomsFor = (
  machines: readonly Machine[],
  agents: readonly FleetAgent[]
) => {
  const own = machines.filter((machine) => !isTailscaleOnly(machine));

  if (own.length <= MOST_ROOMS) {
    return { left: 0, rooms: own };
  }

  const busy = new Set(agents.map(({ machine }) => machine));
  const rooms = own.filter(({ name }) => busy.has(name));

  return { left: own.length - rooms.length, rooms };
};

const quietText = (agents: readonly FleetAgent[]) => {
  const working = agents.filter(({ status }) => status === "working").length;

  if (working === 0) {
    return "No agent is at work.";
  }

  return working === 1
    ? "1 agent is at work."
    : `${working} agents are at work.`;
};

const usePageKeys = (actFor: (key: string) => (() => void) | null) => {
  const onKey = useEffectEvent((event: KeyboardEvent) => {
    const { isTakenElsewhere, keyOf } = hub();
    const act = actFor(keyOf(event));

    if (act !== null && !isTakenElsewhere(event)) {
      event.preventDefault();
      act();
    }
  });

  useEffect(() => {
    window.addEventListener("keydown", onKey);

    return () => {
      window.removeEventListener("keydown", onKey);
    };
  }, []);
};

const lineOf = (lines: readonly WorkLine[], key: string | null) =>
  lines.find(
    ({ helpers, piece }) =>
      piece.key === key || helpers.some((helper) => helper.key === key)
  ) ?? null;

const isBare = ({ at, machine, status }: WorkFilter) =>
  at === null && machine === null && status === null;

interface PickedOnFloor {
  readonly isBeside: boolean;
  readonly isShown: boolean;
  readonly key: string | null;
  readonly list: RefObject<HTMLElement | null>;
  readonly onHidden: () => void;
}

const useRowInView = ({
  isBeside,
  isShown,
  key,
  list,
  onHidden,
}: PickedOnFloor) => {
  const bring = useEffectEvent((wanted: string) => {
    if (!isShown) {
      onHidden();
    }

    if (isBeside) {
      list.current
        ?.querySelector(`[data-row="${CSS.escape(wanted)}"]`)
        ?.scrollIntoView({ block: "nearest" });
    }
  });

  useEffect(() => {
    if (key !== null) {
      bring(key);
    }
  }, [key]);
};

const useWayBack = (
  page: RefObject<HTMLElement | null>,
  isLooking: boolean
) => {
  const from = useRef(0);
  const wasLooking = useRef(isLooking);

  useEffect(() => {
    if (wasLooking.current && !isLooking) {
      window.scrollTo(0, from.current);
      page.current
        ?.querySelector<HTMLElement>("[data-look], [data-again]")
        ?.focus();
    }

    wasLooking.current = isLooking;
  }, [isLooking, page]);

  return useCallback(() => {
    if (!isLooking) {
      from.current = window.scrollY;
    }
  }, [isLooking]);
};

const ORDERS = {
  above: ["needs", "floor", "work"],
  below: ["needs", "work", "floor"],
  beside: ["needs", "work", "floor"],
} as const;

const partsIn = (kind: keyof typeof ORDERS, isLooking: boolean) => {
  if (!isLooking) {
    return ORDERS[kind];
  }

  return kind === "beside"
    ? (["look", "floor"] as const)
    : (["floor", "look"] as const);
};

type View = ReturnType<typeof fleetAgentsView>;

const Unknown = ({ name }: { name: string | null }) =>
  name === null ? null : (
    <p className="mb-4 max-w-(--measure) leading-normal wrap-anywhere">{`The hub knows no machine called “${name}”, so this shows every machine.`}</p>
  );

const Silent = ({ view }: { view: View }) => {
  const leftOut = agentsLeftOut(view.machines);

  return (
    <>
      {leftOut === null ? null : (
        <p className="text-muted mt-4 max-w-(--measure) leading-normal">
          {leftOut}
        </p>
      )}
      {view.machine !== null || view.silent.length === 0 ? null : (
        <details className="text-muted mt-4 max-w-(--measure) leading-normal">
          <summary className="hover:text-fg relative w-fit cursor-pointer transition-[color] duration-(--speed-quick) ease-out after:absolute after:-inset-x-1 after:-inset-y-2 pointer-coarse:after:-inset-y-3">
            {noAgentsFrom(view.silent)}
          </summary>
          <div className="mt-2 flex flex-col gap-2">
            {silentSentences(view.silent).map((sentence) => (
              <p key={sentence}>{sentence}</p>
            ))}
          </div>
        </details>
      )}
    </>
  );
};

interface AccountsPartProps {
  accounts: readonly FleetAccount[];
  hand: FleetAgent | undefined;
  machines: readonly Machine[];
  maySignIn: boolean;
  shown: readonly Machine[];
}

const AccountsPart = ({
  accounts,
  hand,
  machines,
  maySignIn,
  shown,
}: AccountsPartProps) => {
  const { Accounts } = hub();

  const home = machines.find(({ name }) => name === hand?.machine);

  if (accounts.length === 0) {
    return null;
  }

  const out =
    hand === undefined || home === undefined || !maySignIn
      ? null
      : signsInFirst(hand, home);

  return (
    <div className="factory-accounts">
      <Accounts
        accounts={accounts}
        elsewhere={
          home === undefined || out === null
            ? null
            : [home.name, out.id].join("\n")
        }
        machines={shown}
      />
    </div>
  );
};

interface FactoryPageProps {
  /** The one station the address shows, or null for all of them. */
  at: Station | null;
  isSignedIn: IsSignedIn;
  machine: string | null;
  machines: readonly Machine[];
  /** Whether this person may sign an account in from here. */
  maySignIn: boolean;
  now: number;
  onSearch: (query: string) => void;
  /** The words of the search. */
  query: string;
  /** When the report the page shows was made. */
  readAt: string;
  /** The one status the address shows, or null for every agent. */
  status: AgentStatus | null;
}

/**
 * The Factory page: the one agent that needs a person, with the act that settles it, then all the work
 * there is as a list, and the fleet at that work as a drawing beside it. A place on the floor or a tab
 * filters the list, at an address of its own. Picking a row shows its piece on the floor, and picking a
 * piece shows its row. On a phone the card comes first, then the list, then the floor. Where the floor is
 * hidden or cannot be drawn, the list has the whole width.
 */
export const FactoryPage = memo(
  ({
    at,
    isSignedIn,
    machine,
    machines,
    maySignIn,
    now,
    onSearch,
    query,
    readAt,
    status,
  }: FactoryPageProps) => {
    const { FACTORY_KEYS, floorPreference, router } = hub();
    const [showsAll, setShowsAll] = useState(false);
    const [isChoosing, setIsChoosing] = useState(false);

    const gauge = useRef<HTMLSpanElement>(null);
    const page = useRef<HTMLDivElement>(null);
    const holder = useRowFocus<HTMLDivElement>();
    const isPhone = useIsPhone();
    const lookId = useId();
    const { asked, camera, setAsked, visit } = useLooking();
    const { tall, width } = useMeasured(gauge);

    const choice = useSyncExternalStore(
      floorPreference.subscribe,
      floorPreference.get,
      floorPreference.getServer
    );

    const { agents, hasBoard, kept, letGo, lines, pick, picked, pieces, take } =
      useFactory(machines);

    const { left, rooms } = useMemo(
      () => roomsFor(machines, agents),
      [agents, machines]
    );

    const view = useMemo(
      () => fleetAgentsView({ machines }, machine),
      [machine, machines]
    );

    const accounts = useSame(
      useMemo(() => fleetAccounts(machines, now), [machines, now])
    );

    const shownMachine = view.machine;

    const filter = useMemo(
      () => ({ at, status, machine: shownMachine }) satisfies WorkFilter,
      [at, shownMachine, status]
    );

    const isWhole = isBare(filter) && query.trim() === "";

    const found = useMemo(
      () => (isWhole ? lines : workIn(lines, filter, query, kept)),
      [filter, isWhole, kept, lines, query]
    );

    const line = lineOf(lines, picked?.key ?? null);
    const pickedKey = line === null || picked === null ? null : picked.key;
    const current = pickedKey ?? kept.hand;

    const isShown = choice === "shown";
    const isLooking = isShown && isChoosing;
    const { hasFloor, ...world } = useWorldHere(isShown);

    const layout = layoutFor({
      isPhone,
      isShown,
      width,
      hasFloor: hasFloor || isLooking,
    });

    const isBeside = layout.kind === "beside";

    const onRow = useCallback(
      (key: string) => {
        pick(key, false);
      },
      [pick]
    );

    const onPiece = useCallback(
      (key: string) => {
        setShowsAll(true);
        pick(key, true);
      },
      [pick]
    );

    const isPickedOnFloor = picked?.isOnFloor === true;

    useRowInView({
      isBeside,
      isShown: lineOf(found, pickedKey) !== null,
      key: isPickedOnFloor ? (line?.piece.key ?? null) : null,
      list: holder,
      onHidden: () => {
        onSearch("");
        router.navigate({ kind: "agents", machine: null });
      },
    });

    const toggle = useCallback(() => {
      setIsChoosing(false);
      floorPreference.choose(choice === "shown" ? "hidden" : "shown");
    }, [choice, floorPreference]);

    usePageKeys((key) => {
      if (key === FACTORY_KEYS.floor) {
        return toggle;
      }

      return key === "escape" && picked !== null && !isLooking ? letGo : null;
    });

    const keepPlace = useWayBack(page, isLooking);

    const onLook = useCallback(() => {
      keepPlace();
      setIsChoosing((was) => !was);
    }, [keepPlace]);

    const onDone = useCallback(() => {
      setIsChoosing(false);
    }, []);

    const onAsk = useCallback(
      (target: Target | null) => {
        camera.go(target);
        setAsked(target);
      },
      [camera, setAsked]
    );

    const onWhole = useCallback(() => {
      letGo();
      router.navigate({ kind: "agents", machine: null });
    }, [letGo, router]);

    const waiting = useMemo(() => {
      const byKey = new Map(agents.map((agent) => [agent.key, agent]));

      return kept.queue.flatMap((key) => byKey.get(key) ?? []);
    }, [agents, kept.queue]);

    const inHand = waiting.find(({ key }) => key === kept.hand);

    const onAll = useCallback(() => {
      setShowsAll(true);
    }, []);

    const onHand = useCallback(
      (key: string) => {
        letGo();
        take(key);
      },
      [letGo, take]
    );

    const news = useMemo(
      () => ({ accounts, left, pieces, readAt, rooms }),
      [accounts, left, pieces, readAt, rooms]
    );

    const drawnLater = useDeferredValue(news);

    const floor = (
      <FloorPart
        {...drawnLater}
        {...world}
        current={current}
        filter={filter}
        hasBoard={hasBoard}
        isBeside={isBeside}
        isLooking={isLooking}
        isPhone={isPhone}
        isShown={isShown}
        key="floor"
        line={isBeside || isLooking ? null : line}
        lookId={lookId}
        now={now}
        onAll={onWhole}
        onAsk={isLooking ? onAsk : null}
        onLook={onLook}
        onPick={onPiece}
        onToggle={toggle}
        picked={pickedKey}
        tall={tall}
        visit={isLooking ? visit : null}
        width={layout.floor}
      />
    );

    const work = (
      <div key="work">
        <Unknown name={view.unknown} />
        <FactoryList
          all={lines}
          current={current}
          empty={view.empty}
          filter={filter}
          hasTabs={isPhone || !hasFloor}
          holder={holder}
          isWhole={isWhole}
          lines={found}
          now={now}
          onAll={onAll}
          onPick={onRow}
          onSearch={onSearch}
          picked={pickedKey}
          query={query}
          showsAll={showsAll}
        />
        <Silent view={view} />
      </div>
    );

    const needs = (
      <NeedsYou
        accounts={accounts}
        agents={waiting}
        hand={kept.hand}
        isSignedIn={isSignedIn}
        key="needs"
        machines={machines}
        now={now}
        onHand={onHand}
        quiet={quietText(agents)}
      />
    );

    const look = (
      <LookPanel
        asked={asked}
        camera={camera}
        id={lookId}
        key="look"
        machines={drawnLater.rooms}
        now={now}
        onDone={onDone}
        pieces={drawnLater.pieces}
      />
    );

    const parts = { floor, look, needs, work };

    return (
      <div
        className="factory"
        data-beside={isBeside ? "" : undefined}
        data-looking={isLooking ? "" : undefined}
        ref={page}
        style={{ gridTemplateColumns: layout.columns }}
      >
        <span aria-hidden="true" className="factory-gauge">
          <span ref={gauge} />
        </span>
        {partsIn(layout.kind, isLooking).map((part) => parts[part])}
        <AccountsPart
          accounts={accounts.filter(({ on }) =>
            view.machines.some(({ name }) =>
              on.some((place) => place.machine === name)
            )
          )}
          hand={inHand}
          machines={machines}
          maySignIn={maySignIn}
          shown={view.machines}
        />
      </div>
    );
  }
);

FactoryPage.displayName = "FactoryPage";
