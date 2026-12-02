import { Badge } from "@/components/frame";
import { missingCount } from "@/lib/drift";
import type { Machine } from "@/lib/machines";

/** A quiet mark beside a machine's name when it chose something it does not have. */
export const MissingBadge = ({ machine }: { machine: Machine }) => {
  const count = missingCount(machine);

  if (count === 0) {
    return null;
  }

  return (
    <Badge>
      <span aria-hidden="true">{`${count} missing`}</span>
      <span className="sr-only">{`, missing ${count} it chose`}</span>
    </Badge>
  );
};
