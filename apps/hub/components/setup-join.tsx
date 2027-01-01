"use client";

import { useMemo, useState } from "react";

import { DotDialog } from "@/components/dotfiles-dialog";
import {
  ACTION,
  BusyLabel,
  PANEL,
  PRIMARY,
  UNDERLINED_LINK,
} from "@/components/frame";
import { Refusal, SeverityMark } from "@/components/mark";
import { PageLink } from "@/components/page-link";
import { Clipped } from "@/components/popover";
import { useEdit } from "@/components/setup-acts";
import { Ticked } from "@/components/ticked";
import { useOneStop } from "@/components/use-one-stop";
import { countWords } from "@/lib/host";
import type { Machine } from "@/lib/machines";
import { useMay } from "@/lib/my-role";
import { hrefOf } from "@/lib/route";
import { chipWords, sharedWords } from "@/lib/setups-form";
import { handOut } from "@/lib/setups-giving";
import { freeOf, joinedIn, joinedWords, joiningAll } from "@/lib/setups-second";
import { tell } from "@/lib/setups-takers";
import { setupOf } from "@/lib/setups-view";

import type { Setup } from "../../../packages/machine/src/setup";

interface SetupJoinProps {
  /** The machine it opens with, or null. */
  first: string | null;
  machines: readonly Machine[];
  now: number;
  onClose: () => void;
  setup: Setup;
  setups: readonly Setup[];
}

const addLabel = (joined: readonly Machine[]) => {
  const [only] = joined;

  return only !== undefined && joined.length === 1
    ? `Add ${only.name}`
    : `Add ${countWords(joined.length, "machine")}`;
};

const firstPicked = (free: readonly Machine[], first: string | null) => {
  const [only] = free;

  const named = free.find(
    ({ name }) => name.toLowerCase() === first?.toLowerCase()
  );

  const start = named ?? (free.length === 1 ? only : undefined);

  return new Set(start === undefined ? [] : [start.name]);
};

const takenWords = (taken: readonly Machine[], setups: readonly Setup[]) =>
  taken
    .map(({ name }) => `${name} is in ${setupOf(setups, name)?.name ?? "one"}.`)
    .join(" ");

/** Asks which machines share the setup too, and says what each of them would get. */
export const SetupJoin = ({
  first,
  machines,
  now,
  onClose,
  setup,
  setups,
}: SetupJoinProps) => {
  const mayEnroll = useMay()("enroll");
  const { isSending, send, why } = useEdit(setup.id);
  const free = freeOf(machines, setups);
  const isFree = new Set(free);

  const taken = machines.filter(
    (machine) =>
      !isFree.has(machine) &&
      !setup.machines.some(
        ({ name }) => name.toLowerCase() === machine.name.toLowerCase()
      )
  );

  const [picked, setPicked] = useState<ReadonlySet<string>>(() =>
    firstPicked(free, first)
  );

  const { onKeyDownCapture, stopAt } = useOneStop(free.map(({ name }) => name));

  const { about, edit, joined, told } = useMemo(() => {
    const all = freeOf(machines, setups).filter(({ name }) => picked.has(name));
    const next = joiningAll(setup, all, machines);

    const gets = tell(next.setup, machines, {
      on: all.map(({ name }) => name),
    });

    return {
      about: joinedIn(next.setup, machines, gets),
      edit: next.edit,
      joined: all,
      told: gets,
    };
  }, [machines, picked, setup, setups]);

  const join = async () => {
    const kept = await send(edit, sharedWords(joined));

    if (kept !== null) {
      void handOut(told, kept);
      onClose();
    }
  };

  return (
    <DotDialog
      foot={
        free.length === 0 ? (
          <button className={ACTION} onClick={onClose} type="button">
            Close
          </button>
        ) : (
          <button
            aria-busy={isSending}
            aria-disabled={isSending || joined.length === 0}
            className={PRIMARY}
            onClick={() => {
              if (!isSending && joined.length > 0) {
                void join();
              }
            }}
            type="button"
          >
            <BusyLabel
              busy={isSending}
              idle={addLabel(joined)}
              working="Saving…"
            />
          </button>
        )
      }
      isByAddress
      isHeld={isSending}
      onClose={onClose}
      title={`Add a machine to ${setup.name}`}
    >
      <div className="flex min-h-0 flex-col gap-4 overflow-y-auto p-4 pt-2 text-sm">
        {free.length === 0 ? (
          <p className="text-muted">
            Every machine of this hub is in a setup.{" "}
            {mayEnroll ? (
              <PageLink
                className={UNDERLINED_LINK}
                href={hrefOf({ kind: "provision" })}
              >
                Add one to this hub
              </PageLink>
            ) : null}
          </p>
        ) : (
          <ul
            className={`${PANEL} divide-line shrink-0 divide-y overflow-hidden`}
            onKeyDownCapture={onKeyDownCapture}
          >
            {free.map((machine) => {
              const { name } = machine;
              const isOn = picked.has(name);
              const what = isOn ? about.get(name) : undefined;

              return (
                <li key={name}>
                  <Ticked
                    className="min-h-13 gap-3 px-3 py-2"
                    isOn={isOn}
                    onToggle={() => {
                      const after = new Set(picked);

                      if (!after.delete(name)) {
                        after.add(name);
                      }

                      setPicked(after);
                    }}
                    stop={stopAt(name)}
                  >
                    <span className="flex min-w-0 flex-1 flex-col">
                      <Clipped className="font-heading">{name}</Clipped>
                      <span className="text-muted text-xs wrap-anywhere">
                        {what === undefined
                          ? chipWords(machine, setups, now)
                          : joinedWords(name, what)}
                      </span>
                    </span>
                  </Ticked>
                </li>
              );
            })}
          </ul>
        )}
        {taken.length === 0 ? null : (
          <p className="text-muted text-xs wrap-anywhere">
            {`${takenWords(taken, setups)} A machine is in one setup at a time.`}
          </p>
        )}
        {free.length === 0 ? null : (
          <p className="text-muted">Nothing comes off any machine.</p>
        )}
        {told.again === null ? null : (
          <p className="text-muted wrap-anywhere">{told.again}</p>
        )}
        {told.ends === null ? null : (
          <p className="flex items-start gap-2">
            <SeverityMark severity="warning" />
            <span className="min-w-0 wrap-anywhere">{told.ends}</span>
          </p>
        )}
        {why === null ? null : (
          <p>
            <Refusal>{why}</Refusal>
          </p>
        )}
      </div>
    </DotDialog>
  );
};
