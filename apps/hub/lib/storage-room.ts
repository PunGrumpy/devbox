import type { MachineDisk } from "@/lib/disks";
import type { Machine, Storage } from "@/lib/machines";
import {
  backOf,
  groupsOf,
  NO_CHOICES,
  roomText,
  withoutOf,
} from "@/lib/storage";
import { goesWords } from "@/lib/storage-words";

const LEAST_BACK = 1e9;
const WARNS_AT = 0.8;
const JUST_MS = 600_000;

/**
 * That a hub can clear space on a disk that fills. `offer` says how much and of what, and is null
 * while the machine clears and right after, when the act itself says how that goes.
 */
export interface Room {
  readonly offer: string | null;
}

const isJust = (last: Storage["last"], now: number) =>
  last !== null && now - Date.parse(last.at) < JUST_MS;

const endsWarning = (back: number, { total, used }: MachineDisk) =>
  used >= total * WARNS_AT && used - back < total * WARNS_AT;

/**
 * What can come back on `disk` of `machine`, where that is enough to say so there: 1 GB, or less when
 * it ends the warning. Null for a disk that does not hold the home directory, which is where all that
 * devbox clears lies.
 */
export const roomOn = (machine: Machine, disk: MachineDisk, now: number) => {
  const { storage, vitals } = machine;

  if (
    storage === undefined ||
    withoutOf(machine) !== null ||
    vitals?.disk.total !== disk.total
  ) {
    return null;
  }

  if (storage.state === "clearing" || isJust(storage.last, now)) {
    return { offer: null } satisfies Room;
  }

  const groups = groupsOf(storage.goes);
  const back = backOf(storage, NO_CHOICES, null);

  return groups.length > 0 && (back >= LEAST_BACK || endsWarning(back, disk))
    ? ({
        offer: `${roomText(back)} can come back: ${goesWords(groups)}.`,
      } satisfies Room)
    : null;
};
