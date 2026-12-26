import type { MachineState, Snapshot } from "@devbox/machine/snapshot.ts";

import { backupSentence } from "./backups.ts";
import type { BackupNotice } from "./backups.ts";
import { own } from "./own.ts";
import { programSentence } from "./programs.ts";
import type { ProgramNotice } from "./programs.ts";
import { projectSentence } from "./project-troubles.ts";
import type { ProjectNotice } from "./project-troubles.ts";
import { unitSentence } from "./units.ts";
import type { UnitNotice } from "./units.ts";
import { usageSentence } from "./usage.ts";
import type { UsageNotice } from "./usage.ts";

/** A machine that was said to be offline: when that was said, and when it was last said again. */
export interface Down {
  readonly since: string;
  readonly told: string;
}

/** What has been said about each machine, and what has been seen since but not yet said. */
export interface Watch {
  readonly announced: Readonly<Record<string, MachineState>>;
  readonly pending: Readonly<
    Record<string, { readonly state: MachineState; readonly samples: number }>
  >;
  readonly down: Readonly<Record<string, Down>>;
}

/**
 * A change of state that has held, a reminder that a machine is still offline, a check the hub
 * could not save, a program that needs its user, a disk, memory or load that has run high, a unit
 * that keeps restarting, backups that fail or stop, or a project that stops answering or whose
 * release or backup fails.
 */
export type Notice =
  | { readonly kind: "unsaved"; readonly at: string }
  | {
      readonly kind: "change";
      readonly machine: string;
      readonly from: MachineState;
      readonly to: MachineState;
      readonly at: string;
    }
  | {
      readonly kind: "reminder";
      readonly machine: string;
      readonly since: string;
      readonly at: string;
    }
  | ProgramNotice
  | UsageNotice
  | UnitNotice
  | BackupNotice
  | ProjectNotice;

const HOLD_SAMPLES = 2;

const REMIND_MS = 30 * 60 * 1000;

interface Said {
  [machine: string]: MachineState;
}

interface StillDown {
  [machine: string]: Down;
}

const remindAt = (down: Down) => Date.parse(down.told) + REMIND_MS;

/**
 * A change of state is announced once it has held for two samples in a row, since one missed probe
 * is not news. The first sample of a machine sets its baseline and says nothing. A machine missing
 * from a sample keeps what was last said about it. A machine that stays offline is mentioned again
 * every 30 minutes until it comes back.
 */
export const nextWatch = (previous: Watch | undefined, snapshot: Snapshot) => {
  const at = snapshot.generatedAt;
  const announced: Said = { ...previous?.announced };
  const pending: Record<string, { state: MachineState; samples: number }> = {};
  const down: StillDown = { ...previous?.down };
  const notices: Notice[] = [];

  for (const { name, state } of snapshot.machines) {
    const said = own(announced, name);
    const wasDown = own(down, name);

    if (said === undefined) {
      announced[name] = state;
    }

    if (
      said === "offline" &&
      state === "offline" &&
      wasDown !== undefined &&
      Date.parse(at) >= remindAt(wasDown)
    ) {
      notices.push({
        kind: "reminder",
        machine: name,
        since: wasDown.since,
        at,
      });
      down[name] = { since: wasDown.since, told: at };
    }

    if (said === undefined || said === state) {
      continue;
    }

    const before = own(previous?.pending, name);
    const samples = before?.state === state ? before.samples + 1 : 1;

    if (samples < HOLD_SAMPLES) {
      pending[name] = { state, samples };
    } else {
      announced[name] = state;

      if (state === "offline") {
        down[name] = { since: at, told: at };
      }

      notices.push({
        kind: "change",
        machine: name,
        from: said,
        to: state,
        at,
      });
    }
  }

  const stillDown = Object.fromEntries(
    Object.entries(down).filter(([name]) => announced[name] === "offline")
  );

  return {
    watch: { announced, pending, down: stillDown } satisfies Watch,
    notices,
  };
};

interface Sentences {
  readonly [change: string]: (machine: string) => string;
}

const SENTENCES: Sentences = {
  "t3>offline": (m) => `${m} went offline`,
  "online>offline": (m) => `${m} went offline`,
  "offline>online": (m) => `${m} is back online`,
  "offline>t3": (m) => `${m} is back online, and T3 Code answers`,
  "t3>online": (m) => `T3 Code stopped answering on ${m}`,
  "online>t3": (m) => `T3 Code answers on ${m} again`,
};

const counted = (n: number, unit: string) =>
  `${n} ${unit}${n === 1 ? "" : "s"}`;

const lasted = (since: string, at: string) => {
  const minutes = Math.floor((Date.parse(at) - Date.parse(since)) / 60_000);
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;

  if (hours === 0) {
    return counted(minutes, "minute");
  }

  return rest === 0
    ? counted(hours, "hour")
    : `${counted(hours, "hour")} ${counted(rest, "minute")}`;
};

/** What the hub says when its storage will not take the checks it takes each minute. */
export const CANNOT_SAVE =
  "The hub cannot save its checks. The page still shows which machines are up, but their history has stopped, and no other notice comes until it can save again.";

export const sentence = (notice: Notice) => {
  if (notice.kind === "unsaved") {
    return CANNOT_SAVE;
  }

  if (notice.kind === "program") {
    return programSentence(notice);
  }

  if (notice.kind === "usage") {
    return usageSentence(notice);
  }

  if (notice.kind === "unit") {
    return unitSentence(notice);
  }

  if (notice.kind === "backup") {
    return backupSentence(notice);
  }

  if (notice.kind === "project") {
    return projectSentence(notice);
  }

  return notice.kind === "reminder"
    ? `${notice.machine} has been offline for ${lasted(notice.since, notice.at)}`
    : (SENTENCES[`${notice.from}>${notice.to}`]?.(notice.machine) ??
        `${notice.machine} is now ${notice.to}`);
};

interface MessageFieldByHost {
  readonly [host: string]: string;
}

const JSON_SERVICES: MessageFieldByHost = {
  "discord.com": "content",
  "discordapp.com": "content",
  "hooks.slack.com": "text",
};

export interface WebhookBody {
  readonly body: string;
  readonly contentType: string;
}

/** Discord and Slack take JSON. Anything else, such as an ntfy topic, takes the sentence itself. */
export const webhookBody = (url: URL, text: string) => {
  const field = JSON_SERVICES[url.hostname];

  return (
    field === undefined
      ? { body: text, contentType: "text/plain; charset=utf-8" }
      : {
          body: JSON.stringify({ [field]: text }),
          contentType: "application/json",
        }
  ) satisfies WebhookBody;
};
