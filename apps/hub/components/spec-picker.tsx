"use client";

import { Logo } from "@/components/logo";
import { Skills } from "@/components/skills";
import { AGENTS, APPS, TOOLS } from "@/lib/recipe";
import type { Spec, Tick } from "@/lib/recipe";
import type { SkillRef } from "@/lib/skills";

interface ChipProps {
  id: string;
  locked: boolean;
  name: string;
  note: string | null;
  on: boolean;
  onToggle: () => void;
  why: string;
}

const Chip = ({ id, locked, name, note, on, onToggle, why }: ChipProps) => (
  <button
    aria-pressed={on}
    className="press edge rounded-panel hover:text-ink aria-pressed:text-ink text-soft flex cursor-pointer flex-col items-start gap-0.5 px-3 py-2 text-left [--fill:var(--surface)] disabled:cursor-default aria-pressed:[--edge-bottom:var(--accent)] aria-pressed:[--edge-top:var(--accent)] aria-pressed:[--fill:var(--hover)]"
    disabled={locked}
    onClick={onToggle}
    type="button"
  >
    <span className="text-nav flex w-full items-start gap-2">
      <Logo className="h-[1lh]" id={id} name={name} size={14} slot />
      <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-0.5">
        {name}
        {note === null ? null : (
          <span className="bg-wash text-ink shrink-0 rounded-full px-2 text-xs/[1.45]">
            <span className="sr-only">, </span>
            {note}
          </span>
        )}
      </span>
      <span aria-hidden="true" className="grid h-[1lh] place-items-center">
        <span
          className={`size-[7px] rounded-full transition-[background-color,scale] duration-(--speed-press) ease-(--ease-out) motion-reduce:transition-none ${on ? "bg-accent scale-100" : "bg-rule scale-[0.72]"}`}
        />
      </span>
    </span>
    <span className="text-muted text-xs">{why}</span>
  </button>
);

interface ChipGroupProps<Id extends string> {
  items: readonly { id: Id; name: string; why: string }[];
  legend: string;
  lockedOf: (id: Id) => boolean;
  noteOf: (id: Id) => string | null;
  on: readonly Id[];
  onToggle: (id: Id) => void;
}

const ChipGroup = <Id extends string>({
  items,
  legend,
  lockedOf,
  noteOf,
  on,
  onToggle,
}: ChipGroupProps<Id>) => {
  const pressed = new Set(on);

  return (
    <fieldset className="@container flex flex-col gap-2">
      <legend className="text-nav text-soft mb-2">{legend}</legend>
      <div className="grid grid-cols-1 gap-2 @sm:grid-cols-2">
        {items.map(({ id, name, why }) => (
          <Chip
            id={id}
            key={id}
            locked={lockedOf(id)}
            name={name}
            note={pressed.has(id) ? noteOf(id) : null}
            on={pressed.has(id)}
            onToggle={() => {
              onToggle(id);
            }}
            why={why}
          />
        ))}
      </div>
    </fieldset>
  );
};

interface SpecPickerProps {
  /** The skills the fleet's machines report, which Skills offers. */
  fleet: readonly SkillRef[];
  /** Whether a chip stays as it is, such as T3 Code on a machine whose devbox cannot take it off. */
  lockedOf?: (tick: Tick) => boolean;
  /** What Skills says in its place, for a machine whose devbox cannot take refs, or null. */
  noSkills?: string | null;
  /** What a ticked chip says about a choice the machine does not have, such as "not installed". */
  noteOf?: (tick: Tick) => string | null;
  onTick: (tick: Tick) => void;
  spec: Spec;
  /** The skills the form started with, which Skills shows first. */
  started?: readonly SkillRef[];
}

const NO_NOTE = () => null;

const UNLOCKED = () => false;

const NO_SKILLS: readonly SkillRef[] = [];

/**
 * A chip for each agent, app and tool, and the Skills section, which Add a machine and a
 * machine's Setup share. Chips stand two to a row only where the group is wide enough for both to
 * read.
 */
export const SpecPicker = ({
  fleet,
  lockedOf = UNLOCKED,
  noSkills = null,
  noteOf = NO_NOTE,
  onTick,
  spec,
  started = NO_SKILLS,
}: SpecPickerProps) => (
  <>
    <ChipGroup
      items={AGENTS}
      legend="Agents"
      lockedOf={(id) => lockedOf({ id, kind: "agents" })}
      noteOf={(id) => noteOf({ id, kind: "agents" })}
      on={spec.agents}
      onToggle={(id) => {
        onTick({ id, kind: "agents" });
      }}
    />
    <ChipGroup
      items={APPS}
      legend="Apps"
      lockedOf={(id) => lockedOf({ id, kind: "apps" })}
      noteOf={(id) => noteOf({ id, kind: "apps" })}
      on={spec.apps}
      onToggle={(id) => {
        onTick({ id, kind: "apps" });
      }}
    />
    <ChipGroup
      items={TOOLS}
      legend="Tools"
      lockedOf={(id) => lockedOf({ id, kind: "tools" })}
      noteOf={(id) => noteOf({ id, kind: "tools" })}
      on={spec.tools}
      onToggle={(id) => {
        onTick({ id, kind: "tools" });
      }}
    />
    {noSkills === null ? (
      <Skills
        fleet={fleet}
        on={spec.skills}
        onToggle={(id) => {
          onTick({ id, kind: "skills" });
        }}
        started={started}
      />
    ) : (
      <fieldset className="flex flex-col gap-2">
        <legend className="text-nav text-soft mb-2">Skills</legend>
        <p className="text-nav text-ink max-w-(--measure)">{noSkills}</p>
      </fieldset>
    )}
  </>
);
