import { memo, useId, useSyncExternalStore } from "react";
import type { CSSProperties, PropsWithChildren } from "react";

import { ServiceMark, SystemMark } from "@/components/brand";
import { ChevronIcon } from "@/components/icons";
import { PageLink } from "@/components/page-link";
import { Clipped } from "@/components/popover";
import { ThingMark, WayMark } from "@/components/topology-mark";
import { hasMark, serviceBrand } from "@/lib/brands";
import { countText } from "@/lib/count";
import { LEVEL_WORD } from "@/lib/machines";
import { hrefOf, pickHref, wayHref } from "@/lib/route";
import { getNow, subscribe } from "@/lib/store";
import type { Graph, MachineThing, Site, Thing } from "@/lib/topology";
import { mayBeOpen } from "@/lib/topology-links";
import { remOf } from "@/lib/topology-map";
import type {
  Card as CardPlace,
  Fold,
  Row as RowPlace,
} from "@/lib/topology-map";
import {
  atText,
  factOn,
  foldText,
  metersOf,
  nowText,
  TROUBLE_TONE,
} from "@/lib/topology-rows";
import { KIND_LABEL, reachedText, WAY_LABEL } from "@/lib/topology-words";

/** Which things stand out on the map now, by id. */
export interface Marked {
  /** What a search found, or null while nothing is searched. */
  readonly found: ReadonlySet<string> | null;
  /** What stays bright, or null while nothing is picked. */
  readonly lit: ReadonlySet<string> | null;
  readonly picked: string | null;
}

const WHOLE = hrefOf({ kind: "topology" });

interface PickProps extends PropsWithChildren {
  className: string;
  href: string;
  id: string;
  isFound: boolean;
  isLit: boolean;
  isPicked: boolean;
}

const Pick = ({
  children,
  className,
  href,
  id,
  isFound,
  isLit,
  isPicked,
}: PickProps) => (
  <PageLink
    aria-current={isPicked ? "true" : undefined}
    className={`topology-thing ${className}`}
    data-found={isFound ? "" : undefined}
    data-lit={isLit ? "" : undefined}
    data-thing={id}
    href={isPicked ? WHOLE : href}
  >
    {children}
  </PageLink>
);

const markedOf = ({ found, lit, picked }: Marked, id: string) => ({
  id,
  isFound: found?.has(id) === true,
  isLit: lit?.has(id) === true,
  isPicked: picked === id,
});

const Now = ({
  fact = null,
  thing,
}: {
  fact?: string | null;
  thing: Thing;
}) => {
  const said = () => nowText(thing, getNow());
  const now = useSyncExternalStore(subscribe, said, said);
  const text = [now, fact].filter((each) => each !== null).join(", ");

  return text === "" ? null : (
    <span
      className={`ml-auto shrink-0 text-xs whitespace-nowrap ${thing.trouble === null ? "text-muted" : TROUBLE_TONE[thing.trouble]}`}
    >
      {text}
    </span>
  );
};

const HEAD = "flex h-11 w-full items-center gap-2 rounded-t-panel px-3 text-sm";

type RowThing = Exclude<Thing, MachineThing>;

interface RowProps extends Omit<PickProps, "children" | "className" | "href"> {
  fact: string | null;
  isPhone: boolean;
  isUnder: boolean;
  reached: string | null;
  thing: RowThing;
}

const RowView = ({
  fact,
  isPhone,
  isUnder,
  reached,
  thing,
  ...pick
}: RowProps) => {
  const at = atText(thing);

  return (
    <Pick
      {...pick}
      className={`flex w-full flex-col justify-center pr-3 text-sm ${isPhone ? "min-h-14 py-2" : "h-9"} ${isUnder ? "pl-8" : "pl-3"} ${thing.text === "Offline" ? "text-muted" : ""}`}
      href={pickHref(thing)}
    >
      <span className="flex min-w-0 items-center gap-2">
        <ThingMark thing={thing} />
        <Clipped className="min-w-0">{thing.name}</Clipped>
        {at === null ? null : (
          <span className="text-muted shrink-0 font-mono text-xs whitespace-nowrap">
            {at}
          </span>
        )}
        <Now fact={fact} thing={thing} />
      </span>
      <span className="sr-only">{`. ${KIND_LABEL[thing.kind]}. `}</span>
      {reached === null ? null : (
        <span
          className={
            isPhone ? "text-muted pl-6 text-xs wrap-anywhere" : "sr-only"
          }
        >
          {reached}
        </span>
      )}
    </Pick>
  );
};

const Row = memo(RowView);

const Meters = ({
  isPhone,
  machine,
}: {
  isPhone: boolean;
  machine: MachineThing;
}) => {
  const meters = metersOf(machine.of);

  const shown = isPhone ? meters.filter(({ level }) => level !== "ok") : meters;

  return (
    <span className="text-muted ml-auto flex shrink-0 gap-3 text-xs whitespace-nowrap tabular-nums">
      {shown.map(({ key, label, level, percent }) => (
        <span key={key}>
          {label}{" "}
          <span
            className={
              level === "ok"
                ? "text-fg"
                : TROUBLE_TONE[level === "high" ? "failed" : "look"]
            }
          >
            {percent}
            {level === "ok" ? null : (
              <span className="sr-only">{`, ${LEVEL_WORD[level]}`}</span>
            )}
          </span>
        </span>
      ))}
    </span>
  );
};

const MachineHead = ({
  isPhone,
  machine,
  marked,
  site,
}: {
  isPhone: boolean;
  machine: MachineThing;
  marked: Marked;
  site: Site;
}) => {
  const reached = reachedText(site, machine);

  return (
    <Pick
      {...markedOf(marked, machine.id)}
      className={`${HEAD} ${machine.isUp ? "" : "text-muted"}`}
      href={pickHref(machine)}
    >
      <SystemMark machine={machine.of} />
      <Clipped className="font-button min-w-0">{machine.name}</Clipped>
      {machine.isUp ? (
        <Meters isPhone={isPhone} machine={machine} />
      ) : (
        <Now thing={machine} />
      )}
      {reached === null ? null : (
        <span className="sr-only">{`. ${reached}`}</span>
      )}
    </Pick>
  );
};

const MARKS_SHOWN = 4;

const Marks = ({ things }: { things: Site["things"] }) => {
  const units = new Set(
    things.flatMap((thing) =>
      mayBeOpen(thing) ? [thing.of.unit ?? thing.of.name] : []
    )
  );

  const marked = [...units].filter((unit) => hasMark(serviceBrand(unit)));

  return (
    <span className="flex shrink-0 gap-1 opacity-70">
      {marked.slice(0, MARKS_SHOWN).map((unit) => (
        <ServiceMark key={unit} unit={unit} />
      ))}
    </span>
  );
};

const LineView = ({
  site,
  ...pick
}: Omit<PickProps, "children" | "className" | "href"> & { site: Site }) => {
  const { machine, things } = site;
  const isCalm = machine.isUp && machine.trouble === null;

  const cpu = isCalm
    ? metersOf(machine.of).find(({ key }) => key === "cpu")
    : undefined;

  return (
    <Pick
      {...pick}
      className={`flex h-9 w-full items-center gap-2 px-3 text-sm ${machine.isUp ? "" : "text-muted"}`}
      href={pickHref(machine)}
    >
      <SystemMark machine={machine.of} />
      <Clipped className="min-w-0">{machine.name}</Clipped>
      <Marks things={things} />
      {cpu === undefined ? (
        <Now thing={machine} />
      ) : (
        <span className="text-muted ml-auto shrink-0 text-xs tabular-nums">
          {`${cpu.label} ${cpu.percent}`}
        </span>
      )}
    </Pick>
  );
};

const Line = memo(LineView);

interface RowsProps {
  graph: Graph;
  id?: string;
  isPhone: boolean;
  marked: Marked;
  notes?: readonly string[];
  rows: readonly RowPlace[];
  siteOf: (thing: Thing) => Site | undefined;
}

const NO_NOTES: readonly string[] = [];

const Rows = ({
  graph,
  id: listId,
  isPhone,
  marked,
  notes = NO_NOTES,
  rows,
  siteOf,
}: RowsProps) =>
  rows.length + notes.length === 0 ? null : (
    <ul className="border-line border-t py-1" id={listId}>
      {rows.map(({ id, isUnder }) => {
        const thing = graph.things.get(id);
        const site = thing === undefined ? undefined : siteOf(thing);

        if (thing === undefined || site === undefined) {
          return null;
        }

        return (
          <li key={id}>
            {thing.kind === "machine" ? (
              <Line {...markedOf(marked, id)} site={site} />
            ) : (
              <Row
                {...markedOf(marked, id)}
                fact={factOn(thing, site.machine.of)}
                isPhone={isPhone}
                isUnder={isUnder}
                reached={reachedText(site, thing)}
                thing={thing}
              />
            )}
          </li>
        );
      })}
      {notes.map((note) => (
        <li
          className="text-muted flex h-9 items-center px-3 text-xs"
          key={note}
        >
          {note}
        </li>
      ))}
    </ul>
  );

const FoldEnd = ({
  fold,
  kind,
  listId,
  onFold,
}: {
  fold: Fold;
  kind: "machine" | "tailscale";
  listId: string;
  onFold: () => void;
}) => (
  <button
    aria-controls={fold.isOpen ? listId : undefined}
    aria-expanded={fold.isOpen}
    className={`topology-fold border-line text-muted hover:text-fg hover:bg-fg/4 flex h-[calc(2rem+1px)] w-full cursor-pointer items-center gap-2 border-t px-3 text-xs ${fold.isOpen ? "" : "rounded-b-panel"}`}
    onClick={onFold}
    type="button"
  >
    <ChevronIcon
      className={`size-3 shrink-0 transition-[rotate] duration-(--speed-turn) motion-reduce:transition-none ${fold.isOpen ? "rotate-180" : "rotate-90"}`}
    />
    {foldText(fold, kind)}
  </button>
);

interface CardProps extends Omit<RowsProps, "id" | "notes" | "rows"> {
  card: CardPlace;
  onFold: (id: string) => void;
}

const CardHead = ({
  card: { id, kind, rows },
  graph,
  isPhone,
  marked,
  siteOf,
}: Omit<CardProps, "onFold">) => {
  if (kind === "machines") {
    const all = rows.flatMap((row) => {
      const thing = graph.things.get(row.id);

      return thing?.kind === "machine" ? [thing] : [];
    });

    return (
      <div className={HEAD}>
        <h2 className="font-button">Machines</h2>
        <span className="text-muted ml-auto text-xs tabular-nums">
          {`${countText(all.filter(({ isUp }) => isUp).length)} of ${countText(all.length)} online`}
        </span>
      </div>
    );
  }

  if (kind !== "machine") {
    return (
      <Pick {...markedOf(marked, id)} className={HEAD} href={wayHref(kind)}>
        <WayMark way={kind} />
        <span className="font-button">{WAY_LABEL[kind]}</span>
      </Pick>
    );
  }

  const machine = graph.things.get(id);
  const site = machine === undefined ? undefined : siteOf(machine);

  return site === undefined ? null : (
    <MachineHead
      isPhone={isPhone}
      machine={site.machine}
      marked={marked}
      site={site}
    />
  );
};

/** One card of the map, where the drawing puts it, or in the page's own column on a phone. */
export const Card = ({ card, onFold, ...shared }: CardProps) => {
  const listId = useId();
  const { fold, height, id, kind, notes, rows, width, x, y } = card;

  const place: CSSProperties = {
    height: remOf(height),
    left: remOf(x),
    top: remOf(y),
    width: remOf(width),
  };

  return (
    <li
      className="topology-card border-line rounded-panel border"
      data-kind={kind}
      style={shared.isPhone ? undefined : place}
    >
      <CardHead card={card} {...shared} />
      <Rows {...shared} notes={notes} rows={rows} />
      {fold === null || (kind !== "machine" && kind !== "tailscale") ? null : (
        <>
          <FoldEnd
            fold={fold}
            kind={kind}
            listId={listId}
            onFold={() => {
              onFold(id);
            }}
          />
          <Rows {...shared} id={listId} rows={fold.rows} />
        </>
      )}
    </li>
  );
};
