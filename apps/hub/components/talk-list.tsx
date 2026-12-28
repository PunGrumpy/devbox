import { useId, useState } from "react";

import { ChevronIcon } from "@/components/icons";
import { TEXT_LINK } from "@/components/list";
import { PageLink } from "@/components/page-link";
import type { Holder } from "@/lib/connections";
import { countText } from "@/lib/count";
import { countWords } from "@/lib/host";
import { hrefOf } from "@/lib/route";
import { groupsOf, holderText, portsOf, seenText } from "@/lib/talk-words";
import type { TalkGroup, TalkRow } from "@/lib/talk-words";
import { nameOfHolder } from "@/lib/talks";
import type { End } from "@/lib/talks";
import { idOf } from "@/lib/topology";
import type { ThingName } from "@/lib/topology";

/** The ids of the things the map has, to lead only to those. */
export type OnMap = Pick<ReadonlySet<string>, "has">;

const NAME_LINK = "hover:underline underline-offset-3";

const Named = ({
  children,
  onMap,
  thing,
}: {
  children: string;
  onMap: OnMap;
  thing: ThingName | null;
}) =>
  thing === null || !onMap.has(idOf(thing)) ? (
    <bdi>{children}</bdi>
  ) : (
    <PageLink
      className={NAME_LINK}
      href={hrefOf({ kind: "topology", pick: thing })}
    >
      <bdi>{children}</bdi>
    </PageLink>
  );

const Holders = ({
  holders,
  machine,
  onMap,
}: {
  holders: readonly Holder[];
  machine: string;
  onMap: OnMap;
}) =>
  holders.length === 0
    ? "an unknown process"
    : holders.map((holder, at) => (
        <span key={`${holder.kind} ${holder.name}`}>
          {at === 0 ? "" : " or "}
          <Named onMap={onMap} thing={nameOfHolder(machine, holder)}>
            {holderText(holder)}
          </Named>
        </span>
      ));

const Other = ({
  end,
  isWithin,
  onMap,
}: {
  end: End;
  isWithin: boolean;
  onMap: OnMap;
}) => {
  if (end.kind === "address") {
    return <span className="font-mono text-xs">{end.address}</span>;
  }

  if (end.kind === "visitors") {
    return `${countText(end.count)} ${end.count === 1 ? "visitor" : "visitors"}`;
  }

  const { holders, machine } = end;

  if (isWithin) {
    return <Holders holders={holders} machine={machine} onMap={onMap} />;
  }

  const self = (
    <Named onMap={onMap} thing={{ machine, kind: "machine", name: machine }}>
      {machine}
    </Named>
  );

  return holders.length === 0 ? (
    self
  ) : (
    <>
      <Holders holders={holders} machine={machine} onMap={onMap} />
      <span className="text-muted">{" on "}</span>
      {self}
    </>
  );
};

const Arrow = ({ says, sign }: { says: string; sign: string }) => (
  <>
    <span aria-hidden="true" className="text-muted">
      {sign}
    </span>
    <span className="sr-only">{says}</span>
  </>
);

interface LineProps {
  isWhole: boolean;
  machine: string;
  onMap: OnMap;
  row: TalkRow;
}

const TalkLine = ({ isWhole, machine, onMap, row }: LineProps) => {
  const { other, own, port, way } = row;
  const isIn = way === "in";

  const that = <Other end={other} isWithin={way === "within"} onMap={onMap} />;

  const self =
    own.length === 0 && way !== "within" ? (
      machine
    ) : (
      <Holders holders={own} machine={machine} onMap={onMap} />
    );

  return (
    <li className="flex min-w-0 items-baseline gap-x-3 py-1 text-sm pointer-coarse:py-2">
      <span className="min-w-0 flex-1 wrap-anywhere">
        {isWhole ? (
          <>
            {isIn ? that : self} <Arrow says="to" sign="→" />{" "}
            {isIn ? self : that}
          </>
        ) : (
          <>
            <Arrow
              says={isIn ? "Connected from" : "Connects to"}
              sign={isIn ? "←" : "→"}
            />{" "}
            {that}
          </>
        )}{" "}
        <span className="text-muted font-mono text-xs">
          <span className="sr-only">at port </span>
          <span aria-hidden="true">:</span>
          {port}
        </span>
      </span>
      <span className="text-muted shrink-0 text-xs tabular-nums">
        {seenText(row)}
      </span>
    </li>
  );
};

interface ListProps extends Omit<LineProps, "row"> {
  rows: readonly TalkRow[];
}

const FEW = 6;

const Lines = ({ rows, ...line }: ListProps) => {
  const [isAll, setIsAll] = useState(false);
  const shown = isAll ? rows : rows.slice(0, FEW);

  return (
    <>
      <ul>
        {shown.map((row) => (
          <TalkLine {...line} key={row.id} row={row} />
        ))}
      </ul>
      {rows.length > FEW ? (
        <button
          className={`${TEXT_LINK} text-xs`}
          onClick={() => {
            setIsAll(!isAll);
          }}
          type="button"
        >
          {isAll ? `Show ${FEW}` : `Show all ${countText(rows.length)}`}
        </button>
      ) : null}
    </>
  );
};

const FOLDS_OVER = 3;

const Fold = ({
  group,
  ...line
}: Omit<ListProps, "rows"> & { group: TalkGroup }) => {
  const [isOpen, setIsOpen] = useState(false);
  const id = useId();

  return (
    <div>
      <button
        aria-controls={isOpen ? id : undefined}
        aria-expanded={isOpen}
        className="hover:bg-fg/4 rounded-chip -mx-2 flex w-[calc(100%+1rem)] items-center gap-x-2 px-2 py-1 text-left text-sm pointer-coarse:py-3"
        onClick={() => {
          setIsOpen(!isOpen);
        }}
        type="button"
      >
        <span className="flex-1">
          {`${group.label}, ${countWords(group.addresses ?? 0, "address", "addresses")}`}
          <Ports rows={group.rows} />
        </span>
        <ChevronIcon
          className={`text-muted size-3 shrink-0 ${isOpen ? "" : "rotate-180"}`}
        />
      </button>
      {isOpen ? (
        <div id={id}>
          <Lines {...line} rows={group.rows} />
        </div>
      ) : null}
    </div>
  );
};

const PORTS_SHOWN = 3;

const WAYS = [
  { isIn: false, says: "connects to port", sign: "→" },
  { isIn: true, says: "connected from, at port", sign: "←" },
] as const;

/** The ports of some talks, those this side connected to apart from those it was reached at. */
export const Ports = ({ rows }: { rows: readonly TalkRow[] }) => (
  <span className="text-muted flex shrink-0 gap-x-2 font-mono text-xs">
    {WAYS.map(({ isIn, says, sign }) => {
      const ports = portsOf(rows, isIn);
      const more = ports.length - PORTS_SHOWN;

      return ports.length === 0 ? null : (
        <span key={sign}>
          <span className="sr-only">{`, ${says} `}</span>
          <span aria-hidden="true">{`${sign} `}</span>
          {ports
            .slice(0, PORTS_SHOWN)
            .map((port) => `:${port}`)
            .join(" ")}
          {more > 0 ? ` +${more}` : ""}
        </span>
      );
    })}
  </span>
);

const isFolded = ({ addresses }: TalkGroup) =>
  addresses !== null && addresses > FOLDS_OVER;

const PARTS = [
  { isOpen: true, title: "Open now" },
  { isOpen: false, title: "Seen in the last day" },
] as const;

interface TalkListProps extends ListProps {
  folds: boolean;
}

const newestFirst = (a: TalkRow, b: TalkRow) => a.agoMs - b.agoMs;

/**
 * Talks in words, those open now apart from those seen before. Where it `folds`, many addresses of
 * one kind stand as their count, which a press opens.
 */
export const TalkList = ({ folds, rows, ...line }: TalkListProps) =>
  PARTS.map(({ isOpen, title }) => {
    const part = rows.filter(({ open }) => open > 0 === isOpen);

    const folded = folds ? groupsOf(line.machine, part).filter(isFolded) : [];

    const under = new Set(folded.flatMap((group) => group.rows));

    return part.length === 0 ? null : (
      <div key={title}>
        <h4 className="text-muted text-xs">{title}</h4>
        <Lines
          {...line}
          rows={part.filter((row) => !under.has(row)).toSorted(newestFirst)}
        />
        {folded.map((group) => (
          <Fold {...line} group={group} key={group.key} />
        ))}
      </div>
    );
  });
