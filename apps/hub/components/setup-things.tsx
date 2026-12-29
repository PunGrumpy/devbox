"use client";

import type { KeyboardEvent } from "react";
import { useState } from "react";

import { Logo } from "@/components/logo";
import { Clipped } from "@/components/popover";
import { OwnerPicture } from "@/components/skills";
import { appOf } from "@/lib/agents";
import { stopAfter } from "@/lib/one-stop";
import type { Stop } from "@/lib/one-stop";
import { calledOf, repoWords } from "@/lib/setups-view";

import { accountOf } from "../../../packages/machine/src/setup";
import type { Thing, ThingId } from "../../../packages/machine/src/setup";

const SIZE = 16;

/** The mark of a thing: the agent of an account, who writes a skill, and else its own. */
export const ThingMark = ({ thing }: { thing: ThingId }) => {
  const { id, kind } = thing;

  if (kind === "skill") {
    return (
      <span className="flex w-6 shrink-0 justify-center">
        <OwnerPicture lit owner={id.split("/")[0] ?? id} />
      </span>
    );
  }

  const mark = kind === "account" ? appOf(accountOf(id).driver) : id;

  return <Logo id={mark} name={mark} size={SIZE} slot />;
};

/** A thing by its name, and a skill with its repo under it. */
export const ThingName = ({ on, thing }: { on?: string; thing: Thing }) => {
  const under = [repoWords(thing), on === undefined ? null : `on ${on}`]
    .filter((part) => part !== null)
    .join(", ");

  return (
    <span className="flex min-w-0 flex-col">
      <Clipped className="text-sm">{calledOf(thing)}</Clipped>
      {under === "" ? null : (
        <Clipped className="text-muted text-xs">{under}</Clipped>
      )}
    </span>
  );
};

const isPlain = ({
  altKey,
  ctrlKey,
  metaKey,
  shiftKey,
}: KeyboardEvent<HTMLElement>) => !altKey && !ctrlKey && !metaKey && !shiftKey;

const onKeyDownCapture = (event: KeyboardEvent<HTMLElement>) => {
  const { currentTarget, key, target } = event;

  const stop =
    target instanceof HTMLElement
      ? target.closest<HTMLElement>("[data-stop]")
      : null;

  if (
    stop === null ||
    !isPlain(event) ||
    stop.getAttribute("aria-expanded") === "true"
  ) {
    return;
  }

  const stops = [...currentTarget.querySelectorAll<HTMLElement>("[data-stop]")];

  const next = stopAfter(
    key,
    stops.map((each) => each.getBoundingClientRect()),
    stops.indexOf(stop)
  );

  if (next !== null) {
    event.preventDefault();
    event.stopPropagation();
    stops[next]?.focus();
  }
};

/**
 * Makes the buttons of a list one stop for Tab, which the arrow keys, Home and End move between. Each
 * button takes what `stopAt` gives for its key. An open menu keeps its own keys.
 */
export const useOneStop = (keys: readonly string[]) => {
  const [last, setLast] = useState<string | null>(null);
  const current = last !== null && keys.includes(last) ? last : keys[0];

  return {
    onKeyDownCapture,
    stopAt: (key: string) =>
      ({
        "data-stop": key,
        onFocus: () => {
          setLast(key);
        },
        tabIndex: key === current ? 0 : -1,
      }) satisfies Stop,
  };
};

export type StopAt = (key: string) => Stop;
