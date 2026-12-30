import { memo } from "react";

import { ToolGlyph, WorldGlyph } from "@/components/factory-glyphs";
import { hub } from "@/components/factory-hub";
import { useKeptLook } from "@/components/use-look";
import { countText } from "@/lib/count";
import { factoryLook, PRESETS, WORLDS } from "@/lib/factory-look";
import { besidePlace } from "@/lib/factory-places";
import type { FloorPlace } from "@/lib/factory-places";

const nameOf = (world: (typeof WORLDS)[number]) =>
  PRESETS.find(({ look }) => look.world === world)?.name ?? world;

const Worlds = () => {
  const { Tip } = hub();
  const { kept } = useKeptLook();

  return (
    <fieldset aria-label="World" className="factory-worlds">
      {WORLDS.map((world) => (
        <Tip key={world} label={nameOf(world)}>
          <button
            aria-label={nameOf(world)}
            aria-pressed={world === kept.world}
            className="factory-tool"
            onClick={() => {
              factoryLook.choose({ ...factoryLook.kept(), world });
            }}
            type="button"
          >
            <WorldGlyph world={world} />
          </button>
        </Tip>
      ))}
    </fieldset>
  );
};

const hrefTo = ({ at, machine }: Pick<FloorPlace, "at" | "machine">) =>
  hub().hrefOf({ machine, at: at ?? undefined, kind: "agents" });

const StepTo = ({
  place,
  way,
}: {
  place: FloorPlace;
  way: "Next" | "Previous";
}) => {
  const { ChevronIcon, PageLink, Tip } = hub();
  const label = `${way}, ${place.name}`;

  return (
    <Tip label={label}>
      <PageLink
        aria-label={label}
        className="factory-tool"
        href={hrefTo(place)}
      >
        <ChevronIcon
          className={`size-3 ${way === "Next" ? "rotate-180" : ""}`}
        />
      </PageLink>
    </Tip>
  );
};

const Steps = ({
  place,
  places,
}: {
  place: FloorPlace;
  places: readonly FloorPlace[];
}) => {
  const beside = besidePlace(place, places);

  return beside === null ? null : (
    <div className="factory-steps">
      <span className="text-muted text-xs tabular-nums">
        {`${beside.nth} / ${beside.of}`}
      </span>
      <StepTo place={beside.before} way="Previous" />
      <StepTo place={beside.after} way="Next" />
    </div>
  );
};

/** What the floor shows from near: a place, or one piece of the work. */
export interface Near {
  /** How much is there, or null for one piece. */
  readonly count: number | null;
  readonly name: string;
  readonly place: FloorPlace | null;
}

const NearSaid = ({ near, onLetGo }: { near: Near; onLetGo: () => void }) => {
  const { ChevronIcon, PageLink } = hub();

  return (
    <span className="factory-near">
      <PageLink
        className="factory-back"
        href={hrefTo({ at: null, machine: null })}
        onClick={onLetGo}
      >
        <ChevronIcon className="size-3 -rotate-90" />
        Floor
      </PageLink>
      <span className="text-fg truncate">{near.name}</span>
      {near.count === null ? null : <span>{countText(near.count)}</span>}
    </span>
  );
};

interface FactoryBarProps {
  /** Whether this browser can draw a floor at all, so that there is one to change. */
  canDraw: boolean;
  isLooking: boolean;
  /** Whether a person wants the floor, though it may not be there. */
  isShown: boolean;
  /** The id of the panel where the look is chosen. */
  lookId: string;
  near: Near | null;
  /** Lets go of the piece that was picked, on the way back to the whole of the floor. */
  onLetGo: () => void;
  onLook: () => void;
  onToggle: () => void;
  places: readonly FloorPlace[];
  /** How much there is on the page. */
  said: string;
}

/**
 * The one bar over the Factory page: how much there is, or what is seen from near with the way back and
 * the ways to the places beside it, and at the right which world the floor is and what changes it.
 */
export const FactoryBar = memo(
  ({
    canDraw,
    isLooking,
    isShown,
    lookId,
    near,
    onLetGo,
    onLook,
    onToggle,
    places,
    said,
  }: FactoryBarProps) => {
    const { FACTORY_KEYS, ListBar, SMALL_ACTION, Tip } = hub();
    const keyName = FACTORY_KEYS.floor.toUpperCase();
    const place = near?.place ?? null;

    return (
      <ListBar
        said={near === null ? said : <NearSaid near={near} onLetGo={onLetGo} />}
      >
        {place === null ? null : <Steps place={place} places={places} />}
        {isShown && (canDraw || isLooking) ? (
          <>
            <Worlds />
            <button
              aria-controls={isLooking ? lookId : undefined}
              aria-expanded={isLooking}
              className={SMALL_ACTION}
              data-look=""
              onClick={onLook}
              type="button"
            >
              Look
            </button>
          </>
        ) : null}
        <Tip keys={[keyName]} label={isShown ? "Hide floor" : "Show floor"}>
          <button
            aria-keyshortcuts={keyName}
            aria-label={isShown ? "Hide floor" : undefined}
            className={isShown ? "factory-tool" : SMALL_ACTION}
            onClick={onToggle}
            type="button"
          >
            {isShown ? <ToolGlyph name="floor" /> : "Show floor"}
          </button>
        </Tip>
      </ListBar>
    );
  }
);

FactoryBar.displayName = "FactoryBar";
