import type { PropsWithChildren, ReactNode } from "react";

import { CARD, CardFoot } from "@/components/frame";
import { Word } from "@/components/skeleton-parts";

interface SettingCardProps extends PropsWithChildren {
  /** What a person can do to all its rows at once, at the foot's right end. */
  action?: ReactNode;
  /** Names its list of rows, for a button that shows more of them. */
  id?: string;
  /** What the card's foot says of all its rows, such as where they are changed. */
  note?: ReactNode;
}

/** Settings that belong together: a `Setting` on each row, and what is true of them all at the foot. */
export const SettingCard = ({
  action,
  children,
  id,
  note,
}: SettingCardProps) => (
  <div className={CARD}>
    <ul
      className="*:border-line flex flex-col *:-outline-offset-2 *:not-first:border-t"
      id={id}
    >
      {children}
    </ul>
    {note === undefined ? null : <CardFoot note={note}>{action}</CardFoot>}
  </div>
);

const ROW =
  "dense flex min-h-16 flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3 text-sm";

interface SettingProps {
  /** What it does, or what it means, under its name. */
  about?: ReactNode;
  /** What it is set to, or the control that sets it, at the row's right end. */
  children?: ReactNode;
  /** What stands before the name, such as a person's picture. */
  mark?: ReactNode;
  /** What the row holds under all of that, over its whole width. */
  more?: ReactNode;
  name: ReactNode;
  /** Set for one of the sidebar, which folds only on a wide window with a mouse. */
  wideOnly?: boolean;
}

/** One setting: its name over what it does on the left, and what it is set to on the right. */
export const Setting = ({
  about,
  children,
  mark,
  more,
  name,
  wideOnly = false,
}: SettingProps) => (
  <li
    className={`${ROW} ${wideOnly ? "max-side:hidden not-pointer-fine:hidden" : ""}`}
  >
    <div className="flex min-w-0 flex-[1_1_12rem] items-center gap-3">
      {mark}
      <div className="min-w-0">
        <p className="font-heading wrap-anywhere">{name}</p>
        {about === undefined ? null : (
          <p className="text-muted text-xs leading-normal">{about}</p>
        )}
      </div>
    </div>
    <div className="text-muted flex max-w-full min-w-0 flex-wrap items-center gap-2 wrap-anywhere tabular-nums">
      {children}
    </div>
    {more === undefined ? null : <div className="w-full">{more}</div>}
  </li>
);

/** Rows of a `SettingCard` that have not come, one for each of `names` by its letters. */
export const SettingWords = ({ names }: { names: readonly number[] }) => (
  <div className={`${CARD} divide-line flex flex-col divide-y`}>
    {names.map((letters) => (
      <div className={ROW} key={letters}>
        <span className="flex-[1_1_12rem]">
          <Word letters={letters} />
        </span>
        <Word letters={9} />
      </div>
    ))}
  </div>
);
