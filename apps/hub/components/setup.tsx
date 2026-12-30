"use client";

import { useReducer } from "react";
import type { PropsWithChildren } from "react";

import { RunOn, UntrustedNote } from "@/components/actions";
import { IconTile } from "@/components/brand";
import {
  BusyLabel,
  CardFoot,
  EmptyCard,
  Frame,
  Panel,
  PRIMARY,
} from "@/components/frame";
import { Logo } from "@/components/logo";
import { ChosenMark } from "@/components/mark";
import { RoleNote } from "@/components/role";
import { RunLog } from "@/components/run-log";
import { Skills } from "@/components/skills";
import { HUB_ACTIONS, requestApply } from "@/lib/actions";
import { ENROLL_CAVEAT, enrollToTrust } from "@/lib/commands";
import type { DaemonHub } from "@/lib/commands";
import { driftSentences, missingNote, removalSentence } from "@/lib/drift";
import type { Drift } from "@/lib/drift";
import { opsWith } from "@/lib/host";
import type { Machine } from "@/lib/machines";
import { AGENTS, APPS, TOOLS } from "@/lib/recipe";
import type { Spec, Tick } from "@/lib/recipe";
import { may } from "@/lib/roles";
import {
  applyLabel,
  applyRequestOf,
  canApply,
  chosenSpec,
  isLockedTick,
  isNewReport,
  isT3Locked,
  reportOf,
  saysSkills,
  setupReducer,
  setupStart,
  setupStatus,
  shownDrift,
  shownTicks,
  ticksOf,
} from "@/lib/setup";
import type { SkillRef } from "@/lib/skills";
import { skillsHereWords } from "@/lib/skills-here";
import { markSignedOut } from "@/lib/store";

const noteOf = (machine: Machine, drift: Drift | null, tick: Tick) => {
  if (isLockedTick(machine, tick)) {
    return "update devbox first";
  }

  return drift === null ? null : missingNote(machine, drift, tick);
};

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

interface TileProps {
  id: string;
  locked: boolean;
  name: string;
  note: string | null;
  on: boolean;
  onToggle: () => void;
}

const Tile = ({ id, locked, name, note, on, onToggle }: TileProps) => (
  <button
    aria-pressed={on}
    className="hover:bg-fg/4 aria-pressed:bg-fg/4 rounded-panel text-muted hover:text-fg aria-pressed:text-fg flex min-h-12 w-full cursor-pointer items-center gap-3 px-3 py-2 text-left transition-[background-color,color] duration-(--speed-quick) disabled:cursor-default"
    disabled={locked}
    onClick={onToggle}
    type="button"
  >
    <IconTile>
      <Logo id={id} name={name} size={20} />
    </IconTile>
    <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1 text-sm">
      {name}
      {note === null ? null : (
        <span className="bg-fg/4 text-fg shrink-0 rounded-full px-2 text-xs">
          <span className="sr-only">, </span>
          {note}
        </span>
      )}
    </span>
    <ChosenMark on={on} />
  </button>
);

type TileKind = "agents" | "apps" | "tools";

interface TilePanelProps {
  items: readonly {
    readonly name: string;
    readonly tick: Tick;
  }[];
  kind: TileKind;
  lockedOf: (tick: Tick) => boolean;
  noteFor: (tick: Tick) => string | null;
  onTick: (tick: Tick) => void;
  spec: Spec;
  title: string;
}

const TilePanel = ({
  items,
  kind,
  lockedOf,
  noteFor,
  onTick,
  spec,
  title,
}: TilePanelProps) => {
  const on = new Set<string>(spec[kind]);

  return (
    <Frame
      meta={`${items.filter(({ tick }) => on.has(tick.id)).length} of ${items.length} chosen`}
      title={title}
    >
      <fieldset className="edge rounded-panel min-w-0 p-2">
        <legend className="sr-only">{title}</legend>
        <div className="grid grid-cols-1 gap-1 @2xl:grid-cols-2 @5xl:grid-cols-3">
          {items.map(({ name, tick }) => (
            <Tile
              id={tick.id}
              key={tick.id}
              locked={lockedOf(tick)}
              name={name}
              note={on.has(tick.id) ? noteFor(tick) : null}
              on={on.has(tick.id)}
              onToggle={() => {
                onTick(tick);
              }}
            />
          ))}
        </div>
      </fieldset>
    </Frame>
  );
};

const AGENT_TILES = AGENTS.map(({ id, name }) => ({
  name,
  tick: { id, kind: "agents" } satisfies Tick,
}));

const APP_TILES = APPS.map(({ id, name }) => ({
  name,
  tick: { id, kind: "apps" } satisfies Tick,
}));

const TOOL_TILES = TOOLS.map(({ id, name }) => ({
  name,
  tick: { id, kind: "tools" } satisfies Tick,
}));

interface ApplyPanelProps extends PropsWithChildren {
  machine: Machine;
  state: ReturnType<typeof useApply>["state"];
  ticks: Spec;
}

const ApplyPanel = ({ children, machine, state, ticks }: ApplyPanelProps) => {
  const status = setupStatus(machine, state);
  const drift = shownDrift(machine, state);
  const said = drift === null ? null : driftSentences(machine, drift);

  return (
    <Panel
      foot={
        <CardFoot
          note={
            <p>
              {removalSentence(machine, ticks)}
              {machine.spoke === "trusted"
                ? null
                : ` Apply is off because ${machine.name} does not trust this hub yet.`}
              {children}
            </p>
          }
        >
          <button
            aria-busy={state.request.phase === "sending"}
            aria-disabled={!canApply(machine, state)}
            className={PRIMARY}
            type="submit"
          >
            <BusyLabel
              busy={state.request.phase === "sending"}
              idle={applyLabel(machine, state)}
              working={HUB_ACTIONS.apply.busyLabel}
            />
          </button>
        </CardFoot>
      }
      flush
      title="Apply"
    >
      <div className="flex flex-col gap-3 p-4 [&:not(:has(>:not(:empty)))]:hidden">
        {isT3Locked(machine) ? (
          <p className="text-fg max-w-(--measure) text-sm">
            {machine.name} runs a devbox from before T3 Code was one of its
            apps. <UpdateIt name={machine.name} />, then T3 Code can be unticked
            here.
          </p>
        ) : null}
        {said === null || said.missing === null ? null : (
          <p className="text-fg max-w-(--measure) text-sm">{said.missing}</p>
        )}
        {said === null || said.extra === null ? null : (
          <p className="text-muted max-w-(--measure) text-sm">{said.extra}</p>
        )}
        <p
          aria-live="polite"
          className={`text-sm empty:hidden ${status?.ok === false ? "text-fg" : "text-muted"}`}
        >
          {status?.text}
        </p>
        {state.request.phase === "running" ? (
          <RunLog
            key={state.request.run}
            machine={machine.name}
            run={state.request.run}
            tail={[]}
          />
        ) : null}
      </div>
    </Panel>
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

interface SetupSectionProps {
  /** The skills the fleet's machines report, which Skills offers. */
  fleet: readonly SkillRef[];
  hub: DaemonHub | null;
  hubKey: string | null;
  machine: Machine;
  setup: ReturnType<typeof useApply>;
}

/**
 * What a machine has, and a form that asks it to set itself up with something else, in framed
 * panels: its agents, apps and tools as logo tiles to tick, its skills, then a panel that says
 * what the change does and how the last one went, with Apply in its foot. `setup` is the
 * machine's `useApply`, held by the page so its tabs can tell how an Apply goes.
 */
export const SetupSection = ({
  fleet,
  hub,
  hubKey,
  machine,
  setup,
}: SetupSectionProps) => {
  const { apply, dispatch, state } = setup;
  const ticks = ticksOf(state, chosenSpec(machine));

  const trust = <TrustNote hub={hub} hubKey={hubKey} machine={machine} />;

  if (ticks === null) {
    return (
      <EmptyCard>
        {machine.spoke === null ? (
          `${machine.name}'s users, and what is installed for them, show here once its daemon answers the hub.`
        ) : (
          <p className="max-w-(--measure)">
            {machine.name} runs an older devbox.{" "}
            <UpdateIt name={machine.name} />, then its users, and what is
            installed for them, show here.
            {trust}
          </p>
        )}
      </EmptyCard>
    );
  }

  const drift = shownDrift(machine, state);
  const spec = shownTicks(machine, ticks);

  const skillsHere = skillsHereWords(machine);

  const isRead = !may(machine.role, "apply");

  const tiles = {
    lockedOf: (tick: Tick) => isRead || isLockedTick(machine, tick),
    noteFor: (tick: Tick) => noteOf(machine, drift, tick),
    onTick: (tick: Tick) => {
      dispatch({ tick, type: "tick" });
    },
    spec,
  };

  return (
    <form
      className="flex min-w-0 flex-col gap-6"
      onSubmit={(event) => {
        event.preventDefault();

        if (canApply(machine, state)) {
          void apply(ticks);
        }
      }}
    >
      {isRead ? (
        <RoleNote ask="apply" what={`Changing what ${machine.name} has`} />
      ) : null}
      <TilePanel {...tiles} items={AGENT_TILES} kind="agents" title="Agents" />
      <TilePanel {...tiles} items={APP_TILES} kind="apps" title="Apps" />
      <TilePanel {...tiles} items={TOOL_TILES} kind="tools" title="Tools" />
      <Frame
        title="Skills"
        tools={
          skillsHere === null ? undefined : (
            <p className="wrap-anywhere">{skillsHere}</p>
          )
        }
      >
        {saysSkills(machine) ? (
          <Skills
            counted={skillsHere === null}
            fleet={fleet}
            framed
            on={spec.skills}
            onToggle={(id) => {
              dispatch({ tick: { id, kind: "skills" }, type: "tick" });
            }}
            readOnly={isRead}
            started={state.started}
          />
        ) : (
          <EmptyCard>
            <p>
              {machine.name} runs a devbox from before skills were named by
              repo. <UpdateIt name={machine.name} />, then its skills can be
              chosen here.
            </p>
          </EmptyCard>
        )}
      </Frame>
      {isRead ? null : (
        <ApplyPanel machine={machine} state={state} ticks={ticks}>
          {trust}
        </ApplyPanel>
      )}
    </form>
  );
};
