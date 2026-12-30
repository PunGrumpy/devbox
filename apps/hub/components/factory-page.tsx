import "./factory.css";
import {
  memo,
  useCallback,
  useDeferredValue,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import { FactoryBar } from "@/components/factory-bar";
import { NeedsYou } from "@/components/factory-card";
import type { IsSignedIn } from "@/components/factory-card";
import { hub } from "@/components/factory-hub";
import { FactoryList } from "@/components/factory-list";
import { LookPanel } from "@/components/factory-look";
import { AccountsPart, Silent, Unknown } from "@/components/factory-parts";
import { FloorPart, NoFloor } from "@/components/factory-side";
import { useRowFocus } from "@/components/row-focus";
import {
  isLineOf,
  nearOf,
  useFactoryView,
} from "@/components/use-factory-view";
import { useLooking } from "@/components/use-looking";
import { useMeasured } from "@/components/use-measured";
import { usePageKeys } from "@/components/use-page-keys";
import {
  useNearPlace,
  useRowInView,
  useWayBack,
} from "@/components/use-page-moves";
import { useWorldHere } from "@/components/world-parts";
import type { AgentStatus, FleetAgent } from "@/lib/agents";
import { countText } from "@/lib/count";
import { placesOn } from "@/lib/factory-places";
import type { Machine } from "@/lib/machines";
import type { Station } from "@/lib/stations";
import type { Target } from "@/world/engine/sight";

const BESIDE = 880;

const counted = (count: number, one: string) =>
  count === 1 ? `1 ${one}` : `${countText(count)} ${one}s`;

const allSaid = (agents: readonly FleetAgent[]) =>
  agents.length === 0
    ? "No agents"
    : `${counted(agents.length, "agent")} on ${counted(
        new Set(agents.map(({ machine }) => machine)).size,
        "machine"
      )}`;

const quietText = (agents: readonly FleetAgent[]) => {
  const working = agents.filter(({ status }) => status === "working").length;

  if (working === 0) {
    return "No agent is at work.";
  }

  return working === 1
    ? "1 agent is at work."
    : `${working} agents are at work.`;
};

const ORDERS = {
  beside: ["needs", "work", "accounts", "floor"],
  under: ["needs", "floor", "work", "accounts"],
} as const;

const partsIn = (
  kind: keyof typeof ORDERS,
  { isLooking, isNear }: { isLooking: boolean; isNear: boolean }
) => {
  if (isLooking) {
    return kind === "beside"
      ? (["look", "floor"] as const)
      : (["floor", "look"] as const);
  }

  return ORDERS[kind].filter(
    (part) => !isNear || part === "floor" || part === "work"
  );
};

const toggleFloor = () => {
  const { floorPreference } = hub();

  floorPreference.choose(
    floorPreference.get() === "shown" ? "hidden" : "shown"
  );
};

const useFloorShown = () => {
  const { floorPreference } = hub();

  return (
    useSyncExternalStore(
      floorPreference.subscribe,
      floorPreference.get,
      floorPreference.getServer
    ) === "shown"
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
 * The Factory page: the fleet at work as a floor that fills the page, and in a panel at its right the one
 * agent that needs a person, with the act that settles it, then all the work there is and the accounts.
 * The floor stays while the page scrolls the panel. A place on the floor is an address of its own, where
 * the floor shows it from near and the panel has what is there and nothing else. Picking a row shows its
 * piece on the floor, and picking a piece shows its row. Where the page has no room for both, the card
 * comes first, then the floor, then the work. Where the floor is hidden or cannot be drawn, the list has
 * the whole width.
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
    const { FACTORY_KEYS, router } = hub();
    const [showsAll, setShowsAll] = useState(false);
    const [isChoosing, setIsChoosing] = useState(false);

    const gauge = useRef<HTMLSpanElement>(null);
    const page = useRef<HTMLDivElement>(null);
    const holder = useRowFocus<HTMLDivElement>();
    const lookId = useId();
    const { asked, camera, setAsked, visit } = useLooking();
    const width = useMeasured(gauge);

    const isShown = useFloorShown();

    const {
      accounts,
      agents,
      current,
      filter,
      found,
      hasBoard,
      isWhole,
      kept,
      left,
      letGo,
      line,
      lines,
      pick,
      picked,
      pickedKey,
      pieces,
      place,
      rooms,
      take,
      view,
      waiting,
    } = useFactoryView(machines, { at, machine, now, query, status });

    const isLooking = isShown && isChoosing;
    const { hasFloor, onAgain, trouble, ...world } = useWorldHere(isShown);
    const isBeside = (hasFloor || isLooking) && width >= BESIDE;
    const kind = isBeside ? "beside" : "under";

    const near = useMemo(
      () => nearOf(place, hasFloor ? line : null, pieces),
      [hasFloor, line, pieces, place]
    );

    useNearPlace(page, place?.id ?? null, isBeside);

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
      isShown: isLineOf(found, pickedKey),
      key: isPickedOnFloor ? (line?.piece.key ?? null) : null,
      list: holder,
      onHidden: () => {
        onSearch("");
        router.navigate({ kind: "agents", machine: null });
      },
    });

    const toggle = useCallback(() => {
      setIsChoosing(false);
      toggleFloor();
    }, []);

    const onWhole = useCallback(() => {
      router.navigate({ kind: "agents", machine: null });
    }, [router]);

    const goBack = () => {
      if (picked !== null) {
        return letGo;
      }

      return place === null ? null : onWhole;
    };

    usePageKeys((key) => {
      if (key === FACTORY_KEYS.floor) {
        return toggle;
      }

      return key === "escape" && !isLooking ? goBack() : null;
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
      () => ({ accounts, pieces, readAt, machines: rooms }),
      [accounts, pieces, readAt, rooms]
    );

    const drawnLater = useDeferredValue(news);
    const places = useMemo(() => placesOn(rooms, hasBoard), [hasBoard, rooms]);

    const floor = hasFloor ? (
      <FloorPart
        {...drawnLater}
        {...world}
        current={current}
        filter={filter}
        hasBoard={hasBoard}
        key="floor"
        line={isBeside || isLooking ? null : line}
        now={now}
        onAsk={isLooking ? onAsk : null}
        onPick={onPiece}
        picked={pickedKey}
        visit={isLooking ? visit : null}
      />
    ) : null;

    const work = (
      <div key="work">
        <Unknown name={view.unknown} />
        <FactoryList
          all={lines}
          current={current}
          empty={view.empty}
          filter={filter}
          hasTabs={!hasFloor}
          holder={holder}
          isNear={place !== null}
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
        <Silent left={hasFloor && place === null ? left : 0} view={view} />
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
        machines={drawnLater.machines}
        now={now}
        onDone={onDone}
        pieces={drawnLater.pieces}
      />
    );

    const standing = (
      <AccountsPart
        accounts={accounts.filter(({ on }) =>
          view.machines.some(({ name }) =>
            on.some((each) => each.machine === name)
          )
        )}
        hand={inHand}
        key="accounts"
        machines={machines}
        maySignIn={maySignIn}
        shown={view.machines}
      />
    );

    const parts = { accounts: standing, floor, look, needs, work };

    return (
      <div
        className="factory"
        data-beside={isBeside ? "" : undefined}
        data-looking={isLooking ? "" : undefined}
        ref={page}
      >
        <FactoryBar
          canDraw={trouble !== "undrawn"}
          isLooking={isLooking}
          isShown={isShown}
          lookId={lookId}
          near={near}
          onLetGo={letGo}
          onLook={onLook}
          onToggle={toggle}
          places={places}
          said={allSaid(agents)}
        />
        <span aria-hidden="true" className="factory-gauge" ref={gauge} />
        <NoFloor onAgain={onAgain} trouble={trouble} />
        {partsIn(kind, { isLooking, isNear: place !== null }).map(
          (part) => parts[part]
        )}
      </div>
    );
  }
);

FactoryPage.displayName = "FactoryPage";
