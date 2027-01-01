import { memo, useCallback, useMemo, useRef, useState } from "react";
import type { CSSProperties } from "react";

import { PlaceGlyph } from "@/components/factory-glyphs";
import { hub } from "@/components/factory-hub";
import { quietSaid } from "@/components/factory-quiet";
import { FloorTools, useFloorChoices } from "@/components/factory-tools";
import { useFullScreen } from "@/components/use-full-screen";
import { useLit } from "@/components/use-lit";
import { useLook } from "@/components/use-look";
import { usePageKeys } from "@/components/use-page-keys";
import { useSame } from "@/components/use-same";
import { useTour } from "@/components/use-tour";
import { useWorld } from "@/components/use-world";
import type { OpenIn } from "@/components/use-world";
import type { WorldCode } from "@/components/world-parts";
import { accountsOn } from "@/lib/accounts";
import type { FleetAccount } from "@/lib/accounts";
import { needsYou } from "@/lib/agents";
import { accountSays, pieceState, pieceTitle } from "@/lib/factory";
import type { Piece, WorkFilter } from "@/lib/factory";
import { choicesOf } from "@/lib/factory-look";
import {
  MACHINE,
  piecesAt,
  placeIn,
  placesOn,
  tourOf,
} from "@/lib/factory-places";
import type { FloorPlace, TourStop } from "@/lib/factory-places";
import type { Machine } from "@/lib/machines";
import type { Target } from "@/world/engine/sight";
import { sceneOf } from "@/world/scene";

interface Named extends FloorPlace {
  readonly accounts: string;
  readonly count: number;
  readonly isSpare: boolean;
  readonly needs: number;
  readonly says: string | null;
}

const LONGEST_READ = 24;

interface Known {
  readonly accounts: readonly FleetAccount[];
  readonly machines: readonly Machine[];
  readonly now: number;
  readonly pieces: readonly Piece[];
}

const named = (
  place: FloorPlace,
  { accounts, machines, now, pieces }: Known
) => {
  const own = piecesAt(place, pieces);
  const machine = machines.find(({ name }) => name === place.machine);

  if (machine === undefined) {
    return {
      ...place,
      accounts: "",
      count: own.length,
      isSpare: false,
      needs: 0,
      says: null,
    } satisfies Named;
  }

  const { name } = machine;

  const needs = own.filter(
    (piece) => piece.kind === "agent" && needsYou(piece.agent)
  ).length;

  const standing = accountsOn(accounts, name).map(
    (each) => `${each.account.name} ${accountSays(each)}`
  );

  return {
    ...place,
    needs,
    accounts: standing.join(", "),
    count: own.length,
    isSpare: needs === 0 && name.length <= LONGEST_READ,
    says: quietSaid(machine, now),
  } satisfies Named;
};

type OnAsk = ((target: Target | null) => void) | null;

interface NameProps extends Named {
  isOver: boolean;
  isPressed: boolean;
  onAsk: OnAsk;
  onPoint: (id: string | null) => void;
}

const isPlainClick = ({
  altKey,
  button,
  ctrlKey,
  metaKey,
  shiftKey,
}: MouseEvent) =>
  button === 0 && ![altKey, ctrlKey, metaKey, shiftKey].includes(true);

const Name = memo(
  ({
    accounts,
    at,
    count,
    id,
    isOver,
    isPressed,
    isSpare,
    machine,
    name,
    needs,
    onAsk,
    onPoint,
    says,
  }: NameProps) => {
    const { hrefOf, PageLink } = hub();

    const letGo = () => {
      onPoint(null);
    };

    return (
      <PageLink
        aria-current={isPressed ? "true" : undefined}
        className="factory-name text-xs"
        data-calls={needs > 0 ? "" : undefined}
        data-here={isPressed ? "" : undefined}
        data-over={isOver ? "" : undefined}
        data-place={id}
        data-room={machine ?? undefined}
        data-spare={isSpare ? "" : undefined}
        href={hrefOf(
          isPressed
            ? { kind: "agents", machine: null }
            : { machine, at: at ?? undefined, kind: "agents" }
        )}
        onClick={(event) => {
          if (onAsk !== null && isPlainClick(event.nativeEvent)) {
            event.preventDefault();
            onAsk({ id, kind: "place" });
          }
        }}
        onBlur={letGo}
        onFocus={({ currentTarget }) => {
          onPoint(currentTarget.matches(":focus-visible") ? id : null);
        }}
        onPointerEnter={() => {
          onPoint(id);
        }}
        onPointerLeave={letGo}
      >
        <PlaceGlyph at={at} />
        <span className="truncate">{name}</span>
        <span className="sr-only">, </span>
        <span className="text-muted shrink-0 tabular-nums">
          {count}
          <span className="sr-only">
            {count === 1 ? " piece of work" : " pieces of work"}
          </span>
        </span>
        {needs === 0 ? null : (
          <>
            <span className="sr-only">, </span>
            <span className="factory-asks tabular-nums">
              {needs}
              <span className="sr-only"> waiting or failed</span>
            </span>
          </>
        )}{" "}
        {says === null ? null : <span className="factory-aside">{says}</span>}{" "}
        {accounts === "" ? null : (
          <span className="sr-only">{`Accounts: ${accounts}`}</span>
        )}
      </PageLink>
    );
  }
);

Name.displayName = "Name";

interface NamesProps extends Known {
  filter: WorkFilter;
  hasBoard: boolean;
  onAsk: OnAsk;
  onPoint: (id: string | null) => void;
  over: string | null;
}

const Names = memo(
  ({
    accounts,
    filter,
    hasBoard,
    machines,
    now,
    onAsk,
    onPoint,
    over,
    pieces,
  }: NamesProps) => {
    const pressed = placeIn(filter)?.id ?? null;

    const names = placesOn(machines, hasBoard).map((place) =>
      named(place, { accounts, machines, now, pieces })
    );

    return (
      <>
        <svg aria-hidden="true" className="factory-strings">
          <polygon />
          {names.map(({ id }) => (
            <g key={id}>
              <line data-line={id} />
              <circle data-dot={id} r={2.5} />
            </g>
          ))}
        </svg>
        <nav aria-label="Places on the floor">
          {names.map((name) => (
            <Name
              {...name}
              isOver={name.id === over}
              isPressed={name.id === pressed}
              key={name.id}
              onAsk={onAsk}
              onPoint={onPoint}
            />
          ))}
        </nav>
      </>
    );
  }
);

Names.displayName = "Names";

const Tag = ({ piece }: { piece: Piece | undefined }) => (
  <p
    aria-hidden="true"
    className="factory-tag text-xs"
    data-head={piece?.key ?? ""}
  >
    {piece === undefined ? null : (
      <span>
        <span className="truncate">{pieceTitle(piece)}</span>{" "}
        <span className="shrink-0">{pieceState(piece)}</span>
      </span>
    )}
  </p>
);

const targetOf = (picked: Piece | undefined, filter: WorkFilter) => {
  if (picked?.kind === "agent") {
    return { key: picked.key, kind: "folk" } satisfies Target;
  }

  const id = picked === undefined ? placeIn(filter)?.id : picked.at;

  return id === undefined ? null : ({ id, kind: "place" } satisfies Target);
};

const Told = ({ says }: { says: string | null }) =>
  says === null ? null : (
    <p className="factory-told text-xs" key={says}>
      {says}
    </p>
  );

const useFloorTour = ({
  filter,
  hasBoard,
  machines,
  pieces,
}: Pick<FactoryWorldProps, "filter" | "hasBoard" | "machines" | "pieces">) => {
  const { FACTORY_KEYS, router } = hub();

  const stops = useMemo(
    () => tourOf(placesOn(machines, hasBoard), pieces),
    [hasBoard, machines, pieces]
  );

  const here = placeIn(filter)?.id;
  const [left, setLeft] = useState<{ at: TourStop; was?: string } | null>(null);

  if (left !== null && left.was !== here) {
    setLeft(null);
  }

  const tour = useTour({
    stops,
    from: stops.find(({ id }) => id === here),
    key: FACTORY_KEYS.tour,
    onEnd: (stop) => {
      const { at, machine } = stop;

      setLeft(stop.id === here ? null : { at: stop, was: here });
      router.navigate({ machine, at: at ?? undefined, kind: "agents" });
    },
  });

  usePageKeys((key) => (key === FACTORY_KEYS.tour ? tour.toggle : null));

  const stop = tour.stop ?? left?.at;

  return {
    isTouring: tour.stop !== null,
    says: tour.stop?.says ?? null,
    seen:
      stop === undefined
        ? filter
        : { at: stop.at, machine: stop.machine, status: null },
    toggle: tour.toggle,
    visit:
      stop === undefined
        ? null
        : ({ id: stop.id, kind: "place" } satisfies Target),
  };
};

interface FactoryWorldProps {
  accounts: readonly FleetAccount[];
  /** The piece the card is about, or the one a person picked. */
  current: string | null;
  filter: WorkFilter;
  hasBoard: boolean;
  isReady: boolean;
  /** The machines that get a room. */
  machines: readonly Machine[];
  now: number;
  /** Takes what is pressed here while the look is chosen, in the place of `onPick`. */
  onAsk: OnAsk;
  /** The world cannot be drawn here. */
  onFail: () => void;
  onPick: (key: string) => void;
  /** The world has its first picture. */
  onReady: () => void;
  open: OpenIn;
  picked: string | null;
  /** All the work there is, in the order of the list. */
  pieces: readonly Piece[];
  /** When the report this draws was made. */
  readAt: string;
  /** Where the camera goes while a person changes something there, before all else. */
  visit: Target | null;
}

const FactoryWorld = ({
  accounts,
  current,
  filter,
  hasBoard,
  isReady,
  machines,
  now,
  onAsk,
  onFail,
  onPick,
  onReady,
  open,
  picked,
  pieces,
  readAt,
  visit,
}: FactoryWorldProps) => {
  const { router } = hub();
  const holder = useRef<HTMLDivElement>(null);
  const [over, setOver] = useState<Target | null>(null);
  const [pointed, setPointed] = useState<string | null>(null);
  const { hasLabels, isPaused } = useFloorChoices();
  const { canFill, isFull, toggle } = useFullScreen(holder);
  const look = useLook();
  const lit = useLit(look, now, isPaused);
  const choices = useSame(choicesOf(look));

  const byKey = useMemo(
    () => new Map(pieces.map((piece) => [piece.key, piece])),
    [pieces]
  );

  const scene = useSame(
    useMemo(
      () => sceneOf({ accounts, hasBoard, machines, pieces }),
      [accounts, hasBoard, machines, pieces]
    )
  );

  const marked = useMemo(
    () => new Set(current === null ? [] : [current]),
    [current]
  );

  const tour = useFloorTour({ filter, hasBoard, machines, pieces });

  const target = useSame(
    tour.visit ?? visit ?? targetOf(byKey.get(picked ?? ""), filter)
  );

  const goTo = useCallback(
    (next: Target | null) => {
      if (onAsk !== null) {
        onAsk(next);
      } else if (next?.kind === "folk") {
        onPick(next.key);
      } else if (next !== null) {
        const machine = next.id.startsWith(MACHINE)
          ? next.id.slice(MACHINE.length)
          : null;

        const at = (["board", "merged", "pull-request"] as const).find(
          (station) => station === next.id
        );

        router.navigate({ at, machine, kind: "agents" });
      }
    },
    [onAsk, onPick, router]
  );

  const outlined = pointed ?? (over?.kind === "place" ? over.id : null);

  useWorld(
    holder,
    open,
    {
      choices,
      lit,
      marked,
      outlined,
      pieces,
      readAt,
      scene,
      target,
      isTouring: tour.isTouring,
    },
    {
      onFail,
      onReady,
      onOver: setOver,
      onPick: goTo,
    }
  );

  const tagged = over?.kind === "folk" ? over.key : picked;

  const style = {
    colorScheme: lit.isNight ? "dark" : "light",
  } satisfies CSSProperties;

  return (
    <div
      className="factory-world"
      data-bare={hasLabels || isFull ? undefined : ""}
      data-full={isFull ? "" : undefined}
      data-ready={isReady ? "" : undefined}
      ref={holder}
      style={style}
    >
      <Names
        accounts={accounts}
        filter={tour.seen}
        hasBoard={hasBoard}
        machines={machines}
        now={now}
        onAsk={onAsk}
        onPoint={setPointed}
        over={outlined}
        pieces={pieces}
      />
      <Tag piece={byKey.get(tagged ?? "")} />
      <Told says={tour.says} />
      {isFull ? (
        <button
          className="factory-out text-xs"
          data-fills=""
          onClick={toggle}
          type="button"
        >
          Leave full screen
        </button>
      ) : (
        <FloorTools
          canFill={canFill}
          isStill={lit.isStill && !lit.glides}
          isTouring={tour.isTouring}
          onFill={toggle}
          onTour={onAsk === null ? tour.toggle : null}
        />
      )}
    </div>
  );
};

interface WorldPlaceProps extends Omit<
  FactoryWorldProps,
  "isReady" | "onReady" | "open"
> {
  code: WorldCode;
}

/**
 * The fleet at work in a small world, once the code of that is here. Every agent is somebody in it, and
 * a place has its name over it, a link that shows its work in the list. The canvas says nothing to a
 * screen reader and takes no focus, since the list beside it has every piece and what it stands at.
 */
export const WorldPlace = ({ code, ...props }: WorldPlaceProps) => {
  const [isReady, setIsReady] = useState(false);
  const isHere = code.kind === "there";

  if (isReady && !isHere) {
    setIsReady(false);
  }

  const onReady = useCallback(() => {
    setIsReady(true);
  }, []);

  return (
    <div className="factory-place">
      {isHere ? (
        <FactoryWorld
          {...props}
          isReady={isReady}
          onReady={onReady}
          open={code.part.open}
        />
      ) : (
        <div className="factory-world" />
      )}
      {isReady ? null : (
        <output className="factory-opening text-muted text-xs">
          Setting up…
        </output>
      )}
    </div>
  );
};
