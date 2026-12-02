import { missingCount } from "@/lib/drift";
import type { Machine } from "@/lib/machines";
import { hrefOf } from "@/lib/route";

const thingsOf = (count: number) =>
  count === 1 ? "one thing" : `${count} things`;

/**
 * A quiet mark beside a machine's name when it chose something it does not have, which opens
 * its Setup tab. `tabIndex` takes it out of the Tab order where a list moves by arrow keys.
 */
export const MissingBadge = ({
  machine,
  tabIndex,
}: {
  machine: Machine;
  tabIndex?: number;
}) => {
  const count = missingCount(machine);

  if (count === 0) {
    return null;
  }

  return (
    <a
      className="bg-wash text-soft hover:text-ink relative inline-block shrink-0 rounded-full px-2 text-xs/[1.45] transition-[color] duration-100"
      href={hrefOf({ kind: "machine", name: machine.name, tab: "setup" })}
      tabIndex={tabIndex}
    >
      <span aria-hidden="true">{`${count} missing`}</span>
      <span className="sr-only">{`, which is missing ${thingsOf(count)} it chose`}</span>
    </a>
  );
};
