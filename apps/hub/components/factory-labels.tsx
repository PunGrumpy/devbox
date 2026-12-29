import { memo, useEffect, useState } from "react";
import type { RefObject } from "react";

import { hub } from "@/components/factory-hub";
import type { FleetAccount } from "@/lib/accounts";
import { accountSays, pieceTitle } from "@/lib/factory";
import type { Piece } from "@/lib/factory";
import { HEAD, SHEET } from "@/lib/floor";
import type { Floor } from "@/lib/floor";

interface PointedProps {
  accounts: ReadonlyMap<string, readonly FleetAccount[]>;
  current: string | null;
  floor: Floor;
  holder: RefObject<HTMLElement | null>;
  k: number;
  pieces: ReadonlyMap<string, Piece>;
}

type Pointed =
  | { readonly key: string; readonly kind: "piece" }
  | { readonly kind: "room"; readonly machine: string };

const pointedAt = (target: EventTarget | null) => {
  const on =
    target instanceof Element
      ? target.closest<HTMLElement>("[data-piece], [data-room]")
      : null;

  if (on === null) {
    return null;
  }

  const { piece, room } = on.dataset;

  if (piece !== undefined) {
    return { key: piece, kind: "piece" } satisfies Pointed;
  }

  return room === undefined
    ? null
    : ({ kind: "room", machine: room } satisfies Pointed);
};

const usePointed = (holder: RefObject<HTMLElement | null>) => {
  const [pointed, setPointed] = useState<Pointed | null>(null);

  useEffect(() => {
    const box = holder.current;
    const listening = new AbortController();
    const { signal } = listening;

    const onOver = ({ target }: Event) => {
      setPointed(pointedAt(target));
    };

    const onFocus = ({ target }: Event) => {
      if (target instanceof Element && target.matches(":focus-visible")) {
        setPointed(pointedAt(target));
      }
    };

    const onLeave = () => {
      setPointed(null);
    };

    box?.addEventListener("pointerover", onOver, { signal });
    box?.addEventListener("pointerleave", onLeave, { signal });
    box?.addEventListener("focusin", onFocus, { signal });
    box?.addEventListener("focusout", onLeave, { signal });

    return () => {
      listening.abort();
    };
  }, [holder]);

  return pointed;
};

const PieceLabel = ({
  floor,
  k,
  piece,
}: Pick<PointedProps, "floor" | "k"> & { piece: Piece }) => {
  const { HostMark } = hub();
  const spot = floor.spots.find(({ key }) => key === piece.key);

  if (spot === undefined) {
    return null;
  }

  const isOnBench = floor.bench.stands.some(({ id }) => id === spot.place);
  const top = isOnBench ? floor.bench.y + 26 : spot.y + SHEET.h + 5;
  const isRight = spot.x > floor.w / 2;

  return (
    <span
      className="factory-label"
      data-stays
      style={{
        top: top * k,
        ...(isRight
          ? { right: (floor.w - spot.x - SHEET.w - 6) * k }
          : { left: (spot.x - 6) * k }),
      }}
    >
      <HostMark host={piece.kind === "agent" ? piece.agent.host : "board"} />
      <span className="truncate">{pieceTitle(piece)}</span>
    </span>
  );
};

const RoomLabel = ({
  accounts,
  floor: { rooms, w: wide },
  k,
  machine,
}: Pick<PointedProps, "accounts" | "floor" | "k"> & { machine: string }) => {
  const room = rooms.find((each) => each.machine === machine);
  const own = accounts.get(machine) ?? [];

  return room === undefined || own.length === 0 ? null : (
    <span
      className="factory-label factory-label-room"
      style={{
        right: (wide - room.x - room.w + 6) * k,
        top: (room.y + HEAD - 6) * k,
      }}
    >
      {own.map((account) => (
        <span className="flex justify-between gap-4" key={account.key}>
          <span className="truncate">{account.account.name}</span>
          <span className="shrink-0 tabular-nums">{accountSays(account)}</span>
        </span>
      ))}
    </span>
  );
};

/** The name over the piece in hand, or over what the pointer or the keyboard is on. */
export const Labels = memo(
  ({ accounts, current, floor, holder, k, pieces }: PointedProps) => {
    const pointed = usePointed(holder);

    const piece = pieces.get(
      pointed?.kind === "piece" ? pointed.key : (current ?? "")
    );

    return (
      <span aria-hidden="true">
        {piece === undefined ? null : (
          <PieceLabel floor={floor} k={k} piece={piece} />
        )}
        {pointed?.kind === "room" ? (
          <RoomLabel
            accounts={accounts}
            floor={floor}
            k={k}
            machine={pointed.machine}
          />
        ) : null}
      </span>
    );
  }
);

Labels.displayName = "Labels";
