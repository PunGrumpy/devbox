import { SystemMark } from "@/components/brand";
import { StateMark } from "@/components/mark";
import { Select } from "@/components/select";
import { TOOL_SELECT } from "@/components/tab-parts";
import type { Machine } from "@/lib/machines";

interface MachineSelectProps {
  disabled?: boolean;
  machines: readonly Machine[];
  onChoose: (name: string) => void;
  value: string;
}

/** Picks one of the hub's machines, each by its system's mark, and says which are offline. */
export const MachineSelect = ({
  disabled = false,
  machines,
  onChoose,
  value,
}: MachineSelectProps) => (
  <Select
    className={TOOL_SELECT}
    disabled={disabled}
    label="Machine"
    labelShown={false}
    onChoose={onChoose}
    options={machines.map((machine) => ({
      label: machine.name,
      said: machine.state,
      state:
        machine.state === "offline" ? (
          <StateMark state={machine.state} />
        ) : null,
      mark: <SystemMark machine={machine} />,
      value: machine.name,
    }))}
    value={value}
  />
);
