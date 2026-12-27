"use client";

import { Menu, MenuContent, MenuItem, MenuTrigger } from "@ui-sdk/react/menu";
import { useEffect, useRef, useState } from "react";

import { PILL, POPUP } from "@/components/frame";
import { Outline, PlusIcon } from "@/components/icons";
import type { OutlineName } from "@/components/icons";
import { isTakenElsewhere, keyOf, NEW_KEY } from "@/lib/chords";
import { ADD_MACHINE, openDialog } from "@/lib/dialog";
import type { Route } from "@/lib/route";
import type { Offer, Offers } from "@/lib/search";

interface Choice {
  readonly about: string;
  readonly icon: OutlineName;
  readonly label: string;
  readonly offer?: Offer;
  readonly to: Route | null;
}

const CHOICES = [
  {
    about: "A repo or an image to deploy",
    icon: "projects",
    label: "New project",
    offer: "projects",
    to: { kind: "project-form", of: null },
  },
  {
    about: "PostgreSQL on one of your machines",
    icon: "database",
    label: "New database",
    offer: "projects",
    to: { kind: "database-form" },
  },
  {
    about: "Made at a cloud provider, from a file",
    icon: "file",
    label: "New machine",
    offer: "provision",
    to: { kind: "provision" },
  },
  {
    about: "One you already have",
    icon: "machines",
    label: "Add a machine",
    to: null,
  },
] as const satisfies readonly Choice[];

interface ItemProps extends Pick<Choice, "about" | "icon" | "label"> {
  onSelect: () => void;
}

const Item = ({ about, icon, label, onSelect }: ItemProps) => (
  <MenuItem
    className="data-highlighted:bg-fg/8 rounded-row flex cursor-pointer gap-3 px-3 py-2 text-sm outline-none select-none"
    onSelect={onSelect}
    value={label}
  >
    <Outline className="text-muted h-lh w-4 shrink-0" name={icon} />
    <span className="min-w-0">
      {label}
      <span className="text-muted block text-xs">{about}</span>
    </span>
  </MenuItem>
);

interface NewMenuProps {
  className?: string;
  offers: Offers;
  onJump: (to: Route) => void;
}

/**
 * The page's one button that makes something: a project, a database, a machine from a file, or a machine that
 * is already there. It stands in the top bar, where a folded sidebar and a phone both leave it, and
 * C opens it.
 */
export const NewMenu = ({ className = "", offers, onJump }: NewMenuProps) => {
  const [open, setOpen] = useState(false);
  const adding = useRef(false);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (
        !isTakenElsewhere(event) &&
        keyOf(event) === NEW_KEY &&
        trigger.current?.checkVisibility() === true &&
        trigger.current.closest("[inert]") === null
      ) {
        event.preventDefault();
        trigger.current.focus();
        trigger.current.click();
      }
    };

    document.addEventListener("keydown", onKey);

    return () => {
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  return (
    <Menu
      onOpenChange={setOpen}
      onOpenChangeComplete={(opened) => {
        if (!opened && adding.current) {
          adding.current = false;
          openDialog(ADD_MACHINE);
        }
      }}
      open={open}
    >
      <MenuTrigger
        aria-keyshortcuts={NEW_KEY.toUpperCase()}
        ref={trigger}
        className={`${PILL} data-open:bg-fg/8 cursor-pointer ${className}`}
      >
        <PlusIcon />
        New
      </MenuTrigger>
      <MenuContent
        align="end"
        className={`${POPUP} w-72 outline-none`}
        sideOffset={4}
      >
        {CHOICES.flatMap((choice) =>
          "offer" in choice && !offers.has(choice.offer)
            ? []
            : [
                <Item
                  {...choice}
                  key={choice.label}
                  onSelect={() => {
                    if (choice.to === null) {
                      adding.current = true;
                    } else {
                      onJump(choice.to);
                    }
                  }}
                />,
              ]
        )}
      </MenuContent>
    </Menu>
  );
};
