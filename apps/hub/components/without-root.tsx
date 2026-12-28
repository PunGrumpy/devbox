"use client";

import { useMemo, useReducer, useRef } from "react";

import { useFocusNext } from "@/components/actions";
import { Command } from "@/components/command";
import { ActionRow, ARRIVE, Countdown, Expiry } from "@/components/form";
import { ACTION, BusyLabel } from "@/components/frame";
import { useJoinCode } from "@/components/join-code";
import { RunMark, SeverityMark } from "@/components/mark";
import { AllowedOps } from "@/components/op-ticks";
import { RoleText } from "@/components/role";
import { WITHOUT_ROOT } from "@/lib/host";
import type { Machine } from "@/lib/machines";
import { useMay } from "@/lib/my-role";
import { provisionReducer, SERVER_START } from "@/lib/provision";
import type { Phase } from "@/lib/provision";
import { rootCommand } from "@/lib/recipe";

const buttonOf = ({ kind }: Phase) =>
  kind === "expired" ? "Make a new command" : "Make the command";

const Note = ({ name, phase }: { name: string; phase: Phase }) => {
  switch (phase.kind) {
    case "minted": {
      return (
        <span className="flex items-start gap-2">
          <RunMark status="running" />
          <span className="min-w-0 wrap-anywhere">
            {`Waiting for devboxd on ${name}. One use · works for `}
            <Countdown expiresAt={phase.minted.expiresAt} /> more
          </span>
        </span>
      );
    }

    case "expired": {
      return (
        <span className="text-fg wrap-anywhere" role="alert">
          {`This command expired. If ${name} ran it in time, this goes away once devboxd connects.`}
        </span>
      );
    }

    case "editing": {
      return phase.failure === null ? (
        "One command there adds that. T3 Code and open sessions run on."
      ) : (
        <span className="text-fg" role="alert">
          {phase.failure}
        </span>
      );
    }

    case "minting":
    case "arrived": {
      return null;
    }

    default: {
      return phase satisfies never;
    }
  }
};

const Adding = ({ machine: { name }, machine }: { machine: Machine }) => {
  const [{ draft, phase }, dispatch] = useReducer(
    provisionReducer,
    SERVER_START
  );

  const machines = useMemo(() => [machine], [machine]);
  const { expire, mint } = useJoinCode(dispatch, machines);
  const copy = useRef<HTMLButtonElement>(null);
  const minting = phase.kind === "minting";

  const command =
    phase.kind === "minted" ? rootCommand(phase.minted.code, draft.ops) : null;

  useFocusNext(copy, minting);

  return (
    <>
      {phase.kind === "minted" ? (
        <div className={`flex flex-col gap-4 ${ARRIVE}`}>
          <p className="text-sm wrap-anywhere">
            {`Run this on ${name}, as the user who runs devbox there:`}
          </p>
          {command === null ? (
            <p className="text-sm" role="alert">
              The hub gave a code this page cannot use.
            </p>
          ) : (
            <Command copyRef={copy} text={command} />
          )}
          <AllowedOps
            onPress={(op) => {
              dispatch({ op, type: "op" });
            }}
            ops={draft.ops}
            place="machine"
          />
        </div>
      ) : null}
      <ActionRow
        note={
          <output className="block">
            <Note name={name} phase={phase} />
          </output>
        }
      >
        {phase.kind === "minted" ? null : (
          <button
            aria-busy={minting}
            className={ACTION}
            onClick={() => {
              if (!minting) {
                void mint(name);
              }
            }}
            type="button"
          >
            <BusyLabel
              busy={minting}
              idle={buttonOf(phase)}
              working="Making…"
            />
          </button>
        )}
      </ActionRow>
      {phase.kind === "minted" ? (
        <Expiry
          code={phase.minted.code}
          expiresAt={phase.minted.expiresAt}
          onExpired={expire}
        />
      ) : null}
    </>
  );
};

/**
 * Over the overview of a Linux machine that reports by its spoke: what the hub misses there, and
 * the one command that adds it. It is no notice, and the machine does not count as one that needs a
 * look.
 */
export const WithoutRoot = ({ machine }: { machine: Machine }) => {
  const may = useMay();

  return (
    <section
      aria-label="What the hub cannot see here"
      className="@container flex max-w-(--measure) flex-col gap-4"
    >
      <p className="flex items-start gap-2 text-sm leading-normal">
        <SeverityMark severity="warning" />
        <span className="min-w-0">
          <span className="sr-only">Warning: </span>
          {WITHOUT_ROOT}
        </span>
      </p>
      {may("enroll") ? (
        <Adding machine={machine} />
      ) : (
        <p className="text-muted text-sm">
          <RoleText ask="enroll" what="Adding that" />
        </p>
      )}
    </section>
  );
};
