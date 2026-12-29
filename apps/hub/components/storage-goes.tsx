"use client";

import { useEffect, useEffectEvent, useId, useState } from "react";

import { hub } from "@/components/storage-hub";
import { storageStore } from "@/components/storage-own";
import {
  GroupMark,
  Half,
  PartRow,
  RowOpener,
  Tick,
} from "@/components/storage-parts";
import { roomText } from "@/lib/disk-size";
import type { Machine, Storage } from "@/lib/machines";
import { groupBack, isLineOn, NO_CHOICES, tickedOf } from "@/lib/storage";
import type { Line } from "@/lib/storage";
import { groupsOf, WORKTREES } from "@/lib/storage-brief";
import type { Group } from "@/lib/storage-brief";
import { kindName } from "@/lib/storage-fill";
import { wholeOf } from "@/lib/storage-store";
import type { Standing, Step } from "@/lib/storage-store";
import type { View } from "@/lib/storage-view";
import { groupName, groupWords, lineWords, partOf } from "@/lib/storage-words";

const ROW_REM = 2.75;
const MOST_ROWS = 6;
const WAITING_LETTERS = [30, 24, 34, 27, 22, 31] as const;

const kindsOf = ({ goes }: Group) => goes.map(({ kind }) => kind);

const LINE =
  "border-line flex min-h-11 items-center gap-3 border-b px-3 py-1 last:border-b-0 [contain-intrinsic-size:auto_2.75rem] [content-visibility:auto]";

const sizeOf = (back: number | null) =>
  back === null ? "No size" : roomText(back);

interface LineRowProps {
  isOn: boolean;
  line: Line;
  machine: Machine;
}

const LineRow = ({ isOn, line, machine }: LineRowProps) => {
  const size = sizeOf(line.back);

  return (
    <li className={LINE}>
      <Tick
        label={`${line.name}, ${size}`}
        on={isOn}
        onTick={(next) => {
          storageStore().tickLine(machine, line, next);
        }}
      />
      <span className={`min-w-0 flex-1 ${isOn ? "" : "text-muted"}`}>
        <span className="block text-sm wrap-anywhere">{line.name}</span>
        <span className="text-muted block text-xs wrap-anywhere">
          {lineWords(line)}
        </span>
      </span>
      <span
        className={`shrink-0 text-sm tabular-nums ${isOn ? "" : "text-muted line-through"}`}
      >
        {size}
      </span>
    </li>
  );
};

interface BoxProps {
  machine: Machine;
  standing: Standing;
}

const useList = (machine: Machine, list: string | null) => {
  const read = useEffectEvent(() => {
    storageStore().read(machine);
  });

  useEffect(() => {
    if (list !== null) {
      read();
    }
  }, [list]);
};

const Trees = ({ machine, standing: { book, choices } }: BoxProps) => {
  const { TEXT_LINK, Word } = hub();

  const lines = (book?.lines ?? []).filter(({ kind }) => kind === WORKTREES);
  const trouble = book?.trouble ?? null;
  const isWaiting = book?.next !== null && trouble === null;

  useList(machine, machine.storage?.list ?? null);

  return (
    <>
      {lines.map((line) => (
        <LineRow
          isOn={isLineOn(choices, line)}
          key={line.line}
          line={line}
          machine={machine}
        />
      ))}
      {isWaiting
        ? WAITING_LETTERS.map((letters) => (
            <li aria-hidden="true" className={LINE} key={letters}>
              <Word letters={letters} />
            </li>
          ))
        : null}
      {trouble === null ? null : (
        <li className="text-fg px-3 py-3 text-sm" role="alert">
          {trouble}{" "}
          <button
            className={TEXT_LINK}
            onClick={() => {
              storageStore().read(machine);
            }}
            type="button"
          >
            Try again
          </button>
        </li>
      )}
    </>
  );
};

const Caches = ({
  group,
  machine,
  standing: { choices },
}: BoxProps & { group: Group }) =>
  group.goes.map(({ back, kind }) => {
    const isOn = tickedOf(choices, [kind]) !== false;
    const size = sizeOf(back);

    return (
      <li className={LINE} key={kind}>
        <Tick
          label={`${kindName(kind)}, ${size}`}
          on={isOn}
          onTick={(next) => {
            storageStore().tickKinds(machine, [kind], next);
          }}
        />
        <span
          className={`min-w-0 flex-1 truncate text-sm ${isOn ? "" : "text-muted"}`}
        >
          {kindName(kind)}
        </span>
        <span
          className={`shrink-0 text-sm tabular-nums ${isOn ? "" : "text-muted line-through"}`}
        >
          {size}
        </span>
      </li>
    );
  });

const rowsOf = ({ goes, id }: Group) => {
  if (id === "caches") {
    return goes.length;
  }

  return goes.reduce((sum, { count }) => sum + count, 0);
};

interface GroupRowProps extends BoxProps {
  canPick: boolean;
  group: Group;
  storage: Storage;
}

const GroupRow = ({
  canPick,
  group,
  machine,
  standing,
  storage,
}: GroupRowProps) => {
  const [isOpen, setIsOpen] = useState(false);
  const box = useId();
  const { book, choices } = standing;
  const whole = wholeOf(book);
  const kinds = kindsOf(group);
  const on = tickedOf(choices, kinds);
  const all = groupName(group);
  const { after, before } = groupWords(group);

  const back =
    on === false
      ? groupBack(storage, group, NO_CHOICES, whole)
      : groupBack(storage, group, choices, whole);

  const size = back === null ? null : roomText(back);
  const rows = Math.min(MOST_ROWS, rowsOf(group));

  return (
    <li>
      <PartRow
        isOff={on === false}
        lead={
          canPick ? (
            <Tick
              label={`${all} on ${machine.name}, ${size ?? "no size"}`}
              on={on}
              onTick={(next) => {
                storageStore().tickKinds(machine, kinds, next);
              }}
            />
          ) : null
        }
        name={groupName(group, partOf(group, choices, whole))}
        note={before}
        size={size}
      >
        {canPick ? (
          <RowOpener
            controls={box}
            isOpen={isOpen}
            label={`${all} on ${machine.name}`}
            onToggle={() => {
              setIsOpen(!isOpen);
            }}
          />
        ) : null}
      </PartRow>
      {isOpen && canPick ? (
        <div className="flex flex-col gap-2 pb-3 sm:pl-8" id={box}>
          <p className="text-muted text-xs">{after}</p>
          <ul
            aria-busy={group.id !== "caches" && book?.isReading === true}
            aria-label={all}
            className="edge rounded-panel overflow-y-auto overscroll-contain"
            style={{ height: `calc(${rows * ROW_REM}rem + 2px)` }}
          >
            {group.id === "caches" ? (
              <Caches group={group} machine={machine} standing={standing} />
            ) : (
              <Trees machine={machine} standing={standing} />
            )}
          </ul>
        </div>
      ) : null}
    </li>
  );
};

interface GoesProps extends BoxProps {
  /** Whether the person may clear, and so choose what goes. */
  canPick: boolean;
  storage: Storage;
}

/** What can go from a machine, with a box to tick before each group, and before each line in it once it is open. */
export const Goes = ({ storage, ...props }: GoesProps) => (
  <Half title="Goes">
    <ul className="divide-line divide-y">
      {groupsOf(storage.goes).map((group) => (
        <GroupRow {...props} group={group} key={group.id} storage={storage} />
      ))}
    </ul>
  </Half>
);

type Clearing = Extract<View, { kind: "clearing" | "ended" }>;

type Phase = "did" | "next" | "now";

const isDone = (group: Group, went: ReadonlySet<string>) =>
  kindsOf(group).every((kind) => went.has(kind));

interface NoteOf {
  readonly group: Group;
  readonly phase: Phase;
  readonly step: Step | null;
}

const noteOf = ({ group, phase, step }: NoteOf) => {
  const { before } = groupWords(group);

  if (phase !== "now") {
    return before;
  }

  if (group.id === "worktrees") {
    return "Each is looked at again before it goes";
  }

  return step === null ? before : `Now ${kindName(step.kind)}`;
};

interface GoingProps {
  storage: Storage;
  view: Clearing;
}

/**
 * What goes from a machine now, in the order it takes it. It says that a group is done only once
 * the machine did, and how much came back only once the clear has ended.
 */
export const Going = ({ storage, view }: GoingProps) => {
  const going = view.kind === "clearing" ? view.going : null;
  const { asked } = view;
  const choices = asked?.choices ?? NO_CHOICES;
  const step = going?.step ?? null;
  const went = new Set(view.kind === "ended" ? view.went : going?.went);

  const groups = groupsOf(asked?.goes ?? storage.goes).flatMap((group) => {
    const goes = group.goes.filter(
      ({ kind }) => tickedOf(choices, [kind]) !== false
    );

    return goes.length === 0 ? [] : [{ ...group, goes } satisfies Group];
  });

  const at =
    going === null ? undefined : groups.find((group) => !isDone(group, went));

  return (
    <Half title="Goes">
      <ul className="divide-line divide-y">
        {groups.map((group) => {
          const waits = group === at ? "now" : "next";
          const phase = isDone(group, went) ? "did" : waits;
          const isCounted = phase === "now" && group.id === "worktrees";

          const isWhole =
            asked !== null && tickedOf(choices, kindsOf(group)) === true;

          const plain = isWhole ? groupName(group) : groupWords(group).name;

          const back = asked?.sizes.get(group.id) ?? null;

          return (
            <li key={group.id}>
              <PartRow
                isUnsaid={phase === "did"}
                lead={<GroupMark phase={phase} />}
                name={
                  isCounted && step !== null
                    ? `Worktree ${step.at} of ${step.of}`
                    : plain
                }
                note={noteOf({ group, phase, step })}
                room={asked === null ? null : groupWords(group).before}
                size={back === null ? null : roomText(back)}
              >
                {asked === null ? null : (
                  <span className="-mr-1 size-6 shrink-0" />
                )}
              </PartRow>
            </li>
          );
        })}
      </ul>
    </Half>
  );
};
