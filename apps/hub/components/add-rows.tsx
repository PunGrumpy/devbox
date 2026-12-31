"use client";

import { hub } from "@/components/has-hub";
import { Face } from "@/components/has-parts";
import { AddMark } from "@/components/thing-chips";
import { Ticked } from "@/components/ticked";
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
  /** The id of the sentence that says why a row takes no tick. */
  why: string;
}

const OFF_END = {
  behind: "older devbox",
  full: "no room",
} satisfies Record<NonNullable<Offer["off"]>, string>;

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

interface OfferRowProps extends Omit<Rows, "onMore"> {
  offer: Offer;
}

const OfferRow = ({
  offer: { about, clash, end, key, off, thing },
  onFlip,
  picked,
  stopAt,
  why,
}: OfferRowProps) => {
  const { Clipped } = hub();
  const isOn = holdsIt(keysOf(picked), thing);
  const isCovered = isOn && !picked.some((each) => thingKey(each) === key);
  const last = off === null ? end : OFF_END[off];

  return (
    <Ticked
      className="dense min-h-12 w-full gap-3 px-3 py-1"
      isOff={isCovered || off !== null}
      isOn={isOn}
      onToggle={() => {
        onFlip(thing);
      }}
      stop={stopAt(key)}
      why={off === null ? undefined : why}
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
      {last === null && !isCovered ? null : (
        <span
          className={`text-muted min-w-0 shrink-0 text-xs tabular-nums ${off === null ? "max-w-2/5 max-[22.5rem]:max-w-1/4" : ""}`}
        >
          <Clipped>{isCovered ? "with its whole repo" : last}</Clipped>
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
  group: { count, key, rows },
  label,
  ...rest
}: AddGroupProps) => (
  <section aria-label={label}>
    <h3 className="bg-surface text-muted border-line sticky top-0 z-1 flex min-h-8 flex-wrap items-center gap-x-3 border-b px-3 py-2 text-xs">
      <span
        className={`mr-auto ${key === "fleet" ? "max-[40rem]:basis-full" : ""}`}
      >
        {label}
      </span>{" "}
      <span className="tabular-nums">{count}</span>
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
