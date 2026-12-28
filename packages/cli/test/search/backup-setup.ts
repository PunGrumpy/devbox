import { existsSync, readdirSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";

import { stopBackupsHere } from "@devbox/daemon/backup-here.ts";
import { repositoryIn, SETUP_CODES } from "@devbox/machine/backup-settings.ts";
import type { BackupPlace } from "@devbox/machine/backup-settings.ts";
import { backupPaths } from "@devbox/machine/backup.ts";

import { envFile } from "../support/backup.ts";
import { write } from "../support/files.ts";
import { runWith, up } from "../support/run.ts";
import type { Trouble } from "../support/run.ts";
import {
  backUpOn,
  backupsOn,
  emptyStorage,
  machineReaching,
  PLACE,
  quickUp,
  sealedFor,
  settingsOn,
  setUpInTrouble,
} from "../support/storage.ts";
import { firstBroken } from "./search.ts";
import type { Random, Search } from "./search.ts";

const FOLDERS = ["edge-7", "edge-8"] as const;

const PASSWORDS = ["a-first-word", "a-second-word", "a-third-word"] as const;

const HAND_WORD = "a-word-by-hand";

const BY_HAND = {
  ...PLACE,
  folder: "by-hand",
  password: HAND_WORD,
} satisfies BackupPlace;

const MOST_STEPS_IN = 40;

interface TurnOn {
  readonly do: "turn on";
  readonly folder: (typeof FOLDERS)[number];
  readonly password: (typeof PASSWORDS)[number];
  /** Whether the storage takes the keys. */
  readonly isOpen: boolean;
  /** Which of the settings that were sealed before it is sent once more, or null for new ones. */
  readonly again: number | null;
  readonly trouble: Trouble | null;
}

const BARE = [
  "back up",
  "devbox up",
  "set up by hand",
  "turn off",
  "turn on with what was kept",
] as const;

interface Bare {
  readonly do: (typeof BARE)[number];
}

type Step = Bare | TurnOn;

const troubleIn = (random: Random) =>
  random.chance(0.5)
    ? null
    : ({
        at: 1 + random.int(MOST_STEPS_IN),
        half: random.chance(0.5),
        how: random.pick(["fail", "kill"]),
      } satisfies Trouble);

const turningOn = (random: Random) =>
  ({
    do: "turn on",
    folder: random.pick(FOLDERS),
    again: random.chance(0.3) ? random.int(4) : null,
    isOpen: random.chance(0.8),
    password: random.pick(PASSWORDS),
    trouble: troubleIn(random),
  }) satisfies TurnOn;

const bare = (random: Random) => ({ do: random.pick(BARE) }) satisfies Bare;

const filesIn = (dir: string) =>
  existsSync(dir)
    ? readdirSync(dir)
        .filter((name) => /^(?:env|restic-password)(?:-[\dT-]+)?$/u.test(name))
        .map(
          (name) => [name, readFileSync(path.join(dir, name), "utf-8")] as const
        )
    : [];

const TRIED_FIRST: ReadonlySet<number> = new Set([
  SETUP_CODES.unopened,
  SETUP_CODES["no-tools"],
  SETUP_CODES["no-answer"],
  SETUP_CODES["keys-refused"],
  SETUP_CODES["no-bucket"],
  SETUP_CODES["wrong-password"],
  SETUP_CODES.storage,
]);

/**
 * However often the hub turns a machine's backups on and off, with settings that open or do not, sent
 * once or again, and wherever a run of it dies or a step of it fails, the machine names a repository
 * its password opens, or none. No password file and no settings that named a repository are ever
 * lost. Settings that did not open change nothing, sealed settings are kept once, and what was turned
 * off stays off until someone turns it on.
 */
export const backupSetup: Search<Step> = {
  steps: (random) =>
    Array.from({ length: 2 + random.int(7) }, () =>
      random.chance(0.4) ? turningOn(random) : bare(random)
    ),

  broken: async (steps) => {
    const storage = emptyStorage();
    const m = machineReaching(storage);
    const { dir } = backupPaths(m.home);
    const passwords = new Map<string, string>();
    const named = new Set<string>();
    const sealed: string[] = [];
    const kept = new Set<string>();
    let isOff = false;
    quickUp(m);

    const settled = () => {
      const settings = settingsOn(m);

      return (settings.repository ?? "") === ""
        ? "none"
        : JSON.stringify(settings);
    };

    const look = () => {
      const files = new Map(filesIn(dir));
      const texts = new Set(files.values());

      for (const [name, text] of passwords) {
        if (files.get(name) !== text) {
          return "a password file was changed or lost";
        }
      }

      for (const text of named) {
        if (!texts.has(text)) {
          return "settings that named a repository were lost";
        }
      }

      for (const [name, text] of files) {
        if (name.startsWith("restic-password")) {
          passwords.set(name, text);
        } else if (/^RESTIC_REPOSITORY=./mu.test(text)) {
          named.add(text);
        }
      }

      const { password, repository } = settingsOn(m);

      if (repository === undefined || repository === "") {
        return null;
      }

      const folder = storage.buckets
        .get(PLACE.bucket)
        ?.get(repository.split("/").at(-1) ?? "");

      return folder?.password === password
        ? null
        : "the settings that are kept do not open the repository they name";
    };

    const turnOn = async (step: TurnOn) => {
      const place = { ...PLACE, folder: step.folder, password: step.password };
      const before = settled();

      const earlier = step.again === null ? undefined : sealed[step.again];
      const settings = earlier ?? (await sealedFor(m, place));

      sealed.push(settings);
      storage.keys.set(PLACE.keyId, {
        mayWrite: step.isOpen,
        secret: PLACE.secret,
      });

      const { code } = await setUpInTrouble(
        m,
        settings,
        step.trouble ?? undefined
      );

      m.processes = [];
      storage.keys.set(PLACE.keyId, { mayWrite: true, secret: PLACE.secret });
      const after = settled();

      if (after !== before && kept.has(settings)) {
        return "the same sealed settings were kept twice";
      }

      if (after !== before) {
        kept.add(settings);
      }

      if (code !== null && TRIED_FIRST.has(code) && after !== before) {
        return "settings that did not open were kept";
      }

      if (code === 0) {
        const { off, timer } = await backupsOn(m);
        isOff = false;

        return off || timer !== "on"
          ? "a setup that worked left them off"
          : null;
      }

      isOff &&= existsSync(backupPaths(m.home).turnedOff);

      return null;
    };

    const play = async (step: Step) => {
      switch (step.do) {
        case "turn on": {
          return (await turnOn(step)) ?? look();
        }

        case "turn on with what was kept": {
          const { code } = await setUpInTrouble(m, "");
          isOff &&= code !== 0;

          return look();
        }

        case "turn off": {
          const { value } = await runWith(m, stopBackupsHere(m.home));
          isOff = value;

          return look();
        }

        case "back up": {
          await backUpOn(m);

          return look();
        }

        case "devbox up": {
          await up(m);
          const { timer } = await backupsOn(m);

          return isOff && timer === "on"
            ? "devbox up turned on what someone turned off"
            : look();
        }

        case "set up by hand": {
          const file = path.join(dir, "restic-password");

          if (existsSync(file) || named.size > 0) {
            return null;
          }

          write(file, `${BY_HAND.password}\n`);
          storage.buckets.get(BY_HAND.bucket)?.set(BY_HAND.folder, {
            password: BY_HAND.password,
            snapshots: [],
          });
          envFile(
            m.home,
            [
              `RESTIC_REPOSITORY=${repositoryIn(BY_HAND)}`,
              `RESTIC_PASSWORD_FILE=${file}`,
              `AWS_ACCESS_KEY_ID=${BY_HAND.keyId}`,
              `AWS_SECRET_ACCESS_KEY=${BY_HAND.secret}`,
              "",
            ].join("\n")
          );

          return look();
        }

        default: {
          return step satisfies never;
        }
      }
    };

    try {
      return await firstBroken(steps, play);
    } finally {
      rmSync(m.base, { force: true, recursive: true });
    }
  },
};
