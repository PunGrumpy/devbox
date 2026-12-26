"use client";

import { Menu, MenuContent, MenuItem, MenuTrigger } from "@ui-sdk/react/menu";

import { POPUP, POPUP_ITEM } from "@/components/frame";
import { CheckIcon, UpDownIcon } from "@/components/icons";
import { StandMark } from "@/components/mark";
import { Clipped } from "@/components/popover";
import { router } from "@/lib/route";
import type { Sibling } from "@/lib/siblings";

interface SwitcherProps {
  /** What the menu lists, such as `machine`. */
  of: string;
  siblings: readonly Sibling[];
}

/**
 * The button after a machine's or a project's name in the top bar, which opens a list of the others
 * with how each stands. It leads to the same tab of the one picked, and typing a name in the open
 * list goes to it.
 */
export const Switcher = ({ of, siblings }: SwitcherProps) => (
  <Menu>
    <MenuTrigger
      aria-label={`Switch to another ${of}`}
      className="text-muted hover:text-fg hover:bg-fg/4 data-open:text-fg data-open:bg-fg/8 rounded-chip relative grid h-6 w-5 shrink-0 cursor-pointer place-items-center pointer-coarse:after:absolute pointer-coarse:after:-inset-2"
    >
      <UpDownIcon className="size-3.5" />
    </MenuTrigger>
    <MenuContent
      align="start"
      className={`${POPUP} w-64 outline-none`}
      sideOffset={6}
    >
      {siblings.map(({ isCurrent, key, label, on, state, to }) => (
        <MenuItem
          aria-current={isCurrent ? "page" : undefined}
          className={`${POPUP_ITEM} grid-cols-[0.875rem_minmax(0,1fr)_auto]`}
          key={key}
          onSelect={() => {
            router.navigate(to);
          }}
          value={key}
        >
          <span className="text-muted flex">
            <StandMark look={state.look} />
          </span>
          <span className="flex min-w-0 items-baseline gap-2">
            <Clipped>{label}</Clipped>
            {on === null ? null : (
              <span className="text-muted min-w-0 shrink-[2] truncate text-xs">
                {on}
              </span>
            )}
            <span className="sr-only">{`, ${state.said}`}</span>
          </span>
          {isCurrent ? <CheckIcon className="size-3.5" /> : null}
        </MenuItem>
      ))}
    </MenuContent>
  </Menu>
);
