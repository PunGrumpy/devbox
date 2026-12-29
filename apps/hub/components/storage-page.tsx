"use client";

import {
  use,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { RefObject } from "react";

import { StorageCard, StorageRow } from "@/components/storage-card";
import { hub } from "@/components/storage-hub";
import { storageStore } from "@/components/storage-own";
import type { Machine } from "@/lib/machines";
import { storageMachines } from "@/lib/storage";
import { canLookAgain, heroOf, lookState } from "@/lib/storage-hero";
import type { Act, Hero, Looks } from "@/lib/storage-hero";
import { getServerStandings } from "@/lib/storage-store";
import { seenOf } from "@/lib/storage-view";
import type { Seen } from "@/lib/storage-view";

const SAID_MS = 800;
const MANY = 4;

const useSaid = (text: string) => {
  const [said, setSaid] = useState({ at: text, text: "" });

  useEffect(() => {
    const timer = setTimeout(() => {
      setSaid((before) => (before.at === text ? before : { at: text, text }));
    }, SAID_MS);

    return () => {
      clearTimeout(timer);
    };
  }, [text]);

  return said.text;
};

const WORKING = { clearing: "Clearing", looking: "Looking" } as const;

const BIG = "h-11 px-6 w-full sm:w-auto";

interface ActButtonProps {
  act: Act;
  button: RefObject<HTMLButtonElement | null>;
  isResting: boolean;
  onLook: () => void;
}

const ActButton = ({ act, button, isResting, onLook }: ActButtonProps) => {
  const { ACTION, PRIMARY, RunMark } = hub();

  if (act.kind === "none") {
    return null;
  }

  if (act.kind === "clearing" || act.kind === "looking") {
    return (
      <button
        aria-busy="true"
        aria-disabled="true"
        className={`${ACTION} ${BIG}`}
        ref={button}
        type="button"
      >
        <span className="flex items-center justify-center gap-2">
          <RunMark status="running" />
          {WORKING[act.kind]}
        </span>
      </button>
    );
  }

  const isOff = act.kind === "clear" ? act.machines.length === 0 : isResting;

  return (
    <button
      aria-disabled={isOff}
      className={`${act.kind === "clear" ? PRIMARY : ACTION} ${BIG} wrap-anywhere tabular-nums`}
      onClick={() => {
        if (act.kind === "clear") {
          storageStore().clear(act.machines);
        } else if (!isResting) {
          onLook();
        }
      }}
      ref={button}
      type="button"
    >
      {act.label}
    </button>
  );
};

interface HeadProps {
  canClear: boolean;
  hero: Hero;
  looks: Looks | null;
  onLook: () => void;
}

const Head = ({ canClear, hero, looks, onLook }: HeadProps) => {
  const { FocusNext, RoleText, TEXT_LINK } = hub();

  const { act, big, canLook, sub } = hero;
  const said = useSaid(looks === null ? big : `${big}. ${looks.said}`);
  const button = useRef<HTMLButtonElement>(null);
  const isLink = canClear && canLook;
  const isResting = act.kind === "look" && looks?.isResting === true;

  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
      <FocusNext away={isLink} next={button} />
      <div className="min-w-0">
        <p className="font-heading text-2xl wrap-anywhere tabular-nums">
          {big}
        </p>
        <output className="sr-only">{said}</output>
        <p className="text-muted min-h-10 text-sm wrap-anywhere sm:min-h-5">
          {sub} {isResting ? `${looks.text}.` : null}
          {isLink ? (
            <button
              aria-disabled={looks !== null}
              className={`${TEXT_LINK} off:cursor-default off:text-muted off:no-underline`}
              onClick={() => {
                if (looks === null) {
                  onLook();
                }
              }}
              type="button"
            >
              {looks?.text ?? "Look again"}
            </button>
          ) : null}
        </p>
        {canClear ? null : (
          <p className="text-muted mt-1 text-sm">
            <RoleText ask="clean" what="Clearing space" />
          </p>
        )}
      </div>
      {canClear ? (
        <ActButton
          act={act}
          button={button}
          isResting={isResting}
          onLook={onLook}
        />
      ) : null}
    </div>
  );
};

const useFollowed = (machines: readonly Machine[]) => {
  useEffect(() => {
    for (const machine of machines) {
      storageStore().join(machine);
      storageStore().settle(machine);
    }
  }, [machines]);
};

const inOrder = (seens: readonly Seen[], order: readonly string[]) =>
  seens.toSorted(
    (a, b) => order.indexOf(a.machine.name) - order.indexOf(b.machine.name)
  );

const orderOf = (seens: readonly Seen[]) =>
  seens
    .toSorted(
      (a, b) =>
        Number(a.view.kind === "without") - Number(b.view.kind === "without") ||
        (b.machine.storage?.back ?? 0) - (a.machine.storage?.back ?? 0)
    )
    .map(({ machine }) => machine.name);

const useOrder = (seens: readonly Seen[]) => {
  const [order, setOrder] = useState(() => orderOf(seens));
  const known = new Set(order);
  const news = seens.filter(({ machine }) => !known.has(machine.name));

  if (news.length > 0) {
    setOrder([...order, ...orderOf(news)]);
  }

  return inOrder(seens, order);
};

interface StoragePageProps {
  machines: readonly Machine[];
  now: number;
}

const Many = ({
  canPick,
  now,
  seens,
}: Pick<StoragePageProps, "now"> & {
  canPick: boolean;
  seens: readonly Seen[];
}) => (
  <ul className="edge rounded-frame overflow-hidden">
    {useOrder(seens).map((seen) => (
      <StorageRow
        canPick={canPick}
        key={seen.machine.name}
        now={now}
        seen={seen}
      />
    ))}
  </ul>
);

/** What fills each machine, how much of it can come back, and one button that gets it. */
export const StoragePage = ({ machines, now }: StoragePageProps) => {
  const { EmptyCard, hrefOf, may, PageLink, RoleContext, UNDERLINED_LINK } =
    hub();

  const standings = useSyncExternalStore(
    storageStore().subscribe,
    storageStore().getStandings,
    getServerStandings
  );

  const canClear = may(use(RoleContext), "clean");
  const shown = useMemo(() => storageMachines(machines), [machines]);

  const seens = useMemo(
    () => shown.map((machine) => seenOf(machine, standings, now)),
    [now, shown, standings]
  );

  useFollowed(shown);

  if (seens.length === 0) {
    return (
      <EmptyCard>
        No machine here runs devbox yet, so none can say what fills it.{" "}
        <PageLink
          className={UNDERLINED_LINK}
          href={hrefOf({ kind: "provision" })}
        >
          New machine
        </PageLink>
      </EmptyCard>
    );
  }

  return (
    <div className="side:pt-2 mx-auto flex w-full max-w-256 flex-col gap-4 sm:gap-6">
      <Head
        canClear={canClear}
        hero={heroOf(seens)}
        looks={lookState(seens, now)}
        onLook={() => {
          storageStore().look(canLookAgain(seens));
        }}
      />
      {seens.length < MANY ? (
        seens.map((seen) => (
          <StorageCard
            canPick={canClear}
            key={seen.machine.name}
            now={now}
            seen={seen}
          />
        ))
      ) : (
        <Many canPick={canClear} now={now} seens={seens} />
      )}
    </div>
  );
};
