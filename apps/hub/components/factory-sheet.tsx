import { memo } from "react";
import type { KeyboardEvent } from "react";

import { DrawnMark } from "@/components/factory-marks";
import { needsYou } from "@/lib/agents";
import { lookOf, pieceSaid, partOf } from "@/lib/factory";
import type { Look, Piece } from "@/lib/factory";
import { SHEET } from "@/lib/floor";
import type { Floor } from "@/lib/floor";

const LINES = [
  "M5 6h15M5 9.25h11M5 12.5h7",
  "M5 6h12M5 9.25h15M5 12.5h7",
  "M5 6h16M5 9.25h9M5 12.5h7",
  "M5 6h13M5 9.25h14M5 12.5h7",
];

const linesOf = (key: string) =>
  LINES[(key.length + (key.codePointAt(key.length - 1) ?? 0)) % LINES.length];

const inkOf = (look: Look, id: string) =>
  ({
    cross: "m9.5 5.5 7 7m0-7-7 7",
    rest: "M5 12.5h7",
    text: linesOf(id),
    tick: "m8.5 9.25 3 3 6-6.5",
    unknown: "",
  })[look];

const AGENT_FOOT = { x: 12.5, y: 2 };

const STEPS = new Map([
  ["ArrowDown", 1],
  ["ArrowLeft", -1],
  ["ArrowRight", 1],
  ["ArrowUp", -1],
  ["End", Number.MAX_SAFE_INTEGER],
  ["Home", Number.MIN_SAFE_INTEGER],
]);

const onPieceKey = (event: KeyboardEvent<HTMLElement>) => {
  const step = STEPS.get(event.key);
  const list = event.currentTarget.closest("ul");

  if (step === undefined || list === null) {
    return;
  }

  const all = [...list.querySelectorAll<HTMLElement>("[data-piece]")];
  const next = Math.max(0, all.indexOf(event.currentTarget) + step);

  event.preventDefault();
  all[Math.min(all.length - 1, next)]?.focus();
};

interface SheetProps {
  agent: string | null;
  id: string;
  isAtWork: boolean;
  isCurrent: boolean;
  isFirst: boolean;
  isPicked: boolean;
  isYours: boolean;
  k: number;
  look: Look;
  onPick: (key: string) => void;
  said: string;
  x: number;
  y: number;
}

const Sheet = memo(
  ({
    agent,
    id,
    isAtWork,
    isCurrent,
    isFirst,
    isPicked,
    isYours,
    k,
    look,
    onPick,
    said,
    x,
    y,
  }: SheetProps) => (
    <li>
      <button
        aria-label={said}
        aria-pressed={isPicked}
        className="factory-piece"
        data-current={isCurrent ? "" : undefined}
        data-piece={id}
        onClick={() => {
          onPick(id);
        }}
        onKeyDown={onPieceKey}
        style={{
          height: SHEET.h * k,
          transform: `translate(${x * k}px, ${y * k}px)`,
          width: SHEET.w * k,
        }}
        tabIndex={isFirst ? 0 : -1}
        type="button"
      >
        <span className="factory-capsule" data-capsule />
        {agent === null ? null : (
          <svg
            aria-hidden="true"
            data-stays
            viewBox={`0 0 ${SHEET.w} ${SHEET.h}`}
          >
            <DrawnMark
              className={isAtWork ? "factory-agent" : "factory-agent-rests"}
              id={agent}
              size={15}
              {...AGENT_FOOT}
            />
            <g className="factory-flag" data-up={isYours ? "" : undefined}>
              <path className="factory-ink" d="M29.5 17.5V-15" />
              <path
                className="factory-alarm"
                d="M29.5-15.5h10l-3 3.75 3 3.75h-10z"
              />
            </g>
          </svg>
        )}
        <svg
          aria-hidden="true"
          data-look={look}
          data-sheet
          viewBox={`0 0 ${SHEET.w} ${SHEET.h}`}
        >
          <rect
            className="factory-paper"
            height={SHEET.h - 1.25}
            rx="2.5"
            width={SHEET.w - 1.25}
            x=".625"
            y=".625"
          />
          <path className="factory-writing" d={inkOf(look, id)} />
        </svg>
      </button>
    </li>
  )
);

Sheet.displayName = "Sheet";

interface SheetsProps {
  /** The piece the card is about, or the one a person picked. */
  current: string | null;
  floor: Floor;
  k: number;
  onPick: (key: string) => void;
  picked: string | null;
  /** All the work there is, in the order of the list. */
  pieces: readonly Piece[];
}

/** The pieces of work that have a place on the floor, in the order of the list. */
export const Sheets = memo(
  ({ current, floor: { spots }, k, onPick, picked, pieces }: SheetsProps) => {
    const spotOf = new Map(spots.map((spot) => [spot.key, spot]));
    const shown = pieces.filter(({ key }) => spotOf.has(key));
    const first = spotOf.has(current ?? "") ? current : shown[0]?.key;

    return (
      <ul aria-label="Work on the floor">
        {shown.map((piece) => {
          const spot = spotOf.get(piece.key);
          const isAgent = piece.kind === "agent" && piece.at === "agent";

          return spot === undefined ? null : (
            <Sheet
              agent={isAgent ? (piece.agent.app ?? piece.agent.name) : null}
              id={piece.key}
              isAtWork={
                isAgent && (piece.status === "working" || needsYou(piece.agent))
              }
              isCurrent={piece.key === current}
              isFirst={piece.key === first}
              isPicked={piece.key === picked}
              isYours={isAgent && needsYou(piece.agent)}
              k={k}
              key={`${piece.key}\n${partOf(piece)}`}
              look={lookOf(piece)}
              onPick={onPick}
              said={pieceSaid(piece)}
              x={spot.x}
              y={spot.y}
            />
          );
        })}
      </ul>
    );
  }
);

Sheets.displayName = "Sheets";
