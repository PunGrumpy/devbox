import { memo } from "react";

import { DrawnMark } from "@/components/factory-marks";
import type { FleetAccount } from "@/lib/accounts";
import { roomLeft } from "@/lib/factory";
import { HEAD, PAD, SEAT, TABLE_TOP, TANK, tanksIn, TRUNK } from "@/lib/floor";
import type { Ground, Room, Stand } from "@/lib/floor";
import type { Station } from "@/lib/stations";

const NEARLY_USED = 10;

const Tank = ({
  account,
  x,
  y,
}: {
  account: FleetAccount;
  x: number;
  y: number;
}) => {
  const left = account.standing === "signed-out" ? null : roomLeft(account);
  const h = left === null ? 0 : Math.max(1.5, (left / 100) * (TANK.h - 1));

  return (
    <>
      <rect
        className="factory-tank"
        data-out={account.standing === "signed-out" ? "" : undefined}
        height={TANK.h}
        rx="1.5"
        width={TANK.w}
        x={x}
        y={y}
      />
      {left === null ? null : (
        <rect
          className={left <= NEARLY_USED ? "factory-alarm" : "factory-fill"}
          height={h}
          rx="1"
          width={TANK.w - 1.5}
          x={x + 0.75}
          y={y + TANK.h - 0.75 - h}
        />
      )}
    </>
  );
};

interface RoomDrawingProps {
  accounts: readonly FleetAccount[];
  isOff: boolean;
  room: Room;
}

const saysTheSame = (had: RoomDrawingProps, next: RoomDrawingProps) =>
  JSON.stringify(had) === JSON.stringify(next);

const RoomDrawing = memo(
  ({
    accounts,
    isOff,
    room: { aisle, h, port, shelves, tables, w, x, y },
  }: RoomDrawingProps) => {
    const foot = y + h;
    const tanks = accounts.slice(0, tanksIn(w));

    return (
      <g data-off={isOff ? "" : undefined}>
        <path className="factory-tube" d={`M${port} ${foot}V${aisle}`} />
        <path className="factory-bore" d={`M${port} ${foot}V${aisle}`} />
        <path
          className="factory-feet"
          d={`M${x + 14} ${foot + 2.5}h12M${x + w - 26} ${foot + 2.5}h12`}
        />
        <rect
          className="factory-shell"
          height={h}
          rx="12"
          width={w}
          x={x}
          y={y}
        />
        <path className="factory-collar" d={`M${port - 9} ${foot}h18`} />
        <circle className="factory-lamp" cx={x + 14} cy={y + 17} r="3" />
        {tanks.map((account, index) => (
          <Tank
            account={account}
            key={account.key}
            x={x + w - 8 - (tanks.length - index) * TANK.pitch}
            y={y + 10}
          />
        ))}
        {Array.from({ length: shelves - 1 }, (_, index) => (
          <path
            className="factory-ground"
            d={`M${x + 1} ${y + HEAD + (index + 1) * SEAT.h + 1}h${w - 2}`}
            key={index}
          />
        ))}
        {tables.map(({ app, at, seats, shelf }) => {
          const left = x + PAD + at;
          const wide = seats.length * SEAT.w;
          const top = y + HEAD + shelf * SEAT.h;
          const legs = SEAT.h - TABLE_TOP - 4;

          return (
            <g key={`${shelf}/${at}`}>
              <path
                className="factory-ink"
                d={`M${left + 3} ${top + TABLE_TOP}h${wide - 6}M${left + 8} ${top + TABLE_TOP}v${legs}M${left + wide - 8} ${top + TABLE_TOP}v${legs}`}
              />
              {app === null ? null : (
                <DrawnMark
                  className="factory-app"
                  id={app}
                  size={10}
                  x={left + 21}
                  y={top + TABLE_TOP + 15}
                />
              )}
            </g>
          );
        })}
      </g>
    );
  },
  saysTheSame
);

RoomDrawing.displayName = "RoomDrawing";

const SLOT = 34;

const RackDrawing = ({ rack: { seats, w, x, y } }: { rack: Stand }) => {
  const slots = Math.floor((w - 40) / SLOT);

  return (
    <>
      <path className="factory-ink" d={`M${x + 4} ${y - 28}v28h${w - 8}v-28`} />
      {seats.length > slots + 1
        ? null
        : Array.from({ length: slots }, (_, index) => (
            <path
              className="factory-faint"
              d={`M${x + 46.5 + index * SLOT} ${y}v-16`}
              key={index}
            />
          ))}
    </>
  );
};

const trunkOf = ({ aisles, bench, rack }: Ground) => {
  const foot = `V${bench.y - 18}Q${TRUNK} ${bench.y - 10} ${TRUNK + 8} ${bench.y - 10}H${bench.x}`;

  return rack === null
    ? `M${TRUNK} ${aisles[0]?.y ?? bench.y - 18}${foot}`
    : `M${rack.x} ${rack.y - 10}H${TRUNK + 8}Q${TRUNK} ${rack.y - 10} ${TRUNK} ${rack.y - 2}${foot}`;
};

const TUBES = ["factory-tube", "factory-bore"];

const Tubes = ({ floor }: { floor: Ground }) => {
  const { aisles, bench, rack } = floor;
  const branches = aisles.map(({ to, y }) => `M${TRUNK} ${y}H${to}`);
  const ends = [bench, ...(rack === null ? [] : [rack])];

  return (
    <>
      {TUBES.map((layer) => (
        <path
          className={layer}
          d={[trunkOf(floor), ...branches].join("")}
          key={layer}
        />
      ))}
      <path
        className="factory-collar"
        d={ends.map(({ x, y }) => `M${x} ${y - 19}v18`).join("")}
      />
    </>
  );
};

const STAND_FRAME = {
  "pull-request": ({ end, x, y }: Stand) =>
    `M${x + 4} ${y}v-40M${end + 2} ${y}v-40M${x + 4} ${y - 36}H${end + 2}`,
  merged: ({ end, x, y }: Stand) => `M${x + 4} ${y - 32}V${y}H${end}v-32`,
} satisfies Partial<Record<Station, (stand: Stand) => string>>;

interface DrawingProps {
  accounts: ReadonlyMap<string, readonly FleetAccount[]>;
  floor: Ground;
  k: number;
  offline: ReadonlySet<string>;
}

/** Everything on the floor that does not move: rooms, tables, tubes and stands. */
export const Drawing = memo(({ accounts, floor, k, offline }: DrawingProps) => {
  const { bench, grounds, h, rack, rooms, w } = floor;

  return (
    <svg
      aria-hidden="true"
      className="factory-drawing"
      height={h * k}
      viewBox={`0 0 ${w} ${h}`}
      width={w * k}
    >
      <Tubes floor={floor} />
      <path
        className="factory-ground"
        d={grounds.map((y) => `M${bench.x - 2} ${y}H${w - 14}`).join("")}
      />
      {rack === null ? null : <RackDrawing rack={rack} />}
      {rooms.map((room) => (
        <RoomDrawing
          accounts={accounts.get(room.machine) ?? []}
          isOff={offline.has(room.machine)}
          key={room.machine}
          room={room}
        />
      ))}
      <rect
        className="factory-slab"
        height="7"
        rx="3.5"
        width={bench.w}
        x={bench.x}
        y={bench.y}
      />
      {bench.stands.map((stand) => (
        <path
          className="factory-ink"
          d={
            stand.id === "merged"
              ? STAND_FRAME.merged(stand)
              : STAND_FRAME["pull-request"](stand)
          }
          key={stand.id}
        />
      ))}
    </svg>
  );
});

Drawing.displayName = "Drawing";

const LIP = 7;

/** The front edges that the work on the Board and under Merged stands behind. */
export const Fronts = memo(
  ({ floor, k }: Pick<DrawingProps, "floor" | "k">) => {
    const { bench, h, rack, w } = floor;

    const lips = [
      ...bench.stands.flatMap(({ end, id, x, y }) =>
        id === "merged" ? [{ id, y, w: end - x - 4, x: x + 4 }] : []
      ),
      ...(rack === null
        ? []
        : [{ id: rack.id, w: rack.w - 8, x: rack.x + 4, y: rack.y }]),
    ];

    return (
      <svg
        aria-hidden="true"
        className="factory-drawing factory-fronts"
        height={h * k}
        viewBox={`0 0 ${w} ${h}`}
        width={w * k}
      >
        {lips.map(({ id, w: wide, x, y }) => (
          <rect
            className="factory-slab"
            height={LIP}
            key={id}
            width={wide}
            x={x}
            y={y - LIP}
          />
        ))}
      </svg>
    );
  }
);

Fronts.displayName = "Fronts";
