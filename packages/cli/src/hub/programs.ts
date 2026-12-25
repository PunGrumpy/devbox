import type { Snapshot } from "@devbox/machine/snapshot.ts";
import type { ProgramState } from "@devbox/machine/vitals.ts";

import { own } from "./own.ts";

export type Alarming = Extract<ProgramState, "blocked" | "failed">;

export interface Programs {
  readonly [machine: string]: Readonly<Record<string, Alarming>>;
}

export interface ProgramNotice {
  readonly kind: "program";
  readonly machine: string;
  readonly session: string;
  readonly block: string;
  readonly program: string;
  readonly to: Alarming;
  readonly at: string;
}

interface Known {
  [machine: string]: Readonly<Record<string, Alarming>>;
}

const alarming = (status: ProgramState | null): status is Alarming =>
  status === "blocked" || status === "failed";

export const nextPrograms = (
  previous: Programs | undefined,
  snapshot: Snapshot
) => {
  const programs: Known = { ...previous };

  const notices: ProgramNotice[] = [];

  for (const { name, rex } of snapshot.machines) {
    if (rex === null) {
      continue;
    }

    const before = own(previous, name);
    const now: Record<string, Alarming> = {};

    for (const session of rex.sessions) {
      for (const { block, name: file, app, status } of session.programs) {
        if (block === undefined || !alarming(status)) {
          continue;
        }

        const key = `${session.id}/${block}`;
        now[key] = status;

        if (before !== undefined && before[key] !== status) {
          notices.push({
            kind: "program",
            machine: name,
            session: session.id,
            program: app ?? file,
            to: status,
            at: snapshot.generatedAt,
            block,
          });
        }
      }
    }

    programs[name] = now;
  }

  return { programs: programs satisfies Programs, notices };
};

export const programSentence = (notice: ProgramNotice) =>
  notice.to === "blocked"
    ? `${notice.program} on ${notice.machine} is waiting for you`
    : `${notice.program} on ${notice.machine} failed`;
