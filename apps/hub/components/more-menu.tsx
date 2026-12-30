"use client";

import { Menu, MenuContent, MenuItem, MenuTrigger } from "@ui-sdk/react/menu";
import type { Ref } from "react";

import { POPUP, POPUP_ITEM } from "@/components/frame";
import { MoreIcon } from "@/components/icons";
import type { Stop } from "@/lib/one-stop";
import { useMenuOpen } from "@/lib/use-menu-open";

/** One line of a `MoreMenu`. */
export interface Choice {
  /** Set for one that waits while another act asks or runs. */
  readonly disabled?: boolean;
  readonly key: string;
  readonly label: string;
  readonly onSelect: () => void;
}

interface MoreMenuProps {
  /** Whether an act chosen here asks its question now, which a press on the button takes back. */
  asking: boolean;
  /** Whether the hub has been asked for one and has not answered. */
  busy: boolean;
  choices: readonly Choice[];
  /** Set where the page has one menu, so what it holds is in the page before it opens. */
  keepMounted?: boolean;
  /** What the menu is about, as a screen reader hears it. */
  name: string;
  onTakeBack: () => void;
  ref: Ref<HTMLButtonElement>;
  /** For a menu in a list that is one stop for Tab, what makes it one of the list's stops. */
  stop?: Stop;
  /** For a menu in a list the arrow keys move through, whether Tab stops here. */
  tabIndex?: number;
}

/**
 * Everything that can be done to one thing, behind one round button: on its own page, and at the
 * end of every row that names it. The button stays enabled while an act runs, so focus is not
 * dropped. Nothing at all where nothing can be done.
 */
export const MoreMenu = ({
  asking,
  busy,
  choices,
  keepMounted = false,
  name,
  onTakeBack,
  ref,
  stop,
  tabIndex,
}: MoreMenuProps) => {
  const menu = useMenuOpen(() => {
    if (asking) {
      onTakeBack();
    }

    return asking;
  });

  return choices.length === 0 ? null : (
    <Menu {...menu}>
      <MenuTrigger
        tabIndex={tabIndex}
        {...stop}
        aria-busy={busy}
        aria-label={`More actions for ${name}`}
        className="edge text-muted hover:text-fg data-open:text-fg relative grid size-(--control) shrink-0 cursor-pointer place-items-center rounded-full transition-[color,background-color,opacity] duration-(--speed-quick) [--fill:var(--page)] aria-busy:cursor-progress pointer-coarse:after:absolute pointer-coarse:after:-inset-3"
        ref={ref}
      >
        <MoreIcon className="size-4" />
      </MenuTrigger>
      <MenuContent
        align="end"
        className={`${POPUP} outline-none`}
        keepMounted={keepMounted}
        sideOffset={4}
      >
        {choices.map(({ disabled = false, key, label, onSelect }) => (
          <MenuItem
            className={`${POPUP_ITEM} data-disabled:cursor-default data-disabled:opacity-50`}
            disabled={disabled}
            key={key}
            onSelect={onSelect}
            value={key}
          >
            {label}
          </MenuItem>
        ))}
      </MenuContent>
    </Menu>
  );
};
