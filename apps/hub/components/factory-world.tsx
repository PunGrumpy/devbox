import { memo, useCallback, useMemo, useRef, useState } from "react";
import type { CSSProperties } from "react";

import { hub } from "@/components/factory-hub";
import { quietSaid } from "@/components/factory-quiet";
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
import type { Machine } from "@/lib/machines";
import { STATION_LABEL } from "@/lib/stations";
import type { Station } from "@/lib/stations";
import type { Target } from "@/world/engine/sight";
import { sceneOf } from "@/world/scene";

const MACHINE = "machine:";

interface Named {
  readonly accounts: string;
  readonly at: Station | null;
  readonly count: number;
  readonly id: string;
  readonly isSpare: boolean;
  readonly machine: string | null;
  readonly name: string;
  readonly needs: number;
  readonly says: string | null;
}

const LONGEST_READ = 24;

const machineNamed = (
  machine: Machine,
  pieces: readonly Piece[],
  { accounts, now }: { accounts: readonly FleetAccount[]; now: number }
) => {
  const { name } = machine;

  const own = pieces.filter(
    (piece) => piece.machine === name && piece.at === "agent"
  );

  const needs = own.filter(
    (piece) => piece.kind === "agent" && needsYou(piece.agent)
  ).length;

  const standing = accountsOn(accounts, name).map(
    (each) => `${each.account.name} ${accountSays(each)}`
  );

  return {
    name,
    needs,
    accounts: standing.join(", "),
    at: null,
    count: own.length,
    id: `${MACHINE}${name}`,
    isSpare: needs === 0 && name.length <= LONGEST_READ,
    machine: name,
    says: quietSaid(machine, now),
  } satisfies Named;
};

const stationNamed = (at: Station, pieces: readonly Piece[]) =>
  ({
    at,
    accounts: "",
    count: pieces.filter((piece) => piece.at === at).length,
    id: at,
    isSpare: false,
    machine: null,
    name: STATION_LABEL[at],
    needs: 0,
    says: null,
  }) satisfies Named;

type OnAsk = ((target: Target | null) => void) | null;

interface NameProps extends Named {
  isOver: boolean;
  isPressed: boolean;
  onAsk: OnAsk;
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
    says,
  }: NameProps) => {
    const { hrefOf, PageLink } = hub();

    return (
      <PageLink
        aria-current={isPressed ? "true" : undefined}
        className="factory-name text-xs"
        data-calls={needs > 0 ? "" : undefined}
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
      >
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

interface NamesProps {
  accounts: readonly FleetAccount[];
  filter: WorkFilter;
  hasBoard: boolean;
  machines: readonly Machine[];
  now: number;
  onAsk: OnAsk;
  over: string | null;
  pieces: readonly Piece[];
}

const placeOf = ({ at, machine, status }: WorkFilter) => {
  if (status !== null) {
    return null;
  }

  return machine === null ? at : `${MACHINE}${machine}`;
};

const Names = memo(
  ({
    accounts,
    filter,
    hasBoard,
    machines,
    now,
    onAsk,
    over,
    pieces,
  }: NamesProps) => {
    const pressed = placeOf(filter);

    const names = [
      ...machines.map((machine) =>
        machineNamed(machine, pieces, { accounts, now })
      ),
      ...(hasBoard ? [stationNamed("board", pieces)] : []),
      stationNamed("pull-request", pieces),
      stationNamed("merged", pieces),
    ];

    return (
      <>
        <svg aria-hidden="true" className="factory-strings">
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

  const id = picked === undefined ? placeOf(filter) : picked.at;

  return id === null ? null : ({ id, kind: "place" } satisfies Target);
};

interface FactoryWorldProps {
  accounts: readonly FleetAccount[];
  /** The piece the card is about, or the one a person picked. */
  current: string | null;
  filter: WorkFilter;
  hasBoard: boolean;
  /** How high it is drawn. */
  height: number;
  isReady: boolean;
  /** The machines that get a room. */
  machines: readonly Machine[];
  now: number;
  /** Goes back to all of the work. */
  onAll: () => void;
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
  height,
  isReady,
  machines,
  now,
  onAll,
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
  const { router, SMALL_ACTION } = hub();
  const holder = useRef<HTMLDivElement>(null);
  const [over, setOver] = useState<Target | null>(null);
  const look = useLook();
  const lit = useLit(look, now);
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

  useWorld(
    holder,
    open,
    { choices, lit, marked, pieces, readAt, scene, target },
    {
      onFail,
      onReady,
      onOver: setOver,
      onPick: goTo,
    }
  );

  const onWhole = () => {
    const machine = byKey.get(picked ?? "")?.machine;
    const id = target?.kind === "place" ? target.id : `${MACHINE}${machine}`;

    const links =
      holder.current?.querySelectorAll<HTMLElement>("[data-place]") ?? [];

    [...links]
      .find(({ dataset }) => dataset.place === id)
      ?.focus({ preventScroll: true });
    onAll();
  };

  const tagged = over?.kind === "folk" ? over.key : picked;

  const style = {
    colorScheme: lit.isNight ? "dark" : "light",
    height,
  } satisfies CSSProperties;

  return (
    <div
      className="factory-world"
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
        over={over?.kind === "place" ? over.id : null}
        pieces={pieces}
      />
      <Tag piece={byKey.get(tagged ?? "")} />
      {target === null || visit !== null ? null : (
        <span className="factory-back rounded-full">
          <button className={SMALL_ACTION} onClick={onWhole} type="button">
            See all
          </button>
        </span>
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
        <div className="factory-world" style={{ height: props.height }} />
      )}
      {isReady ? null : (
        <output className="factory-opening text-muted text-xs">
          Setting up…
        </output>
      )}
    </div>
  );
};
