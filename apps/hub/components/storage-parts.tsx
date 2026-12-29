import type { PropsWithChildren, ReactNode } from "react";

import { ChevronIcon, TickMark } from "@/components/icons";
import { RunMark, SeverityMark } from "@/components/mark";
import { countText } from "@/lib/count";
import { LEVEL_WORD, levelOf } from "@/lib/machines";
import type { Storage } from "@/lib/machines";
import {
  groupsOf,
  roomText,
  sizeText,
  unknownIn,
  WORKTREES,
} from "@/lib/storage";
import type { Group, Ticked } from "@/lib/storage";
import type { Filled } from "@/lib/storage-view";
import {
  groupName,
  groupWords,
  kindName,
  some,
  staysName,
  whyStayed,
  whyStays,
} from "@/lib/storage-words";

const LEVEL_LOOK = {
  high: { mark: <SeverityMark severity="urgent" />, text: "text-destructive" },
  ok: { mark: null, text: "" },
  warning: {
    mark: <SeverityMark severity="warning" />,
    text: "text-severity-warning",
  },
} as const;

/** How full a disk is, with the mark and the word of its level from 80% on. */
export const Full = ({ percent }: { percent: number }) => {
  const level = levelOf("disk", percent);
  const { mark, text } = LEVEL_LOOK[level];

  return (
    <span className={`flex shrink-0 items-center gap-1 tabular-nums ${text}`}>
      {mark}
      {`${percent}% full`}
      {LEVEL_WORD[level] === null ? null : (
        <span className="sr-only">{`, ${LEVEL_WORD[level]}`}</span>
      )}
    </span>
  );
};

const PART = {
  came: "bg-page shadow-[inset_0_0_0_1.5px_var(--fg)]",
  free: "bg-fg/8",
  goes: "bg-fg",
  stays: "bg-muted/60",
} as const;

interface BarProps {
  filled: Filled;
  /** Whether it is the thin one of a row, which names no part. */
  thin?: boolean;
}

const partsOf = ({ came, free, goes, stays }: Filled) =>
  [
    { bytes: stays, key: "stays", size: sizeText(stays), word: "stays" },
    { bytes: goes, key: "goes", size: roomText(goes), word: "comes back" },
    { bytes: came, key: "came", size: roomText(came), word: "came back" },
    {
      bytes: free,
      key: "free",
      size: sizeText(free),
      word: came > 0 ? "free before" : "free",
    },
  ] as const;

/**
 * A machine's disk in one ink: what stays, what comes back, and what is free. What comes back keeps
 * 6 px however little it is, so that a full disk still shows it.
 */
export const DiskBar = ({ filled, thin = false }: BarProps) => {
  const parts = partsOf(filled);

  return (
    <div className="flex flex-col gap-2">
      <div
        aria-hidden="true"
        className={`rounded-chip flex gap-px overflow-hidden ${thin ? "h-1.5" : "h-3"}`}
      >
        {parts.map(({ bytes, key }) =>
          bytes > 0 ? (
            <span
              className={`basis-0 rounded-xs ${PART[key]} ${key === "goes" || key === "came" ? "min-w-1.5" : "min-w-0.5"}`}
              key={key}
              style={{ flexGrow: bytes }}
            />
          ) : null
        )}
      </div>
      {thin ? null : (
        <ul className="text-muted flex flex-wrap gap-x-4 gap-y-1 text-xs">
          {parts.map(({ bytes, key, size, word }) =>
            bytes > 0 ? (
              <li className="flex items-center gap-2" key={key}>
                <span
                  aria-hidden="true"
                  className={`size-2 rounded-xs ${PART[key]}`}
                />
                <span>
                  <span className="text-fg tabular-nums">{size}</span> {word}
                </span>
              </li>
            ) : null
          )}
        </ul>
      )}
    </div>
  );
};

interface TickProps {
  isOff?: boolean;
  /** What it is for and how much that is, for a person who hears the page. */
  label: string;
  on: Ticked;
  onTick: (isOn: boolean) => void;
}

const BOX =
  "border-muted checked:bg-fg checked:border-fg indeterminate:bg-fg indeterminate:border-fg peer block size-4.5 cursor-pointer appearance-none rounded-chip border bg-transparent transition-[background-color,border-color] duration-(--speed-quick) after:absolute after:-inset-3 hover:border-fg off:cursor-default off:opacity-50";

/** A box to tick. One that is ticked in part ticks all of it when it is pressed. */
export const Tick = ({ isOff = false, label, on, onTick }: TickProps) => (
  <span className="relative block size-4.5 shrink-0">
    <input
      aria-label={label}
      checked={on === true}
      className={BOX}
      disabled={isOff}
      onChange={() => {
        onTick(on !== true);
      }}
      ref={(box) => {
        if (box !== null) {
          box.indeterminate = on === "mixed";
        }
      }}
      type="checkbox"
    />
    <TickMark className="text-page pointer-events-none absolute inset-1 size-2.5 opacity-0 peer-checked:opacity-100" />
    <span className="bg-page pointer-events-none absolute inset-x-1 top-2 h-0.5 rounded-xs opacity-0 peer-indeterminate:opacity-100" />
  </span>
);

interface PartRowProps extends PropsWithChildren {
  /** What stands before its name: a box to tick, or how far it is. */
  lead?: ReactNode;
  name: string;
  note?: string | null;
  size: string | null;
  /** Whether it stays though it could go, drawn quieter with its size struck out. */
  isOff?: boolean;
}

/** One thing that goes, or a group of them: what it is, why it may, and what comes back. */
export const PartRow = ({
  children,
  isOff = false,
  lead,
  name,
  note = null,
  size,
}: PartRowProps) => (
  <div className="flex min-h-14 items-center gap-3 py-2">
    {lead}
    <span className={`min-w-0 flex-1 ${isOff ? "text-muted" : ""}`}>
      <span className="block text-sm wrap-anywhere">{name}</span>
      {note === null ? null : (
        <span className="text-muted block text-xs">{note}</span>
      )}
    </span>
    {size === null ? null : (
      <span
        className={`shrink-0 text-right text-sm tabular-nums ${isOff ? "text-muted line-through" : ""}`}
      >
        {size}
      </span>
    )}
    {children}
  </div>
);

interface OpenerProps {
  controls: string;
  isOpen: boolean;
  /** What it opens, such as `63 finished worktrees on box-1`. */
  label: string;
  onToggle: () => void;
}

/** The chevron at the end of a row that opens what is in it. */
export const RowOpener = ({
  controls,
  isOpen,
  label,
  onToggle,
}: OpenerProps) => (
  <button
    aria-controls={isOpen ? controls : undefined}
    aria-expanded={isOpen}
    aria-label={`Show ${label}`}
    className="text-muted hover:text-fg hover:bg-fg/8 rounded-chip relative -mr-1 grid size-6 shrink-0 cursor-pointer place-items-center transition-[color,background-color] duration-(--speed-quick) after:absolute after:-inset-2"
    onClick={onToggle}
    type="button"
  >
    <ChevronIcon
      className={`size-3 transition-[rotate] duration-(--speed-turn) motion-reduce:transition-none ${isOpen ? "" : "rotate-180"}`}
    />
  </button>
);

/** The mark before a group while its machine clears: done, at it, or still to come. */
export const GroupMark = ({ phase }: { phase: "did" | "next" | "now" }) => (
  <span className="flex size-4.5 shrink-0 items-center justify-center">
    {phase === "did" ? (
      <>
        <TickMark className="size-3" />
        <span className="sr-only">Done</span>
      </>
    ) : null}
    {phase === "now" ? <RunMark status="running" /> : null}
    {phase === "next" ? (
      <span className="border-line size-3 rounded-full border" />
    ) : null}
  </span>
);

const ROWS = "divide-line divide-y";

const KEPT = "text-muted flex min-h-14 flex-col justify-center py-2";

const HEAD = "text-muted border-line border-b pt-1 pb-2 text-xs";

interface HalfProps extends PropsWithChildren {
  title: string;
}

export const Half = ({ children, title }: HalfProps) => (
  <section className="min-w-0">
    <h3 className={HEAD}>{title}</h3>
    {children}
  </section>
);

type Last = NonNullable<Storage["last"]>;

const cameOf = ({ goes }: Group) => {
  let sum = 0;

  for (const { back } of goes) {
    sum += back ?? 0;
  }

  return goes.every(({ back }) => back === null) ? null : roomText(sum);
};

const DONE = <GroupMark phase="did" />;

const isOf =
  ({ goes }: Group) =>
  ({ kind }: Last["stayed"][number]) =>
    goes.some((each) => each.kind === kind);

const KeptBack = ({ stayed }: Pick<Last, "stayed">) => (
  <ul className="text-muted flex flex-col gap-2 pb-3 text-xs empty:hidden sm:pl-8">
    {stayed.map(({ kind, name, why }) => (
      <li className="flex items-start gap-2" key={`${kind} ${name}`}>
        <SeverityMark severity="warning" />
        <span className="min-w-0 wrap-anywhere">
          <span className="text-fg">
            {kind === WORKTREES ? name : kindName(kind)}
          </span>
          {` stayed. ${whyStayed(why)}`}
        </span>
      </li>
    ))}
  </ul>
);

/** What went with the last clear, as its machine told it, and each thing that stayed with the reason. */
export const Went = ({ last }: { last: Last }) => {
  const { stayed, stayedCount, went } = last;
  const groups = groupsOf(went);
  const others = unknownIn({ goes: went });
  const more = stayedCount - stayed.length;

  return (
    <Half title="Went">
      <ul className={ROWS}>
        {groups.map((group) => (
          <li key={group.id}>
            <PartRow
              lead={DONE}
              name={groupName(group)}
              note={groupWords(group).after}
              size={cameOf(group)}
            />
            <KeptBack stayed={stayed.filter(isOf(group))} />
          </li>
        ))}
        {others.map(({ back, kind }) => (
          <li key={kind}>
            <PartRow
              lead={DONE}
              name={kindName(kind)}
              size={back === null ? null : roomText(back)}
            />
          </li>
        ))}
        {groups.length + others.length === 0 ? (
          <li className="text-muted flex min-h-14 items-center text-sm">
            Nothing went.
          </li>
        ) : null}
      </ul>
      <KeptBack
        stayed={stayed.filter((each) => !groups.some((of) => isOf(of)(each)))}
      />
      {more > 0 ? (
        <p className="text-muted pb-3 text-xs sm:pl-8">{`${countText(more)} more stayed.`}</p>
      ) : null}
    </Half>
  );
};

/** What a machine keeps, each with the reason, and what it offers that this page does not know. */
export const Stays = ({
  storage,
}: {
  storage: Pick<Storage, "goes" | "stays">;
}) => {
  const unknown = unknownIn(storage);

  return (
    <Half title="Stays">
      <ul className={ROWS}>
        {storage.stays.map((each) => (
          <li className={KEPT} key={each.kind}>
            <span className="flex items-baseline gap-3 text-sm">
              <span className="min-w-0 flex-1 wrap-anywhere">
                {staysName(each)}
              </span>
              {each.size === null ? null : (
                <span className="shrink-0 tabular-nums">
                  {sizeText(each.size)}
                </span>
              )}
            </span>
            <span className="text-xs wrap-anywhere">{whyStays(each)}</span>
          </li>
        ))}
        {unknown.map(({ count, kind }) => (
          <li className={KEPT} key={kind}>
            <span className="text-sm wrap-anywhere">
              {`${some(count, "thing")} of the kind “${kind}”`}
            </span>
            <span className="text-xs">
              This page does not know it yet. Update the hub.
            </span>
          </li>
        ))}
        {storage.stays.length + unknown.length === 0 ? (
          <li className="text-muted flex min-h-14 items-center text-sm">
            devbox found nothing that has to stay.
          </li>
        ) : null}
      </ul>
    </Half>
  );
};
