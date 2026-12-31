import { memo, useMemo, useSyncExternalStore } from "react";
import type { CSSProperties, ReactNode } from "react";

import { Solid } from "@/components/icons";
import { PageLink } from "@/components/page-link";
import { Clipped } from "@/components/popover";
import {
  FoldIcon,
  OuterIcon,
  StepMark,
  ThingIcon,
} from "@/components/topology-icon";
import {
  ThingMark,
  TroubleMark,
  WayMark,
  ZoneMark,
} from "@/components/topology-mark";
import { hrefOf } from "@/lib/route";
import { getNow, subscribe } from "@/lib/store";
import { OUTSIDES } from "@/lib/topology";
import type { Graph, MachineThing, Site } from "@/lib/topology";
import type { Box, Tile } from "@/lib/topology-boxes";
import { pickHref, wayHref } from "@/lib/topology-href";
import type { Link } from "@/lib/topology-links";
import type { Bright } from "@/lib/topology-lit";
import { marksOf } from "@/lib/topology-marks";
import type { Marks } from "@/lib/topology-marks";
import type { Plan } from "@/lib/topology-plan";
import { remOf } from "@/lib/topology-room";
import { nowText } from "@/lib/topology-rows";
import { hiddenTrouble, unseenText } from "@/lib/topology-said";
import { ZONE_LABEL } from "@/lib/topology-scene";
import type { Measure } from "@/lib/topology-text";
import { treeOf } from "@/lib/topology-tree";
import { internetNotes, reachedText, WAY_LABEL } from "@/lib/topology-words";

/** What stands out on the map now. */
export interface Marked {
  /** What the way of the picked or the hovered thing is made of, or null while there is none. */
  readonly bright: Pick<Bright, "ids" | "steps"> | null;
  /** The icons and boxes where a search found something, or null while nothing is searched. */
  readonly found: ReadonlySet<string> | null;
  /** The icon or the box of what is picked. */
  readonly picked: string | null;
}

const WHOLE = hrefOf({ kind: "topology" });
const NONE: readonly never[] = [];

const marksFor = (id: string, { bright, found, picked }: Marked) =>
  ({
    isFound: found?.has(id) === true,
    isLit: bright?.ids.has(id) === true,
    isPicked: picked === id,
    step: picked === null ? undefined : bright?.steps.get(id),
  }) satisfies Marks;

const placed = ({
  height,
  width,
  x,
  y,
}: Pick<Box, "height" | "width" | "x" | "y">) =>
  ({
    height: remOf(height),
    transform: `translate(${remOf(x)}, ${remOf(y)})`,
    width: remOf(width),
  }) satisfies CSSProperties;

const Edge = ({ box, marks }: { box: Box; marks: Marks }) => (
  <span
    aria-hidden="true"
    className="topology-box"
    data-kind={box.kind}
    data-lit={marks.isLit ? "" : undefined}
    data-picked={marks.isPicked ? "" : undefined}
    data-reach={box.reach ?? undefined}
    style={placed(box)}
  />
);

interface HeadProps {
  box: Box;
  children: ReactNode;
  marks: Marks;
}

const Head = ({ box, children, marks, name }: HeadProps & { name: string }) => (
  <>
    <span className="topology-tab">
      {children}
      <StepMark step={marks.step} />
    </span>
    <span
      className="topology-title-words"
      style={{ maxWidth: remOf(box.free) }}
    >
      <Clipped className="topology-title-name" under=".topology-title">
        {name}
      </Clipped>
      {box.about === null ? null : (
        <span className="topology-about">{box.about}</span>
      )}
    </span>
  </>
);

const titleOf = (box: Box) => ({
  className: "topology-title",
  "data-kind": box.kind,
  "data-reach": box.reach ?? undefined,
  style: {
    transform: `translate(${remOf(box.x)}, ${remOf(box.y)})`,
    width: remOf(box.width),
  },
});

const PlainTitle = ({ box, children, marks }: HeadProps) => (
  <span
    aria-hidden="true"
    data-lit={marks.isLit ? "" : undefined}
    {...titleOf(box)}
  >
    <Head box={box} marks={marks} name={box.name}>
      {children}
    </Head>
  </span>
);

const MachineTitleView = ({
  box,
  marks,
  site,
}: {
  box: Box;
  marks: Marks;
  site: Site;
}) => {
  const { machine } = site;
  const isCalm = machine.isUp && machine.trouble === null;
  const read = () => (isCalm ? null : nowText(machine, getNow()));
  const state = useSyncExternalStore(subscribe, read, read);

  const said = [
    machine.name,
    "Machine",
    box.about,
    state,
    reachedText(site, machine),
  ]
    .filter((each) => each !== null)
    .join(". ");

  return (
    <PageLink
      {...marksOf(marks)}
      {...titleOf(box)}
      data-off={machine.isUp ? undefined : ""}
      data-thing={machine.id}
      href={marks.isPicked ? WHOLE : pickHref(machine)}
    >
      <span aria-hidden="true" className="contents">
        <Head box={box} marks={marks} name={machine.name}>
          <ThingMark thing={machine} />
        </Head>
        {state === null ? null : (
          <span
            className="topology-state"
            data-tone={machine.trouble ?? undefined}
          >
            <TroubleMark trouble={machine.trouble} />
            <span className="truncate">{state}</span>
          </span>
        )}
      </span>
      <span className="sr-only">{said}</span>
    </PageLink>
  );
};

const MachineTitle = memo(MachineTitleView);

const NetTitle = ({ box, marks }: { box: Box; marks: Marks }) => (
  <PageLink
    {...marksOf(marks)}
    {...titleOf(box)}
    data-thing="tailscale"
    href={marks.isPicked ? WHOLE : wayHref("tailscale")}
  >
    <Head box={box} marks={marks} name={box.name}>
      <WayMark way="tailscale" />
    </Head>
  </PageLink>
);

const Note = ({
  box: { note },
  isLit,
  unseen,
}: {
  box: Box;
  isLit: boolean;
  unseen: number;
}) => {
  const text = [note?.text ?? "", unseenText(unseen) ?? ""]
    .filter((each) => each !== "")
    .join(". ");

  return note === null || text === "" ? null : (
    <span
      className="topology-note"
      data-lit={isLit ? "" : undefined}
      style={placed(note)}
    >
      {text}
    </span>
  );
};

interface MapProps extends Marked {
  graph: Graph;
  links: readonly Link[];
  measure: Measure;
  onFold: (id: string) => void;
  opened: ReadonlySet<string>;
  plan: Pick<Plan, "hidden" | "layout">;
  unseen: ReadonlyMap<string, number>;
}

const isDevice = ({ parent }: Tile) => parent === "tailscale";

const MapView = ({
  bright,
  found,
  graph,
  links,
  measure,
  onFold,
  opened,
  picked,
  plan: { hidden, layout },
  unseen,
}: MapProps) => {
  const tree = treeOf(layout);

  const siteOf = useMemo(() => {
    const sites = new Map(graph.sites.map((site) => [site.machine.name, site]));

    return (id: string) => sites.get(graph.things.get(id)?.machine ?? "");
  }, [graph]);

  const marks = (id: string) => marksFor(id, { bright, found, picked });

  const iconOf = (tile: Tile, of: string) => {
    const { id } = tile;
    const thing = graph.things.get(id);
    const site = siteOf(id);
    const shared = { marks: marks(id), tile };

    if (thing !== undefined && site !== undefined) {
      const small = isDevice(tile) ? "device" : "small";

      return (
        <ThingIcon
          {...shared}
          measure={measure}
          site={site}
          standing={thing.kind === "machine" ? small : "part"}
          thing={thing}
        />
      );
    }

    const outside = OUTSIDES.find((each) => each === id);

    if (id === "internet" || outside !== undefined) {
      return (
        <OuterIcon
          {...shared}
          measure={measure}
          notes={outside === undefined ? internetNotes(graph, links) : NONE}
          way={outside ?? "internet"}
        />
      );
    }

    return (
      <FoldIcon
        {...shared}
        isOpen={opened.has(id)}
        of={of}
        onFold={onFold}
        trouble={hiddenTrouble(graph, hidden.get(id) ?? NONE)}
      />
    );
  };

  const icons = (parent: string, label: string, of = "") => {
    const tiles = tree.tiles.get(parent) ?? NONE;

    return tiles.length === 0 ? null : (
      <ul aria-label={label}>
        {tiles.map((tile) => (
          <li key={tile.id}>{iconOf(tile, of)}</li>
        ))}
      </ul>
    );
  };

  const zoneOf = (box: Box, machine: MachineThing) => {
    const own = marks(box.id);

    return box.reach === null ? null : (
      <li key={box.id}>
        <Edge box={box} marks={own} />
        <PlainTitle box={box} marks={own}>
          <ZoneMark reach={box.reach} />
        </PlainTitle>
        {icons(
          box.id,
          `${ZONE_LABEL[box.reach]}, on ${machine.name}`,
          `on ${machine.name}`
        )}
      </li>
    );
  };

  const blockOf = (box: Box) => {
    const site = siteOf(box.id);
    const own = marks(box.id);
    const zones = tree.boxes.get(box.id) ?? NONE;

    return site === undefined ? null : (
      <li key={box.id}>
        <Edge box={box} marks={own} />
        <MachineTitle box={box} marks={own} site={site} />
        {zones.length === 0 ? null : (
          <ul aria-label={`On ${site.machine.name}`}>
            {zones.map((zone) => zoneOf(zone, site.machine))}
          </ul>
        )}
        <Note box={box} isLit={own.isLit} unseen={unseen.get(box.id) ?? 0} />
      </li>
    );
  };

  const machinesIn = (parent: string, where: string) => {
    const boxes = tree.boxes.get(parent) ?? NONE;
    const blocks = boxes.filter(({ kind }) => kind === "block");
    const yards = boxes.filter(({ kind }) => kind === "yard");

    return (
      <>
        {blocks.length === 0 ? null : (
          <ul aria-label={`Machines${where}`}>{blocks.map(blockOf)}</ul>
        )}
        {yards.map((box) => {
          const own = marks(box.id);

          return (
            <div key={box.id}>
              <Edge box={box} marks={own} />
              <PlainTitle box={box} marks={own}>
                <Solid className="size-4 shrink-0" name="machines" />
              </PlainTitle>
              {icons(box.id, `${box.name}${where}`)}
            </div>
          );
        })}
      </>
    );
  };

  const net = tree.boxes.get("")?.find(({ kind }) => kind === "net");

  return (
    <div className="topology-things">
      {icons("", "Outside")}
      {net === undefined ? null : (
        <fieldset aria-label={WAY_LABEL.tailscale} className="contents">
          <Edge box={net} marks={marks(net.id)} />
          <NetTitle box={net} marks={marks(net.id)} />
          <Note box={net} isLit={marks(net.id).isLit} unseen={0} />
          {icons(net.id, "Devices", "on Tailscale")}
          {machinesIn(net.id, " on Tailscale")}
        </fieldset>
      )}
      {machinesIn("", net === undefined ? "" : " not on Tailscale")}
    </div>
  );
};

/**
 * The boxes of the map and the icons in them. It is a list of lists too: each machine, from where
 * its things can be reached, and those things, with who reaches each in words.
 */
export const TopologyMap = memo(MapView);
