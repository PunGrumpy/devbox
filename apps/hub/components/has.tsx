"use client";

import { useRef, useState, useSyncExternalStore } from "react";
import type { PropsWithChildren, ReactNode, Ref } from "react";

import { hub } from "@/components/has-hub";
import { addPart } from "@/components/has-own";
import { Fold, SkillsHere, Things } from "@/components/has-parts";
import type { TakeOff } from "@/components/has-parts";
import type { useApply } from "@/components/setup";
import { ENROLL_CAVEAT, enrollToTrust } from "@/lib/commands";
import type { DaemonHub } from "@/lib/commands";
import { listed } from "@/lib/count";
import { lackingWords } from "@/lib/drift";
import {
  changeWords,
  chosenWords,
  isIn,
  skillsChosen,
  takeOffWords,
  thingsHere,
  thingWords,
  tickName,
  ticksLacking,
  withTicks,
} from "@/lib/has";
import { opsWith } from "@/lib/host";
import { lastSeen } from "@/lib/machines";
import type { Machine } from "@/lib/machines";
import type { Tick } from "@/lib/recipe";
import {
  canApply,
  canChange,
  chosenSpec,
  isT3Locked,
  isUnsent,
  isWaiting,
  isWorking,
  saysSkills,
  setupStatus,
  shownDrift,
  ticksOf,
} from "@/lib/setup";
import type { SetupState } from "@/lib/setup";
import type { SkillRef } from "@/lib/skills";
import { skillsHereWords } from "@/lib/skills-here";

const UpdateIt = ({ name }: { name: string }) => {
  const { RunOn } = hub();

  return <RunOn command="devbox update" name={name} />;
};

interface AddProps {
  buttonRef: Ref<HTMLButtonElement>;
  fleet: readonly SkillRef[];
  machine: Machine;
  onAdd: (ticks: readonly Tick[]) => void;
  state: SetupState;
}

const Add = ({ buttonRef, ...about }: AddProps) => {
  const { PILL, PlusIcon } = hub();
  const { again, ask, follow, getServerState, getState } = addPart();
  const [isOpen, setIsOpen] = useState(false);

  const part = useSyncExternalStore(follow, getState, getServerState);

  return (
    <>
      {isOpen && part.kind === "failed" ? (
        <span className="text-muted text-sm" role="alert">
          The list did not load.
        </span>
      ) : null}
      <button
        aria-busy={isOpen && part.kind === "coming"}
        aria-haspopup="dialog"
        className={`${PILL} cursor-pointer aria-busy:cursor-progress`}
        onClick={() => {
          setIsOpen(true);

          if (part.kind === "failed") {
            void again();
          } else {
            void ask();
          }
        }}
        onPointerEnter={() => {
          void ask();
        }}
        ref={buttonRef}
        type="button"
      >
        <PlusIcon />
        Add
      </button>
      {isOpen && part.kind === "there" ? (
        <part.part
          {...about}
          onClose={() => {
            setIsOpen(false);
          }}
        />
      ) : null}
    </>
  );
};

const TrustNote = ({
  hub: daemon,
  hubKey,
  machine,
}: Pick<HasProps, "hub" | "hubKey" | "machine">) => {
  const { RunOn, UntrustedNote } = hub();

  if (machine.host === undefined) {
    return (
      <UntrustedNote
        hubKey={hubKey}
        name={machine.name}
        show={machine.spoke !== "trusted"}
      />
    );
  }

  const command = enrollToTrust(daemon, machine, opsWith(machine, []));

  return machine.spoke === "trusted" || command === null ? null : (
    <>
      {" "}
      <RunOn command={command} name={machine.name} /> to update it from here.{" "}
      {ENROLL_CAVEAT}
    </>
  );
};

const Rows = ({
  machine,
  state,
  takeOff,
}: Pick<AddProps, "machine" | "state"> & { takeOff: TakeOff | null }) => {
  const here = thingsHere(machine, state);
  const skills = skillsChosen(machine, state);
  const count = machine.skills?.count ?? null;
  const said = skillsHereWords(machine);

  const hasSkills =
    skills.length > 0 ||
    [count, machine.skills?.broken, machine.skills?.unread].some(
      (each) => (each ?? 0) > 0
    );

  const kinds = [
    { label: "Agents", things: here.agents },
    { label: "Apps", things: here.apps },
    { label: "Tools", things: here.tools },
  ].filter(({ things }) => things.length > 0);

  return kinds.length === 0 && !hasSkills ? (
    <p className="text-muted px-4 py-3 text-sm leading-normal wrap-anywhere">
      {`Nothing but devbox. ${machine.name} shows its numbers here and gives you a terminal.${takeOff === null ? "" : " Add an agent, a tool or a skill when you want one."}`}
    </p>
  ) : (
    <ul className="divide-line divide-y">
      {kinds.map(({ label, things }) => (
        <Fold
          count={things.length}
          key={label}
          label={label}
          words={thingWords(things)}
        >
          {(head) => (
            <Things
              head={head}
              label={label}
              takeOff={takeOff}
              things={things}
            />
          )}
        </Fold>
      ))}
      {hasSkills ? (
        <Fold
          count={count ?? skills.length}
          label="Skills"
          words={said ?? chosenWords(skills.map(({ ref }) => ref))}
        >
          {(head) => (
            <SkillsHere
              count={count}
              head={head}
              machine={machine.name}
              skills={skills}
              takeOff={takeOff}
            />
          )}
        </Fold>
      ) : null}
    </ul>
  );
};

interface FootActsProps extends Pick<AddProps, "machine" | "state"> {
  onDrop: () => void;
  onStop: (tick: Tick) => void;
  onTry: () => void;
}

const FootActs = ({ machine, onDrop, onStop, onTry, state }: FootActsProps) => {
  const { BusyLabel, HUB_ACTIONS, MoreMenu, SMALL_ACTION } = hub();
  const menu = useRef<HTMLButtonElement>(null);
  const hasNext = isWaiting(state);
  const isSending = state.request.phase === "sending" && !hasNext;

  const choices = isUnsent(state)
    ? [{ key: "drop", label: "Drop the change", onSelect: onDrop }]
    : ticksLacking(machine, state).map((tick) => ({
        key: tick.id,
        label: `Stop asking for ${tickName(tick)}`,
        onSelect: () => {
          onStop(tick);
        },
      }));

  const onPress = hasNext ? onDrop : onTry;

  return (
    <>
      <button
        aria-busy={isSending}
        aria-disabled={isSending}
        className={SMALL_ACTION}
        onClick={() => {
          if (!isSending) {
            onPress();
          }
        }}
        type="button"
      >
        {hasNext ? (
          "Drop what waits"
        ) : (
          <BusyLabel
            busy={isSending}
            idle="Try again"
            working={HUB_ACTIONS.apply.busyLabel}
          />
        )}
      </button>
      <MoreMenu
        asking={false}
        busy={false}
        choices={hasNext ? [] : choices}
        name="what is missing"
        onTakeBack={onDrop}
        ref={menu}
      />
    </>
  );
};

const withItWords = (state: SetupState) => {
  if (isWorking(state)) {
    return "It waits until the change on its way is done.";
  }

  return isUnsent(state) ? "What was not taken before goes with it." : null;
};

const linesOf = (machine: Machine, state: SetupState) => {
  const drift = shownDrift(machine, state);

  return [
    changeWords(machine, state),
    drift === null ? null : lackingWords(machine, drift),
  ].filter((line) => line !== null);
};

interface HintsProps extends PropsWithChildren {
  machine: Machine;
  state: SetupState;
}

const hintsOf = ({ children, machine, state }: HintsProps) => {
  const { may, RoleText } = hub();
  const { installed, name } = machine;

  const later = [
    installed === null ? "what is installed shows here" : null,
    isT3Locked(machine) && !isWorking(state)
      ? "T3 Code can be taken off here"
      : null,
    saysSkills(machine) ? null : "skills can be added here",
  ].filter((what) => what !== null);

  return [
    may(machine.role, "apply") ? null : (
      <RoleText ask="apply" key="role" what={`Changing what ${name} has`} />
    ),
    machine.spoke === "trusted" ? null : (
      <span key="trust">
        {name} does not trust this hub yet, so nothing can be added or taken off
        here.{children}
      </span>
    ),
    later.length === 0 ? null : (
      <span key="old">
        {name} runs an older devbox. <UpdateIt name={name} />, then{" "}
        {listed(later)}.
      </span>
    ),
  ].filter((hint) => hint !== null);
};

interface FootProps {
  acts: ReactNode;
  hints: readonly ReactNode[];
  machine: Machine;
  state: SetupState;
}

const Foot = ({ acts, hints, machine, state }: FootProps) => {
  const { CardFoot, RunLog } = hub();
  const status = setupStatus(machine, state);
  const lines = linesOf(machine, state);
  const isEmpty = status === null && lines.length + hints.length === 0;

  return (
    <div className={isEmpty && acts === null ? "hidden" : ""}>
      <CardFoot
        note={
          <div className="flex max-w-(--measure) flex-col gap-1 leading-normal wrap-anywhere">
            <p
              aria-live="polite"
              className={`empty:hidden ${status?.ok === false ? "text-fg" : ""}`}
            >
              {status?.text}
            </p>
            {lines.map((line) => (
              <p className="text-fg" key={line}>
                {line}
              </p>
            ))}
            {hints}
          </div>
        }
      >
        {acts ?? undefined}
      </CardFoot>
      {state.request.phase === "running" ? (
        <div className="p-4 pt-0">
          <RunLog
            key={state.request.run}
            machine={machine.name}
            run={state.request.run}
            tail={[]}
          />
        </div>
      ) : null}
    </div>
  );
};

export interface HasProps {
  /** The skills the fleet's machines report, which Add offers. */
  fleet: readonly SkillRef[];
  hub: DaemonHub | null;
  hubKey: string | null;
  machine: Machine;
  now: number;
  setup: ReturnType<typeof useApply>;
}

/**
 * What a machine has: a row each for its agents, apps, tools and skills, which opens to what is there
 * and to what takes it off, then how the last change goes. Add opens what it does not have. `setup`
 * is the machine's `useApply`, held by the page so its tabs can tell how a change goes.
 */
export const HasPanel = ({
  fleet,
  hub: daemon,
  hubKey,
  machine,
  now,
  setup,
}: HasProps) => {
  const { CARD, EmptyCard, Frame, FocusNext } = hub();
  const { apply, dispatch, state } = setup;
  const add = useRef<HTMLButtonElement>(null);
  const ticks = ticksOf(state, chosenSpec(machine));
  const { name } = machine;
  const isOff = machine.state === "offline";

  const isOpen = canChange(machine);

  const isSending = state.request.phase === "sending" && state.edited !== null;

  const hasActs =
    isOpen && (canApply(machine, state) || isWaiting(state) || isSending);

  const trust = <TrustNote hub={daemon} hubKey={hubKey} machine={machine} />;

  if (ticks === null) {
    return (
      <EmptyCard>
        {machine.spoke === null ? (
          `${name}'s users, and what is installed for them, show here once its daemon answers the hub.`
        ) : (
          <p className="max-w-(--measure)">
            {name} runs an older devbox. <UpdateIt name={name} />, then its
            users, and what is installed for them, show here.
            {trust}
          </p>
        )}
      </EmptyCard>
    );
  }

  const change = (some: readonly Tick[]) => {
    const next = withTicks(ticks, some);

    for (const tick of some) {
      dispatch({ tick, type: "tick" });
    }

    if (canApply(machine, { ...state, edited: next })) {
      void apply(next);
    }
  };

  const withIt = withItWords(state);

  const takeOff = {
    onTakeOff: (tick) => {
      change([tick]);
    },
    wordsFor: (tick) =>
      [takeOffWords(name, ticks, tick), withIt]
        .filter((words) => words !== null)
        .join(" "),
  } satisfies TakeOff;

  const seen = lastSeen(machine, now);

  const wasOff = (
    <span className="text-muted text-sm">
      {seen === null ? "As it was before it went off" : `As it was ${seen}`}
    </span>
  );

  return (
    <Frame
      action={
        isOpen ? (
          <Add
            buttonRef={add}
            fleet={fleet}
            machine={machine}
            onAdd={(picked) => {
              change(picked.filter((tick) => !isIn(ticks, tick)));
            }}
            state={state}
          />
        ) : undefined
      }
      meta={isOff ? wasOff : undefined}
      title={`What ${name} has`}
    >
      <FocusNext away={hasActs} next={add} />
      <div className={CARD}>
        <Rows
          machine={machine}
          state={state}
          takeOff={isOpen ? takeOff : null}
        />
        <Foot
          acts={
            hasActs ? (
              <FootActs
                machine={machine}
                onDrop={() => {
                  dispatch({ type: "dropped" });
                }}
                onStop={(tick) => {
                  change([tick]);
                }}
                onTry={() => {
                  void apply(ticks);
                }}
                state={state}
              />
            ) : null
          }
          hints={hintsOf({ children: trust, machine, state })}
          machine={machine}
          state={state}
        />
      </div>
    </Frame>
  );
};
