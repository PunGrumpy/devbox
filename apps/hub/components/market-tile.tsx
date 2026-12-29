import "./market.css";
import { EntryMark } from "@/components/brand";
import type { EntryId } from "@/lib/market-ids";
import { entryOf } from "@/lib/marketplace";

const MARK_SHARE = 0.52;

/** The tile of an entry, in its brand's own colour. */
export const EntryTile = ({ id, size }: { id: EntryId; size: number }) => {
  const { ground, ink } = entryOf(id);

  return (
    <span
      className="market-tile"
      style={{ background: ground, color: ink, height: size, width: size }}
    >
      <EntryMark id={id} plain size={Math.round(size * MARK_SHARE)} />
    </span>
  );
};
