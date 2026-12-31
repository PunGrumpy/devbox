import { memo, useSyncExternalStore } from "react";
import type { ReactNode } from "react";

import { MinusIcon, PlusIcon } from "@/components/icons";
import { PageLink } from "@/components/page-link";
import { Clipped } from "@/components/popover";
import { ThingMark, WayMark } from "@/components/topology-mark";
import { hrefOf } from "@/lib/route";
import { getNow, subscribe } from "@/lib/store";
import type { Outside, Site, Stand, Thing } from "@/lib/topology";
import type { Tile } from "@/lib/topology-boxes";
import { pickHref, wayHref } from "@/lib/topology-href";
import { marksOf } from "@/lib/topology-marks";
import type { Marks } from "@/lib/topology-marks";
import { remOf } from "@/lib/topology-room";
import {
  captionsOf,
  isAway,
  isClipped,
  saidOf,
  stateText,
} from "@/lib/topology-said";
import type { Caption, Standing } from "@/lib/topology-said";
import { outsideLabel } from "@/lib/topology-scene";
import { linesOf } from "@/lib/topology-text";
import type { Measure } from "@/lib/topology-text";
import type { Step } from "@/lib/topology-way";
import { WAY_LABEL } from "@/lib/topology-words";

const WHOLE = hrefOf({ kind: "topology" });
const STEP_MS = 60;
const MARK = "size-6";

const LETTER =
  "*:data-monogram:bg-transparent *:data-monogram:text-fg *:data-monogram:text-lg *:data-monogram:font-button *:data-monogram:outline-0";

/** The number that a part of the map wears on the way to what is picked. */
export const StepMark = ({ step }: { step: Step | undefined }) =>
  step === undefined ? null : (
    <span
      className="topology-step"
      data-tone={step.trouble ?? undefined}
      key={step.on}
      style={{ transitionDelay: `${(step.number - 1) * STEP_MS}ms` }}
    >
      {step.number}
    </span>
  );

const Words = ({
  captions,
  isCut,
  tile: { lines, name },
}: {
  captions: readonly Caption[];
  isCut: boolean;
  tile: Pick<Tile, "lines" | "name">;
}) => {
  const words = (
    <>
      {lines.map((line, at) => (
        <span className="topology-name" data-part key={`${at} ${line}`}>
          {line}
          {name.includes(`${line} ${lines[at + 1]}`) ? " " : ""}
        </span>
      ))}
      {captions.map(({ face, text, tone }, at) => (
        <span
          className="topology-cap"
          data-face={face}
          data-part
          data-tone={tone ?? undefined}
          key={`${at} ${text}`}
        >
          {at === 0 ? <span hidden>, </span> : null}
          {text}
        </span>
      ))}
    </>
  );

  return isCut ? <Clipped under=".topology-tile">{words}</Clipped> : words;
};

interface IconProps {
  captions: readonly Caption[];
  children: ReactNode;
  isAway?: boolean;
  isCut: boolean;
  marks: Marks;
  said: string;
  tile: Tile;
  tone?: Stand["trouble"];
}

const partsOf = ({ isAway: isOff, marks, tile, tone }: IconProps) => ({
  ...marksOf(marks),
  className: "topology-tile",
  "data-off": isOff === true ? "" : undefined,
  "data-thing": tile.id,
  "data-tone": tone ?? undefined,
  style: {
    height: remOf(tile.height),
    transform: `translate(${remOf(tile.centre - tile.width / 2)}, ${remOf(tile.top)})`,
    width: remOf(tile.width),
  },
});

const Inside = ({
  captions,
  children,
  isCut,
  marks,
  said,
  tile,
}: IconProps) => (
  <>
    <span aria-hidden="true" className="block">
      <span className="topology-icon">
        {children}
        <StepMark step={marks.step} />
      </span>
      <Words captions={captions} isCut={isCut} tile={tile} />
    </span>
    <span className="sr-only">{said}</span>
  </>
);

const Icon = ({ href, ...props }: IconProps & { href: string }) => (
  <PageLink {...partsOf(props)} href={props.marks.isPicked ? WHOLE : href}>
    <Inside {...props} />
  </PageLink>
);

interface ThingIconProps {
  marks: Marks;
  measure: Measure;
  site: Site;
  standing: Standing;
  thing: Thing;
  tile: Tile;
}

const ThingIconView = ({
  marks,
  measure,
  site,
  standing,
  thing,
  tile,
}: ThingIconProps) => {
  const read = () => stateText(thing, { now: getNow(), site, standing });
  const state = useSyncExternalStore(subscribe, read, read);

  const captions = captionsOf(
    tile,
    state === null ? [] : [state],
    thing.trouble
  );

  return (
    <Icon
      captions={captions}
      href={pickHref(thing)}
      isAway={isAway(thing)}
      isCut={isClipped(tile, captions, measure)}
      marks={marks}
      said={saidOf(thing, { captions, site, standing })}
      tile={tile}
      tone={thing.trouble}
    >
      <ThingMark className={`${MARK} ${LETTER}`} thing={thing} />
    </Icon>
  );
};

/** Something the hub knows of, as an icon with its name and how it is beneath. */
export const ThingIcon = memo(ThingIconView);

interface OuterIconProps extends Pick<
  ThingIconProps,
  "marks" | "measure" | "tile"
> {
  /** What it says beneath its name, before what never changes. */
  notes: readonly string[];
  way: Outside | "internet";
}

/** What stands outside every machine: the internet, GitHub, or where backups go. */
export const OuterIcon = ({
  marks,
  measure,
  notes,
  tile,
  way,
}: OuterIconProps) => {
  const captions = captionsOf(
    tile,
    notes.flatMap((note) => linesOf(note, tile.width, "cap", measure)),
    null
  );

  const name = way === "internet" ? WAY_LABEL.internet : outsideLabel(way);

  return (
    <Icon
      captions={captions}
      href={wayHref(way)}
      isCut={isClipped(tile, captions, measure)}
      marks={marks}
      said={[name, ...notes, ...tile.caps.map(({ text }) => text)].join(". ")}
      tile={tile}
    >
      <WayMark className={MARK} way={way} />
    </Icon>
  );
};

interface FoldIconProps extends Pick<ThingIconProps, "marks" | "tile"> {
  /** What it folds, in words after its name: `on node-1`. */
  of: string;
  isOpen: boolean;
  onFold: (id: string) => void;
  /** What is wrong with what it hides. */
  trouble: { text: string; tone: NonNullable<Stand["trouble"]> } | null;
}

/** The icon that stands for the things there is no room for. A press shows them, or hides them. */
export const FoldIcon = ({
  isOpen,
  marks,
  of,
  onFold,
  tile,
  trouble,
}: FoldIconProps) => {
  const captions = captionsOf(
    tile,
    trouble === null ? [] : [trouble.text],
    trouble?.tone ?? null
  );

  const props = {
    captions,
    marks,
    tile,
    children: isOpen ? (
      <MinusIcon className="size-4" />
    ) : (
      <PlusIcon className="size-4" />
    ),
    isCut: false,
    said: [`${tile.name} ${of}`, ...captions.map(({ text }) => text)].join(
      ". "
    ),
    tone: trouble?.tone ?? null,
  } satisfies IconProps;

  return (
    <button
      {...partsOf(props)}
      aria-expanded={isOpen}
      onClick={() => {
        onFold(tile.id);
      }}
      type="button"
    >
      <Inside {...props} />
    </button>
  );
};
