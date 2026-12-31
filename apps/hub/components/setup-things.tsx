"use client";

import { Logo } from "@/components/logo";
import { OwnerPicture } from "@/components/owner-picture";
import { Clipped } from "@/components/popover";
import { appOf } from "@/lib/agents";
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
