import { memo } from "react";

import { ToolGlyph, WorldGlyph } from "@/components/factory-glyphs";
import { hub } from "@/components/factory-hub";
import { useKeptLook } from "@/components/use-look";
import { useMedia } from "@/components/use-media";
import { countText } from "@/lib/count";
import type { Piece } from "@/lib/factory";
import { factoryLook, PRESETS, WORLDS } from "@/lib/factory-look";
import type { WorldId } from "@/lib/factory-look";
import { besidePlace } from "@/lib/factory-places";
import type { FloorPlace } from "@/lib/factory-places";

const PHONE = "(width < 40rem)";

const nameOf = (world: WorldId) =>
  PRESETS.find(({ look }) => look.world === world)?.name ?? world;

const goTo = (world: WorldId) => {
  factoryLook.choose({ ...factoryLook.kept(), world });
};

const Worlds = () => {
  const { Select, Tip } = hub();
  const { kept } = useKeptLook();
  const isPhone = useMedia(PHONE);

  return isPhone ? (
    <Select
      className="factory-world-now"
      label="World"
      labelShown={false}
      onChoose={(chosen) => {
        const world = WORLDS.find((each) => each === chosen);

        if (world !== undefined) {
          goTo(world);
        }
      }}
      options={WORLDS.map((world) => ({
        label: nameOf(world),
        mark: <WorldGlyph world={world} />,
        value: world,
      }))}
      value={kept.world}
    />
  ) : (
    <fieldset aria-label="World" className="factory-worlds">
      {WORLDS.map((world) => (
        <Tip key={world} label={nameOf(world)}>
          <button
            aria-label={nameOf(world)}
            aria-pressed={world === kept.world}
            className="factory-tool"
            onClick={() => {
              goTo(world);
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

const counted = (count: number, one: string) =>
  count === 1 ? `1 ${one}` : `${countText(count)} ${one}s`;

/** How much work there is and on how many machines, a phone going without the machines. */
export const AllSaid = ({ pieces }: { pieces: readonly Piece[] }) => {
  const agents = pieces.filter(({ kind }) => kind === "agent").length;
  const tasks = pieces.length - agents;
  const machines = new Set(pieces.map(({ machine }) => machine)).size;

  if (pieces.length === 0) {
    return "No agents";
  }

  return (
    <>
      {counted(agents, "agent")}
      {tasks === 0 ? null : `, ${counted(tasks, "task")}`}
      <span className="max-sm:hidden">
        {` on ${counted(machines, "machine")}`}
      </span>
    </>
  );
};

/** What the floor shows from near: a place, or one piece of the work. */
export interface Near {
  readonly place: FloorPlace | null;
  /** What there is at a place, which the path names, or the title of the one piece. */
  readonly said: readonly string[];
}

const isBetween = (said: readonly string[], at: number) =>
  at > 0 && at < said.length - 1;

const NearSaid = ({ near, onLetGo }: { near: Near; onLetGo: () => void }) => {
  const { ChevronIcon, Clipped, PageLink } = hub();

  return (
    <span className="factory-near">
      <PageLink
        className="factory-back"
        href={hrefTo({ at: null, machine: null })}
        onClick={onLetGo}
      >
        <ChevronIcon className="size-3 -rotate-90" />
        <span>Floor</span>
      </PageLink>
      <Clipped className={near.place === null ? "text-fg" : ""}>
        {near.said.map((part, at) => (
          <span
            className={isBetween(near.said, at) ? "max-sm:hidden" : ""}
            key={part}
          >
            {at === 0 ? part : `, ${part}`}
          </span>
        ))}
      </Clipped>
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
  /** All the work on the page. */
  pieces: readonly Piece[];
  places: readonly FloorPlace[];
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
    pieces,
    places,
  }: FactoryBarProps) => {
    const { FACTORY_KEYS, ListBar, ACTION, Tip } = hub();
    const keyName = FACTORY_KEYS.floor.toUpperCase();
    const place = near?.place ?? null;

    return (
      <ListBar
        said={
          near === null ? (
            <AllSaid pieces={pieces} />
          ) : (
            <NearSaid near={near} onLetGo={onLetGo} />
          )
        }
      >
        {place === null ? null : <Steps place={place} places={places} />}
        {isShown && (canDraw || isLooking) ? (
          <>
            <Worlds />
            <button
              aria-controls={isLooking ? lookId : undefined}
              aria-expanded={isLooking}
              className={`${ACTION} ${near === null || isLooking ? "" : "max-sm:hidden"}`}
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
            className={isShown ? "factory-tool" : ACTION}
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
