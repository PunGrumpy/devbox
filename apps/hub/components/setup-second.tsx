"use client";

import { useMemo } from "react";

import { UNDERLINED_LINK } from "@/components/frame";
import { PageLink } from "@/components/page-link";
import { AddMachine } from "@/components/setup-machines";
import type { Machine } from "@/lib/machines";
import { useMay } from "@/lib/my-role";
import { hrefOf } from "@/lib/route";
import { freeOf, joinedIn, joinedWords, joiningAll } from "@/lib/setups-second";

import type { Setup } from "../../../packages/machine/src/setup";

interface NextMachineProps {
  machines: readonly Machine[];
  setup: Setup;
  setups: readonly Setup[];
}

/** Under the only machine of a setup, what a second one would get and bring. */
export const NextMachine = ({ machines, setup, setups }: NextMachineProps) => {
  const may = useMay();
  const isAlone = setup.machines.length === 1;
  const next = isAlone ? freeOf(machines, setups)[0] : undefined;

  const joined = useMemo(
    () =>
      next === undefined
        ? undefined
        : joinedIn(joiningAll(setup, [next], machines).setup, machines).get(
            next.name
          ),
    [machines, next, setup]
  );

  if (!isAlone) {
    return null;
  }

  if (next !== undefined && joined !== undefined) {
    return (
      <>
        <p className="text-muted text-sm wrap-anywhere">
          {joinedWords(next.name, joined)}
        </p>
        {may("change-setup") ? (
          <AddMachine id={setup.id} machine={next.name}>
            {`Add ${next.name}`}
          </AddMachine>
        ) : null}
      </>
    );
  }

  return (
    <p className="text-muted text-sm">
      A second machine gets all of this with one press.{" "}
      {may("enroll") ? (
        <PageLink
          className={UNDERLINED_LINK}
          href={hrefOf({ kind: "provision" })}
        >
          Add one to this hub
        </PageLink>
      ) : null}
    </p>
  );
};
