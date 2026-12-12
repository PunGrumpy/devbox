"use client";

import { useReducer } from "react";

import { UntrustedNote } from "@/components/actions";
import {
  BusyLabel,
  CardFoot,
  EmptyCard,
  Frame,
  Panel,
  PRIMARY,
} from "@/components/frame";
import type { SolidName } from "@/components/icons";
import { Logo } from "@/components/logo";
import { RunLog } from "@/components/run-log";
import { Skills } from "@/components/skills";
import { HUB_ACTIONS, requestApply } from "@/lib/actions";
import { driftSentences, missingNote, removalSentence } from "@/lib/drift";
import type { Drift } from "@/lib/drift";
import type { Machine } from "@/lib/machines";
import { AGENTS, APPS, TOOLS } from "@/lib/recipe";
import type { Spec, Tick } from "@/lib/recipe";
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
import { markSignedOut } from "@/lib/store";

const noteOf = (machine: Machine, drift: Drift | null, tick: Tick) => {
  if (isLockedTick(machine, tick)) {
    return "update devbox first";
  }

  return drift === null ? null : missingNote(machine, drift, tick);
};

const unknownSentence = ({ name, spoke }: Machine) =>
  spoke === null
    ? `${name}'s agents, apps, tools and skills show here once it runs the devbox spoke.`
    : `${name} runs an older devbox. Update it, then its agents, apps, tools and skills show here.`;

/**
 * One request to a machine to set itself up with a spec, followed until its run ends. `state`
 * holds what the Setup section shows, and `apply` sends a spec.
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
  why: string;
}

const Tile = ({ id, locked, name, note, on, onToggle, why }: TileProps) => (
  <button
    aria-pressed={on}
    className="press hover:bg-wash aria-pressed:bg-wash rounded-panel text-soft hover:text-ink aria-pressed:text-ink flex min-h-14 w-full cursor-pointer items-center gap-3 px-2.5 py-2 text-left transition-[background-color,color] duration-(--speed-quick) disabled:cursor-default"
    disabled={locked}
    onClick={onToggle}
    type="button"
  >
    <span
      aria-hidden="true"
      className="edge squircle grid size-9 shrink-0 place-items-center rounded-(--radius-icon) [--fill:var(--surface)]"
    >
      <Logo id={id} name={name} size={20} />
    </span>
    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
      <span className="text-nav flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
        {name}
        {note === null ? null : (
          <span className="bg-wash text-ink shrink-0 rounded-full px-2 text-xs/[1.45]">
            <span className="sr-only">, </span>
            {note}
          </span>
        )}
      </span>
      <span className="text-muted truncate text-xs">{why}</span>
    </span>
    <span
      aria-hidden="true"
      className={`mr-1 size-[7px] shrink-0 rounded-full transition-[background-color,scale] duration-(--speed-press) ease-(--ease-out) motion-reduce:transition-none ${on ? "bg-accent scale-100" : "bg-rule scale-[0.72]"}`}
    />
  </button>
);

type TileKind = "agents" | "apps" | "tools";

interface TilePanelProps {
  icon: SolidName;
  items: readonly {
    readonly name: string;
    readonly tick: Tick;
    readonly why: string;
  }[];
  kind: TileKind;
  lockedOf: (tick: Tick) => boolean;
  noteFor: (tick: Tick) => string | null;
  onTick: (tick: Tick) => void;
  spec: Spec;
  title: string;
}

const TilePanel = ({
  icon,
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
      icon={icon}
      meta={`${items.filter(({ tick }) => on.has(tick.id)).length} of ${items.length} chosen`}
      title={title}
    >
      <fieldset className="edge rounded-panel min-w-0 p-1.5">
        <legend className="sr-only">{title}</legend>
        <div className="side:grid-cols-2 grid grid-cols-1 gap-0.5">
          {items.map(({ name, tick, why }) => (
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
              why={why}
            />
          ))}
        </div>
      </fieldset>
    </Frame>
  );
};

const AGENT_TILES = AGENTS.map(({ id, name, why }) => ({
  name,
  why,
  tick: { id, kind: "agents" } satisfies Tick,
}));

const APP_TILES = APPS.map(({ id, name, why }) => ({
  name,
  why,
  tick: { id, kind: "apps" } satisfies Tick,
}));

const TOOL_TILES = TOOLS.map(({ id, name, why }) => ({
  name,
  why,
  tick: { id, kind: "tools" } satisfies Tick,
}));

interface SetupSectionProps {
  /** The skills the fleet's machines report, which Skills offers. */
  fleet: readonly SkillRef[];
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
  hubKey,
  machine,
  setup,
}: SetupSectionProps) => {
  const { apply, dispatch, state } = setup;
  const ticks = ticksOf(state, chosenSpec(machine));

  if (ticks === null) {
    return (
      <Frame icon="workspace" title="Workspace">
        <EmptyCard>{unknownSentence(machine)}</EmptyCard>
      </Frame>
    );
  }

  const status = setupStatus(machine, state);
  const untrusted = machine.spoke !== "trusted";
  const drift = shownDrift(machine, state);
  const said = drift === null ? null : driftSentences(machine, drift);
  const spec = shownTicks(machine, ticks);

  const tiles = {
    lockedOf: (tick: Tick) => isLockedTick(machine, tick),
    noteFor: (tick: Tick) => noteOf(machine, drift, tick),
    onTick: (tick: Tick) => {
      dispatch({ tick, type: "tick" });
    },
    spec,
  };

  return (
    <form
      className="flex min-w-0 flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        void apply(ticks);
      }}
    >
      <TilePanel
        {...tiles}
        icon="agents"
        items={AGENT_TILES}
        kind="agents"
        title="Agents"
      />
      <TilePanel
        {...tiles}
        icon="apps"
        items={APP_TILES}
        kind="apps"
        title="Apps"
      />
      <TilePanel
        {...tiles}
        icon="terminal"
        items={TOOL_TILES}
        kind="tools"
        title="Tools"
      />
      <Frame icon="workspace" title="Skills">
        {saysSkills(machine) ? (
          <Skills
            fleet={fleet}
            framed
            on={spec.skills}
            onToggle={(id) => {
              dispatch({ tick: { id, kind: "skills" }, type: "tick" });
            }}
            started={state.started}
          />
        ) : (
          <EmptyCard>
            {`${machine.name} runs a devbox from before skills were named by repo. Update it, then its skills can be chosen here.`}
          </EmptyCard>
        )}
      </Frame>
      <Panel
        foot={
          <CardFoot
            note={
              <p>
                {removalSentence(machine, ticks)}
                {untrusted
                  ? ` Apply is off because ${machine.name} does not trust this hub yet.`
                  : null}
                <UntrustedNote
                  hubKey={hubKey}
                  name={machine.name}
                  show={untrusted}
                />
              </p>
            }
          >
            <button
              aria-busy={state.request.phase === "sending"}
              className={PRIMARY}
              disabled={!canApply(machine, state)}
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
        icon="run"
        title="Apply"
      >
        <div className="flex flex-col gap-3 p-4 [&:not(:has(>:not(:empty)))]:hidden">
          {isT3Locked(machine) ? (
            <p className="text-nav text-ink max-w-(--measure)">
              {`${machine.name} runs a devbox from before T3 Code was one of its apps. Update it, then T3 Code can be unticked here.`}
            </p>
          ) : null}
          {said === null || said.missing === null ? null : (
            <p className="text-nav text-ink max-w-(--measure)">
              {said.missing}
            </p>
          )}
          {said === null || said.extra === null ? null : (
            <p className="text-nav text-muted max-w-(--measure)">
              {said.extra}
            </p>
          )}
          <p
            aria-live="polite"
            className={`text-nav empty:hidden ${status?.ok === false ? "text-ink" : "text-soft"}`}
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
    </form>
  );
};
