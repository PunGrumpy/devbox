"use client";

import { Logo } from "@/components/logo";
import { AGENTS, APPS, SKILLS, TOOLS } from "@/lib/recipe";
import type { Spec, Tick } from "@/lib/recipe";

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
    <fieldset className="flex flex-col gap-2">
      <legend className="text-nav text-soft mb-2">{legend}</legend>
      <div className="grid grid-cols-2 gap-2">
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

const SKILL_CHIPS = SKILLS.map(({ id, name, skills }) => ({
  id,
  name,
  why: skills.join(", "),
}));

interface SpecPickerProps {
  /** Whether a chip stays as it is, such as T3 Code on a machine whose devbox cannot take it off. */
  lockedOf?: (tick: Tick) => boolean;
  /** What Skills says in place of its chips, for a machine whose devbox cannot take them, or null. */
  noSkills?: string | null;
  /** What a ticked chip says about a choice the machine does not have, such as "not installed". */
  noteOf?: (tick: Tick) => string | null;
  onTick: (tick: Tick) => void;
  spec: Spec;
}

const NO_NOTE = () => null;

const UNLOCKED = () => false;

/**
 * A chip for each agent, app, tool and skill source, which Add a machine and a machine's Setup
 * share. A skill source's chip lists the skills it adds.
 */
export const SpecPicker = ({
  lockedOf = UNLOCKED,
  noSkills = null,
  noteOf = NO_NOTE,
  onTick,
  spec,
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
      <ChipGroup
        items={SKILL_CHIPS}
        legend="Skills"
        lockedOf={(id) => lockedOf({ id, kind: "skills" })}
        noteOf={(id) => noteOf({ id, kind: "skills" })}
        on={spec.skills}
        onToggle={(id) => {
          onTick({ id, kind: "skills" });
        }}
      />
    ) : (
      <fieldset className="flex flex-col gap-2">
        <legend className="text-nav text-soft mb-2">Skills</legend>
        <p className="text-nav text-ink max-w-(--measure)">{noSkills}</p>
      </fieldset>
    )}
  </>
);
