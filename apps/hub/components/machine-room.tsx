import { use, useRef } from "react";

import type { ClearButton } from "@/components/clear-button";
import { DiskBar } from "@/components/storage-bar";
import { hub } from "@/components/storage-hub";
import type { Room } from "@/components/use-room";
import { ago } from "@/lib/machines";
import type { Machine, Storage } from "@/lib/machines";
import { allBack, groupsOf, isLately, NOT_LOADED } from "@/lib/storage-brief";
import {
  canComeBack,
  filledOf,
  NOTHING_TO_CLEAR,
  nothingOn,
  rowWords,
  stateOf,
} from "@/lib/storage-fill";

const NO_WORDS = {
  big: "Storage did not load",
  sub: "Reload the page to see it.",
  trouble: null,
};

const reportedKind = (storage: Storage, now: number) =>
  stateOf(storage, {
    isLooking: storage.state === "looking",
    isShown: isLately(storage, now),
  });

const readyWords = ({ name, storage }: Machine, now: number) => {
  const { at = null, back = 0, goes = [] } = storage ?? {};
  const groups = groupsOf(goes);

  if (groups.length === 0) {
    return { big: NOTHING_TO_CLEAR, sub: nothingOn(name), trouble: null };
  }

  const comes = allBack({ back, goes });

  const isSized =
    comes > 0 ||
    !groups.some((group) => group.goes.some((each) => each.back === null));

  const looked = at === null ? "" : ` Looked ${ago(at, now)}.`;

  return {
    big: canComeBack(comes, isSized),
    sub: `${rowWords(groups)}.${looked}`,
    trouble: null,
  };
};

const wordsIn = (
  { canClear, drawn, hasFailed, kind }: Room,
  machine: Machine,
  now: number
) => {
  const ready = kind === "ready" ? readyWords(machine, now) : null;

  if (drawn === null) {
    return ready ?? (hasFailed ? NO_WORDS : null);
  }

  const words = drawn.code.wordsOf(drawn.seen);

  return canClear && ready !== null ? { ...words, sub: ready.sub } : words;
};

const filledIn = ({ drawn }: Room, machine: Machine, now: number) => {
  const { storage } = machine;

  if (drawn !== null || storage === undefined) {
    return drawn?.seen.filled ?? null;
  }

  const kind = reportedKind(storage, now);
  const last = kind === "cleared" ? storage.last : null;

  return filledOf(
    machine,
    kind === "ready" ? allBack(storage) : 0,
    last === null ? null : { last, isJust: false, was: null }
  );
};

export interface MachineRoomProps {
  ClearButton: typeof ClearButton;
  /** Whether something above already offers to clear its space. */
  isOffered: boolean;
  machine: Machine;
  now: number;
  room: Room;
}

/** How a machine's disk is filled and what can come back on it, on its own page. */
export const MachineRoom = ({
  ClearButton: Button,
  isOffered,
  machine,
  now,
  room,
}: MachineRoomProps) => {
  const {
    ACTION,
    FocusNext,
    hrefOf,
    may,
    PageLink,
    QUIET_LINK,
    Refusal,
    RoleContext,
    Section,
    Word,
  } = hub();

  const next = useRef<HTMLDivElement>(null);
  const role = use(RoleContext);
  const words = wordsIn(room, machine, now);
  const filled = filledIn(room, machine, now);

  const trouble = words?.trouble ?? (room.hasFailed ? NOT_LOADED : null);

  const hasButton =
    may(role, "clean") &&
    !isOffered &&
    room.kind === "ready" &&
    groupsOf(machine.storage?.goes ?? []).length > 0;

  return (
    <Section
      action={
        <PageLink className={QUIET_LINK} href={hrefOf({ kind: "storage" })}>
          View storage
        </PageLink>
      }
      title="Storage"
    >
      <FocusNext away={hasButton} next={next} />
      <div className="flex flex-col gap-4">
        {filled === null ? null : <DiskBar filled={filled} />}
        <div className="flex items-center justify-between gap-4">
          <div
            aria-busy={words === null}
            aria-live={isOffered ? "off" : "polite"}
            className="min-w-0 outline-none"
            ref={next}
            tabIndex={-1}
          >
            <p className="text-sm tabular-nums">
              {words?.big ?? <Word letters={20} />}
            </p>
            <p className="text-muted min-h-8 text-xs wrap-anywhere sm:min-h-4">
              {words?.sub ?? <Word letters={36} />}
            </p>
          </div>
          {hasButton ? <Button className={ACTION} room={room} /> : null}
        </div>
        {trouble === null ? null : (
          <p className="text-sm">
            <Refusal>{trouble}</Refusal>
          </p>
        )}
      </div>
    </Section>
  );
};
