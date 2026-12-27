"use client";

import { Select, SelectTrigger } from "@ui-sdk/react/select";

import { UpDownIcon } from "@/components/icons";
import { StandMark } from "@/components/mark";
import { OptionList } from "@/components/options";
import { SubjectMark } from "@/components/subject-mark";
import { itemsOf } from "@/lib/options";
import type { Option } from "@/lib/options";
import { router } from "@/lib/route";
import type { Sibling } from "@/lib/siblings";

interface SwitcherProps {
  /** What the list offers, such as `machine`. */
  of: string;
  siblings: readonly Sibling[];
}

/**
 * The button after a machine's, a project's or a database's name in the top bar, which opens a list
 * of the others, each by its own mark, with how it stands where something is off. It leads to the
 * same tab of the one picked.
 */
export const Switcher = ({ of, siblings }: SwitcherProps) => {
  const options = siblings.map(({ key, label, on, state, subject }) => ({
    label,
    mark: <SubjectMark subject={subject} />,
    note: on,
    said: state.said,
    state: (
      <span className="text-muted flex">
        {state.look === "live" ? null : <StandMark look={state.look} />}
      </span>
    ),
    value: key,
  })) satisfies Option[];

  return (
    <Select
      items={itemsOf(options)}
      onValueChange={(next, details) => {
        if (details.reason === "list-navigation") {
          details.cancel();

          return;
        }

        const picked = siblings.find(({ key }) => key === next);

        if (picked !== undefined) {
          router.navigate(picked.to);
        }
      }}
      value={siblings.find(({ isCurrent }) => isCurrent)?.key ?? null}
    >
      <SelectTrigger
        aria-label={`Switch to another ${of}`}
        className="text-muted hover:text-fg hover:bg-fg/4 data-open:text-fg data-open:bg-fg/8 rounded-chip relative grid h-6 w-5 shrink-0 cursor-pointer place-items-center pointer-coarse:after:absolute pointer-coarse:after:-inset-2"
      >
        <UpDownIcon className="size-3.5" />
      </SelectTrigger>
      <OptionList className="w-72" options={options} />
    </Select>
  );
};
