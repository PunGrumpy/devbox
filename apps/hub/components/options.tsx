import {
  SelectContent,
  SelectEmpty,
  SelectInput,
  SelectItem,
  SelectItemIndicator,
  SelectList,
} from "@ui-sdk/react/select";

import { POPUP_ITEM, POPUP_SURFACE } from "@/components/frame";
import { CheckIcon, SearchIcon } from "@/components/icons";
import { Clipped } from "@/components/popover";
import type { Option } from "@/lib/options";

const LEAST_SEARCHED = 8;

const columnsOf = (options: readonly Option[]) => {
  const marked = options.some(({ mark }) => mark !== undefined);
  const stands = options.some(({ state = null }) => state !== null);

  if (marked) {
    return stands
      ? "grid-cols-[1rem_minmax(0,1fr)_0.875rem_0.875rem]"
      : "grid-cols-[1rem_minmax(0,1fr)_0.875rem]";
  }

  return "grid-cols-[minmax(0,1fr)_0.875rem]";
};

interface OptionListProps {
  className?: string;
  /** What a person knows one of `options` by, which the field over a long list asks for. */
  knownBy?: "date" | "name";
  options: readonly Option[];
}

/**
 * The list every picker of the page opens: each option's mark, its name, how it stands, and a check
 * on the chosen one, in columns that line up. One too long to take in at a glance has a field to search it.
 */
export const OptionList = ({
  className = "",
  knownBy = "name",
  options,
}: OptionListProps) => {
  const columns = columnsOf(options);
  const marked = options.some(({ mark }) => mark !== undefined);

  return (
    <SelectContent
      align="start"
      className={`${POPUP_SURFACE} flex max-h-[min(24rem,var(--available-height))] min-w-[max(13rem,var(--anchor-width))] flex-col overflow-hidden outline-none pointer-coarse:max-h-[min(32rem,var(--available-height))] ${className}`}
      sideOffset={4}
    >
      {options.length < LEAST_SEARCHED ? null : (
        <div className="border-line flex shrink-0 items-center gap-2 border-b px-4">
          <SearchIcon className="text-muted size-4 shrink-0" />
          <SelectInput
            aria-label={`Find by ${knownBy}`}
            autoCapitalize="none"
            autoComplete="off"
            autoCorrect="off"
            className="placeholder:text-muted h-10 min-w-0 flex-1 bg-transparent text-sm outline-none"
            placeholder={`Find by ${knownBy}`}
            spellCheck={false}
          />
        </div>
      )}
      <SelectEmpty className="text-muted hidden px-4 py-3 text-sm data-empty:block">
        {`Nothing by that ${knownBy}.`}
      </SelectEmpty>
      <SelectList className="min-h-0 overflow-y-auto overscroll-contain p-1 data-empty:hidden">
        {options.map(({ label, mark, note = null, said, state, value }) => (
          <SelectItem
            className={`${POPUP_ITEM} ${columns}`}
            key={value}
            label={label}
            value={value}
          >
            {mark}
            <span
              className={`flex min-w-0 items-baseline gap-2 ${marked ? "col-start-2" : ""}`}
            >
              <Clipped>{label}</Clipped>
              {note === null ? null : (
                <span className="text-muted min-w-0 shrink-[2] truncate text-xs">
                  {note}
                </span>
              )}
              {said === undefined ? null : (
                <span className="sr-only">{`, ${said}`}</span>
              )}
            </span>
            {state}
            <SelectItemIndicator className="-col-end-1 flex">
              <CheckIcon className="text-muted size-3.5" />
            </SelectItemIndicator>
          </SelectItem>
        ))}
      </SelectList>
    </SelectContent>
  );
};
