"use client";

import { useId } from "react";

import { AGENTS, APPS, TEMPLATES, templateOf, TOOLS } from "@/lib/recipe";
import type { Spec, Template, Tick } from "@/lib/recipe";

interface ChipProps {
  name: string;
  on: boolean;
  onToggle: () => void;
  why: string;
}

const Chip = ({ name, on, onToggle, why }: ChipProps) => (
  <button
    aria-pressed={on}
    className="press edge rounded-panel hover:text-ink aria-pressed:text-ink text-soft flex cursor-pointer flex-col items-start gap-0.5 px-3 py-2 text-left [--fill:var(--surface)] aria-pressed:[--edge-bottom:var(--accent)] aria-pressed:[--edge-top:var(--accent)] aria-pressed:[--fill:var(--hover)]"
    onClick={onToggle}
    type="button"
  >
    <span className="text-nav flex w-full items-center gap-2">
      {name}
      <span
        aria-hidden="true"
        className={`ml-auto size-[7px] rounded-full ${on ? "bg-accent" : "bg-rule"}`}
      />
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
    <fieldset className="flex flex-col gap-2">
      <legend className="text-nav text-soft mb-2">{legend}</legend>
      <div className="grid grid-cols-2 gap-2">
        {items.map(({ id, name, why }) => (
          <Chip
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

interface TemplatePickerProps {
  onTemplate: (id: Template["id"]) => void;
  spec: Spec;
}

const TemplatePicker = ({ onTemplate, spec }: TemplatePickerProps) => {
  const name = useId();
  const current = templateOf(spec);

  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="text-nav text-soft mb-2">Start from</legend>
      <div className="bg-wash text-nav inline-flex self-start rounded-full p-0.5">
        {TEMPLATES.map(({ id, name: label }) => (
          <label
            className="text-soft has-checked:bg-surface has-checked:text-ink hover:text-ink cursor-pointer rounded-full px-3 py-1.5 transition-[color] duration-100 has-checked:shadow-(--shadow-icon) has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-(--focus)"
            key={id}
          >
            <input
              checked={current?.id === id}
              className="sr-only"
              name={name}
              onChange={() => {
                onTemplate(id);
              }}
              type="radio"
              value={id}
            />
            {label}
          </label>
        ))}
      </div>
      <p aria-live="polite" className="text-nav text-soft">
        {current === null
          ? "Custom. Your own choices below; a template starts them over."
          : current.why}
      </p>
    </fieldset>
  );
};

interface SpecPickerProps {
  onTemplate: (id: Template["id"]) => void;
  onTick: (tick: Tick) => void;
  spec: Spec;
}

/** The template switch and a chip for each agent, app and tool, which Add a machine and a machine's Setup share. */
export const SpecPicker = ({ onTemplate, onTick, spec }: SpecPickerProps) => (
  <>
    <TemplatePicker onTemplate={onTemplate} spec={spec} />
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
  </>
);
