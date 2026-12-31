"use client";

import { hub } from "@/components/has-hub";
import { Face } from "@/components/has-parts";
import { Ticked } from "@/components/setup-tick";
import { AddMark } from "@/components/thing-chips";
import type { StopAt } from "@/components/use-one-stop";
import { holdsIt, keysOf } from "@/lib/add-fleet";
import type { More, Offer, OfferGroup, Row, Stays } from "@/lib/add-offers";
import { calledOf, thingKey } from "@/lib/setups-view";

import type { Thing } from "../../../packages/machine/src/setup";

const LOGO = 16;

interface Rows {
  onFlip: (thing: Thing) => void;
  onMore: (more: More) => void;
  picked: readonly Thing[];
  stopAt: StopAt;
}

const StaysRow = ({ row: { about, name } }: { row: Stays }) => {
  const { Clipped } = hub();

  return (
    <div className="dense text-muted flex min-h-12 w-full min-w-0 items-center gap-3 px-3 py-1">
      <span className="w-4.5 shrink-0" />
      <span className="flex w-6 shrink-0 justify-center">
        <Face repo={null} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <Clipped>{name}</Clipped>{" "}
        <span className="text-xs leading-normal wrap-anywhere">{about}</span>
      </span>
    </div>
  );
};

interface OfferRowProps extends Pick<Rows, "onFlip" | "picked" | "stopAt"> {
  offer: Offer;
}

const OfferRow = ({
  offer: { about, clash, end, key, thing },
  onFlip,
  picked,
  stopAt,
}: OfferRowProps) => {
  const { Clipped } = hub();
  const isOn = holdsIt(keysOf(picked), thing);
  const isCovered = isOn && !picked.some((each) => thingKey(each) === key);
  const last = isCovered ? "with its whole repo" : end;

  return (
    <Ticked
      className="dense min-h-12 w-full gap-3 px-3 py-1"
      isOff={isCovered}
      isOn={isOn}
      onToggle={() => {
        onFlip(thing);
      }}
      stop={stopAt(key)}
    >
      <span className="flex w-6 shrink-0 justify-center">
        <AddMark size={LOGO} thing={thing} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <Clipped>{calledOf(thing)}</Clipped>{" "}
        {about === null ? null : (
          <Clipped className="text-muted text-xs">{about}</Clipped>
        )}{" "}
        {clash === null ? null : (
          <span className="text-xs leading-normal wrap-anywhere">{clash}</span>
        )}
      </span>{" "}
      {last === null ? null : (
        <span className="text-muted max-w-2/5 min-w-0 shrink-0 text-xs tabular-nums">
          <Clipped>{last}</Clipped>
        </span>
      )}
    </Ticked>
  );
};

const MoreRow = ({
  more,
  onMore,
  stopAt,
}: Pick<Rows, "onMore" | "stopAt"> & { more: More }) => (
  <button
    {...stopAt(more.key)}
    className="text-muted hover:text-fg hover:bg-fg/4 flex min-h-10 w-full cursor-pointer items-center gap-3 px-3 text-left text-sm -outline-offset-2 transition-[color,background-color] duration-(--speed-quick)"
    onClick={() => {
      onMore(more);
    }}
    type="button"
  >
    <span className="w-4.5 shrink-0" />
    <span className="w-6 shrink-0" />
    {more.words}
  </button>
);

const RowOf = ({ row, ...rest }: Rows & { row: Row }) => {
  if (row.kind === "stays") {
    return <StaysRow row={row} />;
  }

  return row.kind === "more" ? (
    <MoreRow more={row} {...rest} />
  ) : (
    <OfferRow offer={row} {...rest} />
  );
};

interface AddGroupProps extends Rows {
  group: OfferGroup;
  label: string;
}

/** The rows of one group under its name, which stays in view while they scroll. */
export const AddGroup = ({
  group: { count, rows },
  label,
  ...rest
}: AddGroupProps) => {
  const { Clipped } = hub();

  return (
    <section aria-label={label}>
      <h3 className="bg-surface text-muted border-line sticky top-0 z-1 flex h-8 items-center gap-3 border-b px-3 text-xs">
        <Clipped>{label}</Clipped>{" "}
        <span className="ml-auto max-w-3/5 min-w-0 shrink-0 tabular-nums">
          <Clipped>{count}</Clipped>
        </span>
      </h3>
      <ul className="border-line border-b">
        {rows.map((row) => (
          <li className="flex min-w-0" data-row={row.key} key={row.key}>
            <RowOf row={row} {...rest} />
          </li>
        ))}
      </ul>
    </section>
  );
};
