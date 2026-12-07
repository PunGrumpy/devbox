import {
  Select as Root,
  SelectContent,
  SelectItem,
  SelectItemIndicator,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "@ui-sdk/react/select";
import { Fragment } from "react";
import type { ReactNode } from "react";

import { POPUP, POPUP_ITEM } from "@/components/frame";
import { CheckIcon, ChevronIcon } from "@/components/icons";

/** One choice of a select. */
export interface Option {
  label: string;
  /** What shows before the label, in the list and in the trigger, such as a machine's state dot. */
  mark?: ReactNode;
  value: string;
}

interface SelectProps {
  /** The trigger's classes. */
  className: string;
  disabled?: boolean;
  /** What the trigger shows after the chosen label. A chevron that points down by default. */
  icon?: ReactNode;
  /** Names the select. It shows beside or above the trigger, or only to assistive tech. */
  label: string;
  labelShown: boolean;
  onChoose: (value: string) => void;
  options: readonly Option[];
  /** Draws a hairline after the first option, which stands apart from the rest. */
  setApart?: boolean;
  value: string;
}

const DOWN = <ChevronIcon className="text-label size-3 shrink-0 rotate-180" />;

/**
 * The house select: a trigger the caller styles, and a list that pops from it with a check on
 * the chosen option. A visible label focuses the trigger when pressed, as a native one does.
 */
export const Select = ({
  className,
  disabled = false,
  icon = DOWN,
  label,
  labelShown,
  onChoose,
  options,
  setApart = false,
  value,
}: SelectProps) => {
  const marked = options.some(({ mark }) => mark !== undefined);
  const chosen = options.find((option) => option.value === value);

  return (
    <Root
      disabled={disabled}
      items={options.map((option) => ({
        label: option.label,
        value: option.value,
      }))}
      onValueChange={(next) => {
        if (next !== null) {
          onChoose(next);
        }
      }}
      value={value}
    >
      <SelectLabel className={labelShown ? "text-nav text-soft" : "sr-only"}>
        {label}
      </SelectLabel>
      <SelectTrigger className={className}>
        {chosen?.mark}
        <SelectValue className="min-w-0 truncate" />
        {icon}
      </SelectTrigger>
      <SelectContent align="start" className={POPUP} keepMounted sideOffset={4}>
        {options.map((option, index) => (
          <Fragment key={option.value}>
            {setApart && index === 1 ? (
              <SelectSeparator className="bg-rule-half mx-1 my-1 h-px" />
            ) : null}
            <SelectItem
              className={`${POPUP_ITEM} ${marked ? "grid-cols-[7px_minmax(0,1fr)_0.875rem]" : "grid-cols-[minmax(0,1fr)_0.875rem]"}`}
              value={option.value}
            >
              {option.mark}
              <span className={`truncate ${marked ? "col-start-2" : ""}`}>
                {option.label}
              </span>
              <SelectItemIndicator
                className={`flex ${marked ? "col-start-3" : "col-start-2"}`}
              >
                <CheckIcon className="text-soft size-3.5" />
              </SelectItemIndicator>
            </SelectItem>
          </Fragment>
        ))}
      </SelectContent>
    </Root>
  );
};
