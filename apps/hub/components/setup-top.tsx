"use client";

import { useId, useState } from "react";

import { Ask, useAnchor } from "@/components/actions";
import { DotDialog } from "@/components/dotfiles-dialog";
import { Input } from "@/components/form";
import { ACTION, BusyLabel, PRIMARY } from "@/components/frame";
import { Refusal } from "@/components/mark";
import { MoreMenu } from "@/components/more-menu";
import type { Choice } from "@/components/more-menu";
import { useEdit } from "@/components/setup-acts";
import { useMay } from "@/lib/my-role";
import { router } from "@/lib/route";
import { nameToAsk, nameWhyNot } from "@/lib/setups-name";
import { setupsStore } from "@/lib/setups-store";
import { sharedIn } from "@/lib/setups-view";

import type { Setup } from "../../../packages/machine/src/setup";

interface RenameProps {
  onClose: () => void;
  setup: Setup;
  setups: readonly Setup[];
}

const Rename = ({ onClose, setup, setups }: RenameProps) => {
  const form = useId();
  const [typed, setTyped] = useState(setup.name);
  const { isSending, send, why } = useEdit(setup.id);
  const problem = nameWhyNot(typed, setup.id, setups);

  const save = async () => {
    const name = nameToAsk(typed);

    if (
      name === setup.name ||
      (await send({ name }, `Named ${name}`)) !== null
    ) {
      onClose();
    }
  };

  return (
    <DotDialog
      foot={
        <>
          <button
            className={ACTION}
            disabled={isSending}
            onClick={onClose}
            type="button"
          >
            Cancel
          </button>
          <button
            aria-busy={isSending}
            aria-disabled={isSending || problem !== undefined}
            className={PRIMARY}
            form={form}
            type="submit"
          >
            <BusyLabel busy={isSending} idle="Rename" working="Saving…" />
          </button>
        </>
      }
      isHeld={isSending}
      onClose={onClose}
      staysBeside
      title={`Rename ${setup.name}`}
    >
      <form
        className="flex flex-col gap-2 overflow-y-auto p-4 pt-2"
        id={form}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();

          if (problem === undefined && !isSending) {
            void save();
          }
        }}
      >
        <Input
          hint="Everybody who may see this hub reads it."
          id={`${form}-name`}
          label="Name"
          onChange={setTyped}
          placeholder="Everyday"
          problem={problem}
          readOnly={isSending}
          shown
          value={typed}
        />
        {why === null ? null : (
          <p className="text-sm">
            <Refusal>{why}</Refusal>
          </p>
        )}
      </form>
    </DotDialog>
  );
};

type Stopping =
  | { readonly kind: "asking" | "idle" | "sending" }
  | { readonly kind: "refused"; readonly why: string };

const useStop = (setup: Setup) => {
  const [stopping, setStopping] = useState<Stopping>({ kind: "idle" });

  const stop = async () => {
    setStopping({ kind: "sending" });

    const isHere = router.stay();
    const outcome = await setupsStore.stop(setup.id);

    if (outcome.ok) {
      setStopping({ kind: "idle" });

      if (isHere()) {
        router.navigate({ kind: "setups" }, { replace: true });
      }
    } else {
      setStopping({ kind: "refused", why: outcome.message });
    }
  };

  return { setStopping, stop, stopping };
};

const shareWords = ({ machines }: Setup) => {
  const [first] = machines;

  if (first === undefined) {
    return "No machine shares it";
  }

  return machines.length === 1
    ? `On ${first.name} alone`
    : `${machines.length} machines share it`;
};

const stopWords = ({ files, machines, name }: Setup) => {
  const who =
    machines.length === 1
      ? `${machines[0]?.name} keeps`
      : `The ${machines.length} machines keep`;

  return `Stop sharing ${name}? ${who} everything they have, and nothing follows it any more. ${files === null ? "Its list goes." : "Its list goes, and its files stay with every version."}`;
};

interface SetupHeadProps {
  onAdd: () => void;
  /** What the person's last press did, or null. */
  said: string | null;
  setup: Setup;
  setups: readonly Setup[];
}

/** The name of a setup and who shares it, with Add and what else can be done to it. */
export const SetupHead = ({ onAdd, said, setup, setups }: SetupHeadProps) => {
  const may = useMay();
  const { attach, element } = useAnchor();
  const [isNaming, setIsNaming] = useState(false);
  const { setStopping, stop, stopping } = useStop(setup);
  const isShared = setup.machines.length > 0;

  const choices = [
    may("change-setup")
      ? {
          key: "rename",
          label: "Rename",
          onSelect: () => {
            setIsNaming(true);
          },
        }
      : null,
    may("change-setup") && isShared
      ? {
          key: "join",
          label: "Add a machine",
          onSelect: () => {
            router.navigate({ id: setup.id, kind: "setup", part: "join" });
          },
        }
      : null,
    may("add-setup") && sharedIn(setups).length > 0
      ? {
          key: "new",
          label: "New setup",
          onSelect: () => {
            router.navigate({ kind: "setup-form" });
          },
        }
      : null,
    may("remove-setup") && isShared
      ? {
          key: "stop",
          label: "Stop sharing",
          onSelect: () => {
            setStopping({ kind: "asking" });
          },
        }
      : null,
  ].flatMap((choice) => choice ?? []) satisfies readonly Choice[];

  return (
    <header className="flex flex-wrap items-start gap-x-4 gap-y-3">
      <div className="min-w-0 flex-[1_1_12rem]">
        <h1 className="font-heading text-lg wrap-anywhere">{setup.name}</h1>
        <output className="text-muted block text-sm wrap-anywhere">
          {said ?? shareWords(setup)}
        </output>
        {stopping.kind === "refused" ? (
          <p className="mt-2 text-sm">
            <Refusal>{stopping.why}</Refusal>
          </p>
        ) : null}
      </div>
      <div className="flex min-h-(--control) items-center gap-2 empty:hidden">
        {may("change-setup") && isShared ? (
          <button className={PRIMARY} onClick={onAdd} type="button">
            Add
          </button>
        ) : null}
        <MoreMenu
          asking={stopping.kind === "asking"}
          busy={stopping.kind === "sending"}
          choices={choices}
          name={setup.name}
          onTakeBack={() => {
            setStopping({ kind: "idle" });
          }}
          ref={attach}
        />
        <Ask
          anchor={element}
          confirmLabel="Stop sharing"
          message={stopWords(setup)}
          onCancel={() => {
            setStopping({ kind: "idle" });
          }}
          onConfirm={() => {
            void stop();
          }}
          open={stopping.kind === "asking"}
          sending={stopping.kind === "sending"}
        />
      </div>
      {isNaming ? (
        <Rename
          onClose={() => {
            setIsNaming(false);
          }}
          setup={setup}
          setups={setups}
        />
      ) : null}
    </header>
  );
};
