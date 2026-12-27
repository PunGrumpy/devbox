import { Tick } from "@/components/form";
import type { RootOp } from "@/lib/host";
import { OPS } from "@/lib/provision";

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
