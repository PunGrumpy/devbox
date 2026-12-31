"use client";

import { useRef, useState } from "react";
import type { ReactNode } from "react";
import { flushSync } from "react-dom";

import { Choice, EmptyCard } from "@/components/frame";
import { CloseIcon, PlusIcon } from "@/components/icons";
import { useIsPhone } from "@/components/is-phone";
import { NoneShown, TEXT_LINK, ToolSearch } from "@/components/list";
import { Clipped } from "@/components/popover";
import { Alone, Found } from "@/components/setup-found";
import { Listed } from "@/components/setup-rows";
import { useStillRows } from "@/components/still-rows";
import { firstOf } from "@/lib/dotfiles-files";
import { machineNamed } from "@/lib/machines";
import type { Machine } from "@/lib/machines";
import { useMay } from "@/lib/my-role";
import { stayWords } from "@/lib/setups-folder";
import type { SetupMachine } from "@/lib/setups-lists";
import { ALL, pickedRows, shownOptions } from "@/lib/setups-picking";
import type { Picking } from "@/lib/setups-picking";
import { setupsStore } from "@/lib/setups-store";
import { KIND_TITLE, SHOWN_KINDS } from "@/lib/setups-view";
import type { SetupView, ThingRow } from "@/lib/setups-view";

import type { Setup, ThingKind } from "../../../packages/machine/src/setup";

const FIRST = 24;
const FIRST_ON_PHONE = 5;

interface BarProps {
  onPick: (picking: Picking) => void;
  options: ReturnType<typeof shownOptions>;
  picking: Picking;
}

const Bar = ({ onPick, options, picking }: BarProps) => {
  const { on, query, shown } = picking;

  return (
    <div className="flex flex-wrap items-center gap-3">
      <ToolSearch
        label="Find in this setup"
        onChange={(next) => {
          onPick({ ...picking, query: next });
        }}
        value={query}
      />
      <Choice
        className="text-sm max-sm:gap-0"
        label="What the list shows"
        onChoose={(next) => {
          onPick({ query, on: null, shown: next });
        }}
        options={options}
        value={shown}
      />
      {on === null ? null : (
        <button
          aria-label={`Show what differs on every machine, not on ${on} alone`}
          className="border-line text-muted hover:text-fg rounded-chip relative inline-flex h-7 max-w-full cursor-pointer items-center gap-2 border px-2 text-xs transition-[color] duration-(--speed-quick) pointer-coarse:after:absolute pointer-coarse:after:-inset-2"
          onClick={() => {
            onPick({ ...picking, on: null });
          }}
          type="button"
        >
          <Clipped>{`on ${on}`}</Clipped>
          <CloseIcon className="size-2.5 shrink-0" />
        </button>
      )}
    </div>
  );
};

interface KindListProps {
  action: ReactNode;
  isCut: boolean;
  kind: ThingKind;
  machines: readonly Machine[];
  rows: readonly ThingRow[];
  setup: Setup;
}

const KindList = ({
  action,
  isCut,
  kind,
  machines,
  rows,
  setup,
}: KindListProps) => {
  const isPhone = useIsPhone();
  const [isWhole, setIsWhole] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  const first =
    isCut && !isWhole
      ? firstOf(rows.length, isPhone ? FIRST_ON_PHONE : FIRST)
      : rows.length;

  const next = rows[first];

  return (
    <div ref={box}>
      <Listed
        action={action}
        count={rows.length}
        machines={machines}
        rows={rows.slice(0, first)}
        setup={setup}
        title={KIND_TITLE[kind]}
      />
      {next === undefined ? null : (
        <button
          className={`${TEXT_LINK} mt-3 text-sm`}
          onClick={() => {
            flushSync(() => {
              setIsWhole(true);
            });

            box.current
              ?.querySelector<HTMLElement>(
                `[data-stop="${CSS.escape(next.key)}"]`
              )
              ?.focus();
          }}
          type="button"
        >
          {`${rows.length - first} more`}
        </button>
      )}
    </div>
  );
};

interface SetupOverviewProps {
  machines: readonly SetupMachine[];
  /** Opens the question that adds something of a kind. */
  onAdd: (kind: ThingKind) => void;
  onPick: (picking: Picking) => void;
  picking: Picking;
  setup: Setup;
  view: SetupView;
}

const STORES = [setupsStore];

/** What a setup holds, by kind, under what its machines have besides. */
export const SetupOverview = ({
  machines,
  onAdd,
  onPick,
  picking,
  setup,
  view: { alone, found, rows },
}: SetupOverviewProps) => {
  const may = useMay()("change-setup");
  const box = useRef<HTMLDivElement>(null);
  const still = useStillRows(box, STORES);
  const options = shownOptions(rows, setup.machines.length > 1);
  const isThere = options.some(({ key }) => key === picking.shown);
  const picked = isThere ? picking : { ...picking, on: null, shown: ALL.shown };
  const { query, shown } = picked;

  const listed = pickedRows(rows, picked);
  const isAll = shown === "all" && query.trim() === "";

  const addTo = (kind: ThingKind) =>
    may ? (
      <button
        aria-label={`Add to ${KIND_TITLE[kind]}`}
        className="text-muted hover:text-fg relative flex cursor-pointer items-center gap-2 text-sm transition-[color] duration-(--speed-quick) pointer-coarse:after:absolute pointer-coarse:after:-inset-3"
        onClick={() => {
          onAdd(kind);
        }}
        type="button"
      >
        <PlusIcon className="size-3" />
        Add
      </button>
    ) : null;

  return (
    <div
      {...still}
      className="flex min-w-0 flex-col gap-6 outline-none"
      ref={box}
      tabIndex={-1}
    >
      <Found
        machines={machines}
        rows={found}
        setup={setup}
        stays={stayWords(
          setup.machines.flatMap(
            ({ name }) => machineNamed(machines, name) ?? []
          )
        )}
      />
      {rows.length === 0 ? (
        <EmptyCard>
          Nothing is in this setup yet.
          {found.length > 0 && may
            ? " Add what was found, or something new."
            : null}
        </EmptyCard>
      ) : (
        <>
          <Bar onPick={onPick} options={options} picking={picked} />
          {listed.length === 0 ? (
            <NoneShown
              onClear={() => {
                onPick({ ...picked, query: "" });
              }}
              query={query}
              searched="thing in this setup"
            >
              Nothing differs there.
            </NoneShown>
          ) : null}
          {SHOWN_KINDS.map((kind) => {
            const ofKind = listed.filter(({ thing }) => thing.kind === kind);

            return ofKind.length === 0 ? null : (
              <KindList
                action={addTo(kind)}
                isCut={isAll}
                key={kind}
                kind={kind}
                machines={machines}
                rows={ofKind}
                setup={setup}
              />
            );
          })}
        </>
      )}
      <Alone machines={machines} rows={alone} setup={setup} />
    </div>
  );
};
