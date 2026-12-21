import type { ComponentProps } from "react";

import { missingCount } from "@/lib/drift";
import type { Machine } from "@/lib/machines";
import { hrefOf } from "@/lib/route";

type LinkProps = Pick<
  ComponentProps<"a">,
  "onFocus" | "onKeyDown" | "tabIndex"
>;

/**
 * A quiet mark beside a machine's name when it chose something it does not have, which opens
 * its Workspace tab. A list that moves by arrow keys passes its own Tab stop and key handling.
 */
export const MissingBadge = ({
  machine,
  ...link
}: { machine: Machine } & LinkProps) => {
  const count = missingCount(machine);

  if (count === 0) {
    return null;
  }

  return (
    <a
      className="bg-fg/4 text-muted hover:text-fg relative inline-block shrink-0 rounded-full px-2 text-xs transition-[color] duration-(--speed-quick) after:absolute after:-inset-1"
      href={hrefOf({ kind: "machine", name: machine.name, tab: "workspace" })}
      {...link}
    >
      {`${count} missing`}
      <span className="sr-only">, open Workspace</span>
    </a>
  );
};
