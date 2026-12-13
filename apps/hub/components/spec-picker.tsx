"use client";

import { Logo } from "@/components/logo";
import { Skills } from "@/components/skills";
import { AGENTS, APPS, TOOLS } from "@/lib/recipe";
import type { Spec, Tick } from "@/lib/recipe";
import type { SkillRef } from "@/lib/skills";

interface ChipProps {
  id: string;
  name: string;
  on: boolean;
  onToggle: () => void;
  why: string;
}

const Chip = ({ id, name, on, onToggle, why }: ChipProps) => (
  <button
    aria-pressed={on}
    className="edge rounded-panel hover:text-ink aria-pressed:text-ink text-soft flex cursor-pointer flex-col items-start gap-0.5 px-3 py-2 text-left transition-[color,background-color,opacity] duration-(--speed-quick) [--fill:var(--surface)] aria-pressed:[--edge-bottom:var(--accent)] aria-pressed:[--edge-top:var(--accent)] aria-pressed:[--fill:var(--hover)]"
    onClick={onToggle}
    type="button"
  >
    <span className="text-nav flex w-full items-start gap-2">
      <Logo className="h-[1lh]" id={id} name={name} size={14} slot />
      <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-0.5">
        {name}
      </span>
      <span aria-hidden="true" className="grid h-[1lh] place-items-center">
        <span
          className={`size-[7px] rounded-full transition-[background-color,scale] duration-(--speed-quick) ease-(--ease-out) motion-reduce:transition-none ${on ? "bg-accent scale-100" : "bg-rule scale-[0.72]"}`}
        />
      </span>
    </span>
    <span className="text-muted text-xs">{why}</span>
  </button>
);

interface ChipGroupProps<Id extends string> {
  items: readonly { id: Id; name: string; why: string }[];
  legend: string;
  on: readonly Id[];
  onToggle: (id: Id) => void;
}

const ChipGroup = <Id extends string>({
  items,
  legend,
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
            name={name}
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
  onTick: (tick: Tick) => void;
  spec: Spec;
}

const NO_SKILLS: readonly SkillRef[] = [];

/**
 * A chip for each agent, app and tool, and the Skills section, as Add a machine asks for them.
 * Chips stand two to a row only where the group is wide enough for both to read.
 */
export const SpecPicker = ({ fleet, onTick, spec }: SpecPickerProps) => (
  <>
    <ChipGroup
      items={AGENTS}
      legend="Agents"
      on={spec.agents}
      onToggle={(id) => {
        onTick({ id, kind: "agents" });
      }}
    />
    <ChipGroup
      items={APPS}
      legend="Apps"
      on={spec.apps}
      onToggle={(id) => {
        onTick({ id, kind: "apps" });
      }}
    />
    <ChipGroup
      items={TOOLS}
      legend="Tools"
      on={spec.tools}
      onToggle={(id) => {
        onTick({ id, kind: "tools" });
      }}
    />
    <Skills
      fleet={fleet}
      on={spec.skills}
      onToggle={(id) => {
        onTick({ id, kind: "skills" });
      }}
      started={NO_SKILLS}
    />
  </>
);
