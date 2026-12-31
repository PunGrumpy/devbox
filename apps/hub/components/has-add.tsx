"use client";

import { useMemo, useState } from "react";
import { createPortal } from "react-dom";

import { AddThings } from "@/components/add-things";
import { hub } from "@/components/has-hub";
import { partsOn } from "@/lib/add-fleet";
import { thingsOf, ticksIn } from "@/lib/add-picks";
import { countText } from "@/lib/count";
import type { Machine } from "@/lib/machines";
import { takesOthers } from "@/lib/other-tools";
import type { Spec, Tick } from "@/lib/recipe";
import { chosenSpec, saysSkills, ticksOf } from "@/lib/setup";
import type { SetupState } from "@/lib/setup";

import type { Thing, ThingKind } from "../../../packages/machine/src/setup";

const PARTS = ["agent", "app", "tool"] as const satisfies readonly ThingKind[];

const KINDS = [...PARTS, "skill"] as const satisfies readonly ThingKind[];

const NONE: readonly Thing[] = [];

interface AddButtonProps {
  onAdd: () => void;
  picked: readonly Thing[];
}

const AddButton = ({ onAdd, picked }: AddButtonProps) => {
  const { PRIMARY } = hub();
  const isOff = picked.length === 0;

  return (
    <button
      aria-disabled={isOff}
      className={PRIMARY}
      onClick={() => {
        if (!isOff) {
          onAdd();
        }
      }}
      type="button"
    >
      {isOff ? "Add" : `Add ${countText(picked.length)}`}
    </button>
  );
};

interface AddProps {
  machines: readonly Machine[];
  onAdd: (ticks: readonly Tick[]) => void;
  onClose: () => void;
}

const useFoot = ({ onAdd, onClose }: Omit<AddProps, "machines">) => {
  const [picked, setPicked] = useState(NONE);

  return {
    onClose,
    picked,
    onPick: setPicked,
    foot: (kept: readonly Thing[]) => (
      <AddButton
        onAdd={() => {
          onAdd(ticksIn(kept));
          onClose();
        }}
        picked={kept}
      />
    ),
  };
};

interface AddToMachineProps extends AddProps {
  machine: Machine;
  state: SetupState;
}

/** Adds what a machine does not have. `machines` are all of them. */
export const AddToMachine = ({
  machine,
  machines,
  onAdd,
  onClose,
  state,
}: AddToMachineProps) => {
  const { name } = machine;
  const use = useFoot({ onAdd, onClose });

  const others = useMemo(
    () => machines.filter((each) => each.name !== name),
    [machines, name]
  );

  const place = useMemo(() => {
    const wants = ticksOf(state, chosenSpec(machine));
    const asked = wants === null ? NONE : thingsOf(wants);

    return {
      name,
      kinds: saysSkills(machine) ? KINDS : PARTS,
      machine: name,
      others: { behind: takesOthers(machine) ? null : name, chosen: asked },
      things: [...partsOn(machine, state), ...asked],
    };
  }, [machine, name, state]);

  return (
    <AddThings
      label="On your other machines"
      machines={others}
      place={place}
      title={`Add to ${name}`}
      {...use}
    />
  );
};

interface AddToNewProps extends AddProps {
  /** The machine that installs the new one and takes no tool from mise yet, or null. */
  behind: string | null;
  spec: Spec;
}

/**
 * Adds to what a new machine will get. It stands beside the form that opens it and not in it, where
 * Enter in its field would send the form.
 */
export const AddToNew = ({
  behind,
  machines,
  onAdd,
  onClose,
  spec,
}: AddToNewProps) => {
  const use = useFoot({ onAdd, onClose });

  const place = useMemo(() => {
    const things = thingsOf(spec);

    return {
      things,
      kinds: KINDS,
      machine: null,
      name: "The new machine",
      others: { behind, chosen: things },
    };
  }, [behind, spec]);

  return typeof document === "undefined"
    ? null
    : createPortal(
        <AddThings
          label="On your machines"
          machines={machines}
          place={place}
          title="Add to the new machine"
          {...use}
        />,
        document.body
      );
};
