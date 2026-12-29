import { memo } from "react";

import { hub } from "@/components/factory-hub";
import type { FleetAccount } from "@/lib/accounts";
import { accountSays } from "@/lib/factory";
import type { Piece, WorkFilter } from "@/lib/factory";
import { tanksWide } from "@/lib/floor";
import type { Ground } from "@/lib/floor";
import { STATION_LABEL } from "@/lib/stations";
import type { Station } from "@/lib/stations";

interface PlaceProps {
  accounts?: string;
  at?: Station;
  className?: string;
  count: number;
  height: number;
  isPressed: boolean;
  left: number;
  machine: string | null;
  more: number;
  name: string;
  paddingRight?: number;
  says?: string | null;
  top: number;
  width: number;
}

const Place = memo(
  ({
    accounts = "",
    at,
    className = "",
    count,
    isPressed,
    machine,
    more,
    name,
    says = null,
    ...style
  }: PlaceProps) => {
    const { hrefOf, PageLink } = hub();

    return (
      <PageLink
        aria-current={isPressed ? "true" : undefined}
        className={`factory-place ${className}`}
        data-room={machine ?? undefined}
        href={hrefOf(
          isPressed
            ? { kind: "agents", machine: null }
            : { at, machine, kind: "agents" }
        )}
        style={style}
      >
        <span className="factory-place-name">{name}</span>{" "}
        <span className="text-muted shrink-0 tabular-nums">{count}</span>
        {says === null ? null : <span className="factory-says">{says}</span>}
        {more === 0 ? null : (
          <span className="factory-more text-muted">{`+${more} more`}</span>
        )}
        {accounts === "" ? null : (
          <span className="sr-only">{`Accounts: ${accounts}`}</span>
        )}
      </PageLink>
    );
  }
);

Place.displayName = "Place";

const restSaid = (hasWork: boolean) =>
  hasWork ? "No agent is at work here." : "No agent runs here.";

interface PlacesProps {
  accounts: ReadonlyMap<string, readonly FleetAccount[]>;
  filter: WorkFilter;
  floor: Ground;
  k: number;
  pieces: readonly Piece[];
  /** Why the hub hears of no agent on a machine, by its name, where it does not. */
  quiet: Readonly<Record<string, string | null>>;
}

/** The rooms and the stations by name, each a link that shows its work in the list, and the way back. */
export const Places = memo(
  ({ accounts, filter, floor, k, pieces, quiet }: PlacesProps) => {
    const { bench, rack, rooms } = floor;
    const isBare = filter.status === null;

    const standProps = (id: Station) => ({
      at: id,
      count: pieces.filter(({ at }) => at === id).length,
      isPressed: isBare && filter.machine === null && filter.at === id,
      machine: null,
      name: STATION_LABEL[id],
    });

    return (
      <nav aria-label="Places on the floor">
        {rack === null ? null : (
          <Place
            {...standProps("board")}
            height={(rack.y + 4) * k - 4}
            left={rack.x * k}
            more={rack.more}
            top={4}
            width={rack.w * k}
          />
        )}
        {rooms.map(({ h, machine, more, tables, w, x, y }) => {
          const own = pieces.filter((piece) => piece.machine === machine);
          const tanks = accounts.get(machine) ?? [];

          return (
            <Place
              accounts={tanks
                .map((each) => `${each.account.name} ${accountSays(each)}`)
                .join(", ")}
              className="factory-room"
              count={own.filter(({ at }) => at === "agent").length}
              height={h * k}
              isPressed={
                isBare && filter.at === null && filter.machine === machine
              }
              key={machine}
              left={x * k}
              machine={machine}
              more={more}
              name={machine}
              paddingRight={tanksWide(w, tanks.length) * k}
              says={
                tables.length > 0
                  ? null
                  : (quiet[machine] ?? restSaid(own.length > 0))
              }
              top={y * k}
              width={w * k}
            />
          );
        })}
        {bench.stands.map(({ id, more, w, x }) => (
          <Place
            className="factory-stand"
            key={id}
            {...standProps(id)}
            height={84 * k}
            left={x * k}
            more={more}
            top={(bench.y - 50) * k}
            width={(w - 6) * k}
          />
        ))}
      </nav>
    );
  }
);

Places.displayName = "Places";
