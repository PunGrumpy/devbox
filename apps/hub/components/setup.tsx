"use client";

import { useReducer, useRef, useState, useSyncExternalStore } from "react";
import type { PropsWithChildren, ReactNode, Ref } from "react";

import {
  RunOn,
  UntrustedNote,
  useAnchor,
  useFocusNext,
} from "@/components/actions";
import {
  BusyLabel,
  CARD,
  CardFoot,
  EmptyCard,
  Frame,
  PILL,
  SMALL_ACTION,
} from "@/components/frame";
import { Fold, SkillsHere, Things } from "@/components/has-parts";
import type { TakeOff } from "@/components/has-parts";
import { PlusIcon } from "@/components/icons";
import { MoreMenu } from "@/components/more-menu";
import { RoleText } from "@/components/role";
import { RunLog } from "@/components/run-log";
import { HUB_ACTIONS, requestApply } from "@/lib/actions";
import { ENROLL_CAVEAT, enrollToTrust } from "@/lib/commands";
import type { DaemonHub } from "@/lib/commands";
import { lackingWords, takeOffWords } from "@/lib/drift";
import {
  changeWords,
  chosenWords,
  isIn,
  skillsChosen,
  thingsHere,
  thingWords,
  tickName,
  ticksLacking,
  withTicks,
} from "@/lib/has";
import { opsWith } from "@/lib/host";
import { lastSeen } from "@/lib/machines";
import type { Machine } from "@/lib/machines";
import { createPart } from "@/lib/part";
import type { Spec, Tick } from "@/lib/recipe";
import { may } from "@/lib/roles";
import {
  applyRequestOf,
  canApply,
  chosenSpec,
  isNewReport,
  isT3Locked,
  isUnsent,
  isWorking,
  reportOf,
  saysSkills,
  setupReducer,
  setupStart,
  setupStatus,
  shownDrift,
  ticksOf,
} from "@/lib/setup";
import type { SetupState } from "@/lib/setup";
import type { SkillRef } from "@/lib/skills";
import { skillsHereWords } from "@/lib/skills-here";
import { markSignedOut } from "@/lib/store";

const UpdateIt = ({ name }: { name: string }) => (
  <RunOn command="devbox update" name={name} />
);

/**
 * One request to a machine to set itself up with a spec, followed until its run ends. `state`
 * holds what the Users tab shows of it, and `apply` sends a spec.
 */
export const useApply = (machine: Machine) => {
  const [state, dispatch] = useReducer(setupReducer, machine, (first) =>
    setupStart(reportOf(first))
  );

  const report = reportOf(machine);

  if (isNewReport(state, report)) {
    dispatch({ ...report, type: "reported" });
  }

  const apply = async (spec: Spec) => {
    dispatch({ runs: machine.runs, type: "sending" });

    const outcome = await requestApply(
      machine.name,
      applyRequestOf(machine, spec)
    );

    if (outcome.signedOut) {
      markSignedOut();
    }

    dispatch({
      ok: outcome.ok,
      sent: spec,
      text: outcome.message,
      run: outcome.run,
      type: "answered",
    });
  };

  return { apply, dispatch, state };
};

const addPart = createPart(async () => {
  const { AddThings } = await import("@/components/has-add");

  return AddThings;
});

interface AddProps {
  buttonRef: Ref<HTMLButtonElement>;
  fleet: readonly SkillRef[];
  machine: Machine;
  onAdd: (ticks: readonly Tick[]) => void;
  state: SetupState;
}

const Add = ({ buttonRef, ...about }: AddProps) => {
  const [isOpen, setIsOpen] = useState(false);

  const part = useSyncExternalStore(
    addPart.follow,
    addPart.getState,
    addPart.getServerState
  );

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
            void addPart.again();
          } else {
            void addPart.ask();
          }
        }}
        onPointerEnter={() => {
          void addPart.ask();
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
  hub,
  hubKey,
  machine,
}: Pick<SetupSectionProps, "hub" | "hubKey" | "machine">) => {
  if (machine.host === undefined) {
    return (
      <UntrustedNote
        hubKey={hubKey}
        name={machine.name}
        show={machine.spoke !== "trusted"}
      />
    );
  }

  const command = enrollToTrust(hub, machine, opsWith(machine, []));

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
      {`Nothing but devbox. ${machine.name} shows its numbers here and gives you a terminal. Add an agent, a tool or a skill when you want one.`}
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
  const { attach } = useAnchor();
  const isSending = state.request.phase === "sending";

  const choices = isUnsent(state)
    ? [{ key: "drop", label: "Drop the change", onSelect: onDrop }]
    : ticksLacking(machine, state).map((tick) => ({
        key: tick.id,
        label: `Stop asking for ${tickName(tick)}`,
        onSelect: () => {
          onStop(tick);
        },
      }));

  return (
    <>
      <button
        aria-busy={isSending}
        aria-disabled={isSending}
        className={SMALL_ACTION}
        onClick={() => {
          if (!isSending) {
            onTry();
          }
        }}
        type="button"
      >
        <BusyLabel
          busy={isSending}
          idle="Try again"
          working={HUB_ACTIONS.apply.busyLabel}
        />
      </button>
      <MoreMenu
        asking={false}
        busy={false}
        choices={choices}
        name="what is missing"
        onTakeBack={onDrop}
        ref={attach}
      />
    </>
  );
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
  const { chosen, installed, name } = machine;
  const update = <UpdateIt name={name} />;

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
    installed === null ? (
      <span key="old">
        This is what was chosen for {name}. {update} to see what is installed.
      </span>
    ) : null,
    isT3Locked(machine) && !isWorking(state) ? (
      <span key="t3">
        {name} runs a devbox from before T3 Code was one of its apps. {update},
        then T3 Code can be taken off here.
      </span>
    ) : null,
    chosen !== null && !saysSkills(machine) ? (
      <span key="skills">
        {name} runs a devbox from before skills were named by repo. {update},
        then skills can be added here.
      </span>
    ) : null,
  ].filter((hint) => hint !== null);
};

interface FootProps {
  acts: ReactNode;
  hints: readonly ReactNode[];
  machine: Machine;
  state: SetupState;
}

const Foot = ({ acts, hints, machine, state }: FootProps) => {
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

interface SetupSectionProps {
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
export const SetupSection = ({
  fleet,
  hub,
  hubKey,
  machine,
  now,
  setup,
}: SetupSectionProps) => {
  const { apply, dispatch, state } = setup;
  const add = useRef<HTMLButtonElement>(null);
  const ticks = ticksOf(state, chosenSpec(machine));
  const { name } = machine;
  const isOff = machine.state === "offline";

  const canChange =
    may(machine.role, "apply") && machine.spoke === "trusted" && !isOff;

  const hasActs =
    canChange &&
    (canApply(machine, state) ||
      (state.request.phase === "sending" && state.edited !== null));

  useFocusNext(add, hasActs);

  const trust = <TrustNote hub={hub} hubKey={hubKey} machine={machine} />;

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

  const takeOff = {
    onTakeOff: (tick) => {
      change([tick]);
    },
    wordsFor: (tick) =>
      `${takeOffWords(name, ticks, tick)}${isUnsent(state) ? " The change that waits goes with it." : ""}`,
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
        canChange ? (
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
      <div className={CARD}>
        <Rows
          machine={machine}
          state={state}
          takeOff={canChange ? takeOff : null}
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
