"use client";

import { ROW_CELLS } from "@/components/action-cells";
import type { ActionCells } from "@/components/action-cells";
import {
  ActionButton,
  ActionNotice,
  useMachineAction,
} from "@/components/actions";
import type { MachineActionControl } from "@/components/actions";
import { RowAct } from "@/components/row-act";

/** Update in a row: the button, which asks first, until the hub takes the update, and the answer. */
export const UpdateView = ({
  cells = ROW_CELLS,
  control,
}: {
  cells?: ActionCells;
  control: MachineActionControl;
}) => (
  <RowAct
    act={
      control.state?.phase === "done" && control.state.ok ? null : (
        <ActionButton
          action="update"
          className={cells.button}
          control={control}
        />
      )
    }
    cells={cells}
  >
    <ActionNotice control={control} eligible={["update"]} showLog={false} />
  </RowAct>
);

interface UpdateActionProps {
  cells?: ActionCells;
  name: string;
}

/** {@link UpdateView} with its own request, for the machine called `name`. */
export const UpdateAction = ({ cells, name }: UpdateActionProps) => {
  const control = useMachineAction(name);

  return <UpdateView cells={cells} control={control} />;
};
