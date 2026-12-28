import { z } from "zod";

import type { BackupSetup, Machine } from "@/lib/machines";

import { newSealKey } from "../../dev/unseal";
import type { Asked } from "./live-page";
import { machine } from "./machine";

/** What `devbox backup setup` prints as it goes well. */
export const SETUP_LINES = [
  "backups: opened the settings",
  "backups: the storage takes backups from this machine",
  "backups: kept the settings",
  "backups: started the first backup",
];

const HTTP_ACCEPTED = 202;
const HTTP_OK = 200;

const askSchema = z.object({
  act: z.string(),
  settings: z.string().optional(),
  snapshot: z.string().optional(),
});

type Ask = z.infer<typeof askSchema> & { readonly machine: string };

interface Ran {
  readonly code: number;
  readonly lines: readonly string[];
}

const RAN = { code: 0, lines: SETUP_LINES } satisfies Ran;

const logOf = ({ code, lines }: Ran) => ({
  code,
  lines,
  endedAt: "2026-12-02T10:01:00Z",
  from: 0,
  live: null,
  more: false,
  next: 100,
  status: code === 0 ? "ok" : "failed",
});

const PATH = /^\/api\/machines\/(?<name>[^/]+)\/(?<what>backup-memory|log)$/u;

/**
 * A hub whose machines take what the page asks about the backups of agent memory: each ask in
 * `asks`, and all that was sent to any address in `sent`. A machine's run ends as `ends` says it, or
 * well, and one in `refuses` takes nothing.
 */
export const memoryHub = () => {
  const asks: Ask[] = [];
  const ends = new Map<string, Ran>();
  const refuses = new Map<string, string>();
  const sent: string[] = [];

  const answers = async (path: string, { body, method, url }: Asked) => {
    await Promise.resolve();
    sent.push(`${method} ${url} ${body}`);

    const { name = "", what } = PATH.exec(path)?.groups ?? {};

    if (what === "log") {
      return {
        body: JSON.stringify(logOf(ends.get(name) ?? RAN)),
        status: HTTP_OK,
      };
    }

    if (what === undefined) {
      return null;
    }

    const ask = askSchema.parse(JSON.parse(body));
    const refusal = refuses.get(name);

    asks.push({ ...ask, machine: name });

    if (refusal !== undefined) {
      return { body: JSON.stringify({ error: refusal }), status: 409 };
    }

    return {
      body: JSON.stringify(
        ask.act === "turn-on" || ask.act === "restore"
          ? { asked: true, run: `run-${asks.length}` }
          : { asked: true }
      ),
      status: ask.act === "turn-off" ? HTTP_OK : HTTP_ACCEPTED,
    };
  };

  return {
    answers,
    asks,
    ends,
    refuses,
    sent,
    forget: () => {
      asks.length = 0;
      sent.length = 0;
      ends.clear();
      refuses.clear();
    },
  };
};

const HOUR_MS = 3_600_000;

/** The time `hours` before now. */
export const hoursAgo = (hours: number) =>
  new Date(Date.now() - hours * HOUR_MS).toISOString();

/** The key each made-up machine here opens settings with. */
export const SEAL_KEY = newSealKey();

/** A machine that can back up what its agents remember, and does not yet. */
export const bare = (name: string, own: Partial<Machine> = {}) =>
  machine(name, {
    backupSetup: {
      off: false,
      place: null,
      running: false,
      sealTo: SEAL_KEY.sealTo,
      snapshots: [],
      takes: [],
      timer: "off",
      why: null,
    },
    ...own,
  });

/** A machine whose last backup of what its agents remember worked. */
export const backedUp = (
  name: string,
  setup: Partial<BackupSetup> = {},
  own: Partial<Machine> = {}
) =>
  machine(name, {
    backup: { at: hoursAgo(6), last: "ok" },
    backupSetup: {
      off: false,
      place: "r2",
      running: false,
      sealTo: SEAL_KEY.sealTo,
      snapshots: [
        { at: hoursAgo(6), bytes: 48e6, id: "1a2b3c4d" },
        { at: hoursAgo(30), bytes: 47e6, id: "5e6f7a8b" },
      ],
      takes: ["claude"],
      timer: "on",
      why: null,
      ...setup,
    },
    ...own,
  });
