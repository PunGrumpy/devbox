"use client";

import { useEffect, useMemo, useSyncExternalStore } from "react";

import { ACTION, BusyLabel, EmptyCard, PANEL } from "@/components/frame";
import { Retry } from "@/components/list";
import { Skeleton } from "@/components/skeleton-parts";
import { When } from "@/components/when";
import { createChanges } from "@/lib/setups-changes";
import { changeWords } from "@/lib/setups-words";

import { visible } from "../../../packages/machine/src/dotfiles";
import type { Setup, SetupChange } from "../../../packages/machine/src/setup";

interface ChangeRowProps {
  change: SetupChange;
  now: number;
  setup: Setup;
}

const ChangeRow = ({ change, now, setup }: ChangeRowProps) => {
  const [first, ...others] = changeWords(setup, change);

  return (
    <li className="flex min-h-14.25 min-w-0 flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2 text-sm">
      <span className="min-w-0 flex-[1_1_16rem] wrap-anywhere">
        <span className="font-heading block">
          {visible(first ?? "Changed")}
        </span>
        {others.map((words) => (
          <span className="text-muted block text-xs" key={words}>
            {visible(words)}
          </span>
        ))}
      </span>
      <span className="text-muted min-w-0 text-xs wrap-anywhere">
        {change.by === "" ? null : `${visible(change.by)}, `}
        <When at={change.at} now={now} />
      </span>
    </li>
  );
};

interface SetupChangesProps {
  now: number;
  setup: Setup;
}

/** What changed in a setup, the newest first, and who changed it. */
export const SetupChanges = ({ now, setup }: SetupChangesProps) => {
  const { id } = setup;
  const changes = useMemo(() => createChanges(id), [id]);

  const { before, isAsking, rows, why } = useSyncExternalStore(
    changes.subscribe,
    changes.getState,
    changes.getServerState
  );

  useEffect(() => {
    changes.follow(setup);
  }, [changes, setup]);

  return (
    <div className="flex min-w-0 flex-col items-start gap-4">
      {why === null ? null : (
        <div className="w-full">
          <Retry
            onRetry={() => {
              void changes.refresh();
            }}
          >
            {why}
          </Retry>
        </div>
      )}
      {rows === null && why === null ? (
        <div aria-busy="true" className="w-full">
          <Skeleton className={`${PANEL} h-56 w-full`} />
        </div>
      ) : null}
      {rows?.length === 0 ? (
        <div className="w-full">
          <EmptyCard>Nothing changed in it yet.</EmptyCard>
        </div>
      ) : null}
      {rows === null || rows.length === 0 ? null : (
        <ul className={`${PANEL} divide-line w-full divide-y`}>
          {rows.map((change) => (
            <ChangeRow
              change={change}
              key={change.id}
              now={now}
              setup={setup}
            />
          ))}
        </ul>
      )}
      {before === null ? null : (
        <button
          aria-busy={isAsking}
          aria-disabled={isAsking}
          className={ACTION}
          onClick={() => {
            void changes.more();
          }}
          type="button"
        >
          <BusyLabel
            busy={isAsking}
            idle="Show earlier ones"
            working="Reading…"
          />
        </button>
      )}
    </div>
  );
};
