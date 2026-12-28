"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { Dispatch } from "react";

import { SystemMark } from "@/components/brand";
import { ARRIVE, Step } from "@/components/form";
import { PANEL, UNDERLINED_LINK } from "@/components/frame";
import { Solid, TickMark } from "@/components/icons";
import { ToolSearch } from "@/components/list";
import { RunMark } from "@/components/mark";
import { Pick, PickList } from "@/components/pick-list";
import { Clipped } from "@/components/popover";
import {
  asksOf,
  onlyAccounts,
  pickedKeys,
  setupCopy,
  setupWords,
} from "@/lib/copy-setup";
import { copyingStore, copyingTo, getServerCopyings } from "@/lib/copying";
import { countWords } from "@/lib/host";
import { accountsLike, followingOf, specLike, takesPlaceOf } from "@/lib/like";
import type { Following } from "@/lib/like";
import { osOf } from "@/lib/machines";
import type { Machine } from "@/lib/machines";
import { DEFAULTS } from "@/lib/recipe";
import { editable, getsOf } from "@/lib/sheet";
import type { Sheet, SheetEvent } from "@/lib/sheet";

const T3OS_GUIDE = "https://github.com/pingdotgg/t3os#start";
const LEAST_SEARCHED = 8;

const Comes = ({ from, sheet }: { from: Machine; sheet: Sheet }) => {
  const coming = accountsLike(from, sheet).length;
  const all = accountsLike(from, specLike(from) ?? DEFAULTS).length;

  if (all === 0) {
    return null;
  }

  if (takesPlaceOf(from, sheet)) {
    return (
      <p className="text-muted text-sm leading-normal">
        {`By the name ${from.name} the new machine takes the place of the first on this hub, and none of its accounts come. Another name keeps both, and brings them.`}
      </p>
    );
  }

  return (
    <p className="text-muted text-sm leading-normal">
      {coming === 0
        ? `None of the accounts of ${from.name} come: each needs T3 Code and its own agent there.`
        : `${countWords(coming, "account")} of ${from.name} ${coming === 1 ? "comes" : "come"} too, once the new machine has joined with T3 Code on it. No login is copied, so you sign in to ${coming === 1 ? "it" : "each one"} there.`}
    </p>
  );
};

const T3osFirst = ({ from }: { from: Machine }) =>
  osOf(from)?.t3os === undefined ? null : (
    <p className="text-muted text-sm leading-normal">
      {`${from.name} runs t3os, which devbox never installs. To have it too, run its own installer on the new machine first. It erases the whole disk. `}
      <a
        className={UNDERLINED_LINK}
        href={T3OS_GUIDE}
        rel="noreferrer"
        target="_blank"
      >
        How to install t3os
      </a>
    </p>
  );

interface LikeStepProps {
  dispatch: Dispatch<SheetEvent>;
  /** The machine picked, or null for devbox's defaults. */
  from: Machine | null;
  /** The machines that said what they have, so that a new one can start out like them. */
  machines: readonly Machine[];
  sheet: Sheet;
}

/** The step before the others: which machine of yours the new one starts out like. */
export const LikeStep = ({
  dispatch,
  from,
  machines,
  sheet,
}: LikeStepProps) => {
  const [typed, setTyped] = useState("");
  const isSearched = machines.length >= LEAST_SEARCHED;
  const word = isSearched ? typed.trim().toLowerCase() : "";

  const found = machines.filter(({ name }) =>
    name.toLowerCase().includes(word)
  );

  return (
    <Step number={1} title="Start from one you have">
      <fieldset
        className="flex min-w-0 flex-col gap-2"
        disabled={!editable(sheet)}
      >
        <legend className="sr-only">The machine it starts out like</legend>
        {isSearched ? (
          <div className="flex">
            <ToolSearch
              label="Find a machine"
              onChange={setTyped}
              value={typed}
            />
          </div>
        ) : null}
        {found.length === 0 ? (
          <p className={`${PANEL} text-muted px-3 py-2 text-sm`}>
            No machine by that name.
          </p>
        ) : (
          <PickList>
            {found.map((machine) => (
              <Pick
                key={machine.name}
                on={machine === from}
                onToggle={() => {
                  const spec = specLike(machine);

                  if (spec !== null) {
                    dispatch({ spec, like: machine.name, type: "like" });
                  }
                }}
              >
                <span className="flex min-w-0 items-baseline gap-2">
                  <span className="flex self-center">
                    <SystemMark machine={machine} />
                  </span>
                  <Clipped>{machine.name}</Clipped>
                </span>
                <span className="text-muted text-xs">
                  {setupWords(machine).join(", ")}
                </span>
              </Pick>
            ))}
          </PickList>
        )}
        <PickList>
          <Pick
            on={from === null}
            onToggle={() => {
              dispatch({ like: null, spec: DEFAULTS, type: "like" });
            }}
          >
            <span>devbox’s defaults</span>
            <span className="text-muted text-xs">{getsOf(DEFAULTS)}</span>
          </Pick>
        </PickList>
      </fieldset>
      {from === null ? null : (
        <div className={`flex flex-col gap-2 ${ARRIVE}`} key={from.name}>
          <Comes from={from} sheet={sheet} />
          <T3osFirst from={from} />
        </div>
      )}
    </Step>
  );
};

const BUSY = new Set<Following>(["adding", "ready", "waiting"]);

const FollowMark = ({ following }: { following: Following }) => {
  if (BUSY.has(following)) {
    return <RunMark status="running" />;
  }

  return following === "added" ? (
    <TickMark className="size-3" />
  ) : (
    <Solid className="size-4" name="info" />
  );
};

interface Said {
  readonly count: string;
  readonly from: Machine;
  readonly isOne: boolean;
  readonly to: Machine;
}

const saidOf = (following: Following, { count, from, isOne, to }: Said) => {
  switch (following) {
    case "added": {
      return `${count} of ${from.name} added. Now sign in to ${isOne ? "it" : "each one"} there.`;
    }

    case "adding":
    case "ready": {
      return `Adding ${count} of ${from.name}…`;
    }

    case "waiting": {
      return `${count} of ${from.name} ${isOne ? "comes" : "come"} next, once ${to.name} says that T3 Code runs there. Keep this open.`;
    }

    case "stuck": {
      return `Not every account of ${from.name} is there yet. The next page says why.`;
    }

    default: {
      return following satisfies never;
    }
  }
};

interface AccountsFollowProps {
  from: Machine;
  sheet: Sheet;
  to: Machine;
}

/**
 * Once the new machine has joined, asks it to add the accounts it was to get, and says how that goes.
 * It asks once, as soon as the machine can take them: the person asked for them when they picked the
 * machine. What stops them is for Copy a setup to say, and to ask for again.
 */
export const AccountsFollow = ({ from, sheet, to }: AccountsFollowProps) => {
  const copyings = useSyncExternalStore(
    copyingStore.subscribe,
    copyingStore.getCopyings,
    getServerCopyings
  );

  const hasAsked = useRef(false);
  const keys = accountsLike(from, sheet);
  const copying = copyingTo(copyings.get(to.name), to);
  const following = followingOf({ from, keys, to }, copying);
  const count = countWords(keys.length, "account");

  useEffect(() => {
    if (following === "ready" && !hasAsked.current) {
      hasAsked.current = true;
      const copy = onlyAccounts(setupCopy(from, to));

      copyingStore.start({
        asks: asksOf(copy, false),
        keys: pickedKeys(copy),
        to: to.name,
      });
    }
  }, [following, from, to]);

  if (keys.length === 0) {
    return null;
  }

  return (
    <span
      className={`flex items-start gap-2 text-sm ${BUSY.has(following) ? "text-muted" : "text-fg"}`}
    >
      <span className="flex h-5 w-4 shrink-0 items-center justify-center">
        <FollowMark following={following} />
      </span>
      {saidOf(following, { from, to, count, isOne: keys.length === 1 })}
    </span>
  );
};
