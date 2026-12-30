import { memo, useCallback, useMemo, useRef, useState } from "react";
import type { CSSProperties } from "react";

import { PlaceGlyph } from "@/components/factory-glyphs";
import { hub } from "@/components/factory-hub";
import { quietSaid } from "@/components/factory-quiet";
import { FloorTools, useFloorChoices } from "@/components/factory-tools";
import { useFullScreen } from "@/components/use-full-screen";
import { useLit } from "@/components/use-lit";
import { useLook } from "@/components/use-look";
import { useSame } from "@/components/use-same";
import { useWorld } from "@/components/use-world";
import type { OpenIn } from "@/components/use-world";
import type { WorldCode } from "@/components/world-parts";
import { accountsOn } from "@/lib/accounts";
import type { FleetAccount } from "@/lib/accounts";
import { needsYou } from "@/lib/agents";
import { accountSays, pieceState, pieceTitle } from "@/lib/factory";
import type { Piece, WorkFilter } from "@/lib/factory";
import { choicesOf } from "@/lib/factory-look";
import { MACHINE, piecesAt, placeIn, placesOn } from "@/lib/factory-places";
import type { FloorPlace } from "@/lib/factory-places";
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
        <span className="truncate">{name}</span>{" "}
        <span className="text-muted shrink-0 tabular-nums">{count}</span>{" "}
        {needs === 0 ? null : (
          <span className="factory-asks tabular-nums">
            {needs}
            <span className="sr-only"> waiting or failed</span>
          </span>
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

  const target = useSame(visit ?? targetOf(byKey.get(picked ?? ""), filter));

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
    { choices, lit, marked, outlined, pieces, readAt, scene, target },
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
        filter={filter}
        hasBoard={hasBoard}
        machines={machines}
        now={now}
        onAsk={onAsk}
        onPoint={setPointed}
        over={outlined}
        pieces={pieces}
      />
      <Tag piece={byKey.get(tagged ?? "")} />
      {isFull ? (
        <button className="factory-out text-xs" onClick={toggle} type="button">
          Leave full screen
        </button>
      ) : (
        <FloorTools
          canFill={canFill}
          isStill={lit.isStill && !lit.glides}
          onFill={toggle}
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
