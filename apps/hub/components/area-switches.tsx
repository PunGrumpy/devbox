"use client";

import { Fragment, useId, useSyncExternalStore } from "react";

import type { Outline } from "@/components/icons";
import type { SettingCard } from "@/components/setting";
import type { Area, areasFor, mayHide } from "@/lib/nav";
import type { hrefOf } from "@/lib/route";
import type { Offers } from "@/lib/search";
import type { hiddenAreas } from "@/lib/view";

interface Shared {
  readonly ACTION: string;
  readonly areasFor: typeof areasFor;
  readonly hiddenAreas: typeof hiddenAreas;
  readonly hrefOf: typeof hrefOf;
  readonly mayHide: typeof mayHide;
  readonly Outline: typeof Outline;
  readonly SettingCard: typeof SettingCard;
}

const SWITCH =
  "border-muted before:bg-muted checked:bg-fg checked:border-fg checked:before:bg-page hover:border-fg flex h-5 w-8 shrink-0 cursor-pointer appearance-none items-center rounded-full border bg-transparent p-1 transition-[background-color,border-color] duration-(--speed-quick) before:size-2.5 before:rounded-full before:content-[''] checked:justify-end";

const hiddenIn = (kept: string) => new Set(kept.split(" ").filter(Boolean));

interface AreaSwitchProps extends Pick<Shared, "Outline"> {
  area: Area;
  isListed: boolean;
  onToggle: () => void;
}

const AreaSwitch = ({
  area: { counts, icon, label },
  isListed,
  onToggle,
  Outline: Mark,
}: AreaSwitchProps) => {
  const about = useId();
  const isCounted = counts !== undefined;

  return (
    <li>
      <label className="flex min-h-11 cursor-pointer items-center gap-3 px-4 py-2 text-sm">
        <Mark className="text-muted size-3.5 shrink-0" name={icon} />
        <span className="min-w-0 flex-1">
          {label}
          {isCounted ? (
            <span className="text-muted block text-xs" id={about}>
              Its count of agents that need you goes with it.
            </span>
          ) : null}
        </span>
        <input
          aria-checked={isListed}
          aria-describedby={isCounted ? about : undefined}
          aria-label={label}
          checked={isListed}
          className={SWITCH}
          onChange={onToggle}
          role="switch"
          type="checkbox"
        />
      </label>
    </li>
  );
};

interface AreaSwitchesProps {
  hub: Shared;
  offers: Offers;
}

/**
 * A switch for each of the hub's areas that the sidebar can do without, and a button that puts them
 * all back. Only one part of Settings has it, so its code comes later and is handed what it shares
 * with the rest of the hub, for the reason that `hub-parts.ts` gives.
 */
export const AreaSwitches = ({ hub, offers }: AreaSwitchesProps) => {
  const { choose, get, getServer, subscribe } = hub.hiddenAreas;
  const kept = useSyncExternalStore(subscribe, get, getServer);
  const hidden = hiddenIn(kept);

  const toggle = (href: string) => {
    const next = hiddenIn(get());

    if (!next.delete(href)) {
      next.add(href);
    }

    choose([...next].join(" "));
  };

  return (
    <hub.SettingCard
      action={
        <button
          aria-disabled={kept === ""}
          className={hub.ACTION}
          onClick={() => {
            choose("");
          }}
          type="button"
        >
          Show all
        </button>
      }
      note="Kept in this browser. A page you take out still opens from search and by its keys, and is in the sidebar while it is open."
    >
      {hub.areasFor(offers, hub.mayHide).map(({ areas, title }) => (
        <Fragment key={title}>
          {areas.map((area) => {
            const href = hub.hrefOf(area.to);

            return (
              <AreaSwitch
                area={area}
                isListed={!hidden.has(href)}
                key={href}
                onToggle={() => {
                  toggle(href);
                }}
                Outline={hub.Outline}
              />
            );
          })}
        </Fragment>
      ))}
    </hub.SettingCard>
  );
};
