import { z } from "zod";

import { askOnce } from "@/lib/ask-once";
import type { FetchLike } from "@/lib/auth";
import type { BackupPlace } from "@/lib/backup-place";
import type { BackupSetup } from "@/lib/machines";
import { jsonIn, opPath, settle } from "@/lib/ops";
import { BACKUP_SETTINGS, canSeal, seal } from "@/lib/seal";
import { WAIT_MS } from "@/lib/wait";

const HTTP_OK = 200;
const HTTP_ACCEPTED = 202;

const startedSchema = z.object({ run: z.string().min(1) });

const runIn = (status: number, body: string) =>
  status === HTTP_ACCEPTED
    ? (startedSchema.safeParse(jsonIn(body)).data?.run ?? null)
    : null;

const post = async (
  machine: string,
  body: Readonly<Record<string, string>>,
  request: FetchLike
) =>
  await request(opPath(machine, "backup-memory"), {
    body: JSON.stringify(body),
    cache: "no-store",
    headers: { "content-type": "application/json" },
    method: "POST",
    signal: AbortSignal.timeout(WAIT_MS["backup-memory"]),
  });

const mayHave = (machine: string, what: string) =>
  `${machine} may have ${what}. Its row on Backups shows within a minute whether it did.`;

const refused = (message: string) =>
  ({ message, ok: false, signedOut: false }) as const;

/** A machine to turn backups on for, and the key it reports for sealing new settings to. */
export interface SealedTo extends Pick<BackupSetup, "sealTo"> {
  readonly name: string;
}

const settingsFor = async ({ name, sealTo }: SealedTo, place: BackupPlace) => {
  if (!canSeal()) {
    return refused(
      "A browser seals settings only on a page opened over HTTPS or on localhost. Open the hub at such an address."
    );
  }

  if (sealTo === undefined) {
    return refused(
      `${name} reported no key to seal the settings to. Its disk may be full.`
    );
  }

  try {
    const settings = await seal(sealTo, BACKUP_SETTINGS, JSON.stringify(place));

    return { settings, ok: true } as const;
  } catch {
    return refused(`This page could not seal the settings to ${name}'s key.`);
  }
};

/**
 * Has a machine back up what its agents remember each night, to `place`, or to where it did before
 * where that is null. The place is sealed here, so what leaves this page opens only on that machine.
 * The answer is the id of the run that sets it up.
 */
export const requestTurnOn = async (
  machine: SealedTo,
  place: BackupPlace | null,
  request: FetchLike = askOnce
) => {
  const { name } = machine;
  const sealed = place === null ? null : await settingsFor(machine, place);

  if (sealed?.ok === false) {
    return sealed;
  }

  return await settle(
    post(
      name,
      sealed === null
        ? { act: "turn-on" }
        : { act: "turn-on", settings: sealed.settings },
      request
    ),
    (status, _, body) => runIn(status, body),
    `${name} did not turn its backups on.`,
    mayHave(name, "started")
  );
};

/** Has a machine start the backup its nightly timer starts. */
export const requestMemoryBackup = async (
  machine: string,
  request: FetchLike = askOnce
) =>
  await settle(
    post(machine, { act: "run" }, request),
    (status) => (status === HTTP_ACCEPTED ? machine : null),
    `${machine} did not start the backup.`,
    mayHave(machine, "started it")
  );

/** Has a machine bring a snapshot back into a new folder. The answer is the id of the run that does. */
export const requestMemoryRestore = async (
  machine: string,
  snapshot: string,
  request: FetchLike = askOnce
) =>
  await settle(
    post(machine, { act: "restore", snapshot }, request),
    (status, _, body) => runIn(status, body),
    `${machine} did not bring the backup back.`,
    `${machine} may have started. Activity on its page shows whether a run did.`
  );

/** Has a machine back up no more. Its settings, its password and every backup stay. */
export const requestTurnOff = async (
  machine: string,
  request: FetchLike = askOnce
) =>
  await settle(
    post(machine, { act: "turn-off" }, request),
    (status) => (status === HTTP_OK ? machine : null),
    `${machine} did not turn its backups off.`,
    mayHave(machine, "turned them off")
  );
