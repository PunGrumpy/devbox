"use client";

import { useId, useLayoutEffect, useRef, useState } from "react";

import { hub } from "@/components/has-hub";
import { Face } from "@/components/has-parts";
import { fullNameOf, namesTwice } from "@/lib/add-picks";
import { countText } from "@/lib/count";
import {
  calledOf,
  isWholeRepo,
  repoIn,
  repoWords,
  thingKey,
} from "@/lib/setups-view";

import { accountOf } from "../../../packages/machine/src/setup";
import type { Thing } from "../../../packages/machine/src/setup";

const LOGO = 14;

interface AddMarkProps {
  size?: number;
  thing: Thing;
}

/**
 * The mark of a thing that is not on the page's own machine. A skill has the first letters of its repo
 * and no picture, since a picture would tell another site whose skills a person has.
 */
export const AddMark = ({ size = LOGO, thing }: AddMarkProps) => {
  const { appOf, Logo } = hub();
  const { id, kind } = thing;

  if (kind === "skill") {
    return <Face repo={repoIn(thing)} />;
  }

  const mark = kind === "account" ? appOf(accountOf(id).driver) : id;

  return <Logo id={mark} name={calledOf(thing)} size={size} slot />;
};

interface ThingChipsProps {
  /** How many show before a person asks for the rest. */
  few?: number;
  label: string;
  onTakeOut: (thing: Thing) => void;
  /** Gives the keyboard a place as the last one goes out. */
  onEmpty: () => void;
  things: readonly Thing[];
}

/** Some things, each with a button that takes it out again. The keyboard goes on to the next one. */
export const ThingChips = ({
  few = Infinity,
  label,
  onEmpty,
  onTakeOut,
  things,
}: ThingChipsProps) => {
  const { Clipped, CloseIcon, SMALL_ACTION } = hub();
  const id = useId();
  const list = useRef<HTMLUListElement>(null);
  const next = useRef<number | null>(null);
  const [isOpen, setIsOpen] = useState(false);
  const twice = namesTwice(things);
  const isShort = !isOpen && things.length > few + 1;
  const shown = isShort ? things.slice(0, few) : things;

  useLayoutEffect(() => {
    if (next.current === null) {
      return;
    }

    const buttons = [
      ...(list.current?.querySelectorAll<HTMLElement>("[data-out]") ?? []),
    ];

    buttons[Math.min(next.current, buttons.length - 1)]?.focus();
    next.current = null;
  });

  return (
    <ul
      aria-label={label}
      className="flex min-w-0 flex-wrap gap-2"
      id={id}
      ref={list}
    >
      {shown.map((thing, at) => {
        const name = calledOf(thing);
        const isClear = !twice.has(name) && !isWholeRepo(thing);
        const repo = isClear ? null : repoWords(thing);

        return (
          <li
            className="dense bg-fg/4 rounded-chip flex h-7 max-w-full min-w-0 items-center gap-2 pl-2 text-sm"
            key={thingKey(thing)}
          >
            <AddMark thing={thing} />
            <Clipped>{name}</Clipped>{" "}
            {repo === null ? null : (
              <Clipped className="text-muted text-xs">{repo}</Clipped>
            )}
            <button
              aria-label={`Take ${fullNameOf(thing)} out`}
              className="text-muted hover:text-fg hover:bg-fg/8 rounded-chip relative grid size-7 shrink-0 cursor-pointer place-items-center transition-[color,background-color] duration-(--speed-quick) pointer-coarse:after:absolute pointer-coarse:after:-inset-1"
              data-out
              onClick={() => {
                next.current = at;
                onTakeOut(thing);

                if (things.length === 1) {
                  onEmpty();
                }
              }}
              type="button"
            >
              <CloseIcon className="size-2.5" />
            </button>
          </li>
        );
      })}
      {isShort ? (
        <li>
          <button
            aria-controls={id}
            aria-label={`Show ${countText(things.length - few)} more of ${label.toLowerCase()}`}
            className={SMALL_ACTION}
            onClick={() => {
              next.current = few;
              setIsOpen(true);
            }}
            type="button"
          >
            {`${countText(things.length - few)} more`}
          </button>
        </li>
      ) : null}
    </ul>
  );
};
