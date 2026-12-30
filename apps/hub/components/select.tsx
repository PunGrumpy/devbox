import {
  Select as Root,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@ui-sdk/react/select";
import type { ReactNode } from "react";

import { ChevronIcon } from "@/components/icons";
import { OptionList } from "@/components/options";
import { Clipped } from "@/components/popover";
import { itemsOf } from "@/lib/options";
import type { Option } from "@/lib/options";

interface SelectProps {
  /** The trigger's classes. */
  className: string;
  disabled?: boolean;
  /** What the trigger shows after the chosen label. A chevron that points down by default. */
  icon?: ReactNode;
  knownBy?: "date" | "name";
  /** Names the select. It shows beside or above the trigger, or only to assistive tech. */
  label: string;
  labelShown: boolean;
  onChoose: (value: string) => void;
  options: readonly Option[];
  /** What the trigger shows while nothing is chosen. */
  placeholder?: string;
  value: string | null;
}

const DOWN = <ChevronIcon className="text-muted size-3 shrink-0 rotate-180" />;

/**
 * The house select: a trigger the caller styles, and a list that pops from it with a check on
 * the chosen option. A visible label focuses the trigger when pressed, as a native one does.
 */
export const Select = ({
  className,
  disabled = false,
  icon = DOWN,
  knownBy,
  label,
  labelShown,
  onChoose,
  options,
  placeholder,
  value,
}: SelectProps) => {
  const items = itemsOf(options);
  const chosen = options.find((option) => option.value === value);

  return (
    <Root
      disabled={disabled}
      items={items}
      onValueChange={(next) => {
        if (next !== null) {
          onChoose(next);
        }
      }}
      value={value}
    >
      <SelectLabel className={labelShown ? "text-muted text-sm" : "sr-only"}>
        {label}
      </SelectLabel>
      <SelectTrigger className={className}>
        {chosen?.mark}
        <SelectValue className="min-w-0" placeholder={placeholder}>
          {chosen === undefined ? undefined : <Clipped>{chosen.label}</Clipped>}
        </SelectValue>
        {chosen?.state}
        {icon}
      </SelectTrigger>
      <OptionList knownBy={knownBy} options={options} />
    </Root>
  );
};
