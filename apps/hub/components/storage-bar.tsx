import { roomText, sizeText } from "@/lib/disk-size";
import type { Filled } from "@/lib/storage-fill";

const PART = {
  came: "bg-page shadow-[inset_0_0_0_1.5px_var(--fg)]",
  free: "bg-fg/8",
  goes: "bg-fg",
  stays: "bg-muted/60",
} as const;

interface BarProps {
  filled: Filled;
  /** Whether it is the thin one of a row, which names no part. */
  thin?: boolean;
}

const partsOf = ({ came, free, goes, stays }: Filled) =>
  [
    { bytes: stays, key: "stays", size: sizeText(stays), word: "stays" },
    { bytes: goes, key: "goes", size: roomText(goes), word: "comes back" },
    { bytes: came, key: "came", size: roomText(came), word: "came back" },
    {
      bytes: free,
      key: "free",
      size: sizeText(free),
      word: came > 0 ? "free before" : "free",
    },
  ] as const;

/**
 * A machine's disk in one ink: what stays, what comes back, and what is free. What comes back keeps
 * 6 px however little it is, so that a full disk still shows it.
 */
export const DiskBar = ({ filled, thin = false }: BarProps) => {
  const parts = partsOf(filled);

  return (
    <div className="flex flex-col gap-2">
      <div
        aria-hidden="true"
        className={`rounded-chip flex gap-px overflow-hidden ${thin ? "h-1.5" : "h-3"}`}
      >
        {parts.map(({ bytes, key }) =>
          bytes > 0 ? (
            <span
              className={`basis-0 rounded-xs ${PART[key]} ${key === "goes" || key === "came" ? "min-w-1.5" : "min-w-0.5"}`}
              key={key}
              style={{ flexGrow: bytes }}
            />
          ) : null
        )}
      </div>
      {thin ? null : (
        <ul className="text-muted flex flex-wrap gap-x-4 gap-y-1 text-xs">
          {parts.map(({ bytes, key, size, word }) =>
            bytes > 0 ? (
              <li className="flex items-center gap-2" key={key}>
                <span
                  aria-hidden="true"
                  className={`size-2 rounded-xs ${PART[key]}`}
                />
                <span>
                  <span className="text-fg tabular-nums">{size}</span> {word}
                </span>
              </li>
            ) : null
          )}
        </ul>
      )}
    </div>
  );
};
