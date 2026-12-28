import { useId, useState } from "react";

import { Tick } from "@/components/form";
import { ACTION, BusyLabel } from "@/components/frame";
import type { RootOp } from "@/lib/host";
import { OPS, opsSaid } from "@/lib/provision";

interface OpTicksProps {
  onPress: (op: RootOp) => void;
  ops: readonly RootOp[];
}

/** Each root op a new machine can allow, ticked where it is in `ops`. */
export const OpTicks = ({ onPress, ops }: OpTicksProps) => (
  <div className="grid grid-cols-1 gap-2 @lg:grid-cols-2">
    {OPS.map(({ label, op, why }) => (
      <Tick
        key={op}
        label={label}
        on={ops.includes(op)}
        onPress={() => {
          onPress(op);
        }}
        why={why}
      />
    ))}
  </div>
);

interface AllowedOpsProps extends OpTicksProps {
  place: Parameters<typeof opsSaid>[1];
}

/** What the hub may do as root there, in plain sentences, with {@link OpTicks} one press away. */
export const AllowedOps = ({ onPress, ops, place }: AllowedOpsProps) => {
  const [open, setOpen] = useState(false);
  const listId = useId();

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-start gap-x-4">
        <p
          aria-live="polite"
          className="text-muted min-w-0 flex-1 text-sm text-pretty"
        >
          {opsSaid(ops, place)}
        </p>
        <button
          aria-controls={listId}
          aria-expanded={open}
          aria-label={
            open ? "Done choosing" : "Change what the hub may do there"
          }
          className={ACTION}
          onClick={() => {
            setOpen(!open);
          }}
          type="button"
        >
          <BusyLabel busy={open} idle="Change" working="Done" />
        </button>
      </div>
      <div hidden={!open} id={listId}>
        <OpTicks onPress={onPress} ops={ops} />
      </div>
    </div>
  );
};
