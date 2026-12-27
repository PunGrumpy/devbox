"use client";

import {
  SegmentedControl,
  SegmentedControlItem,
} from "@ui-sdk/react/segmented-control";
import { useState, useSyncExternalStore } from "react";
import type { ReactNode } from "react";

import { AddMachineSheet } from "@/components/add-machine";
import { CARD, EmptyCard } from "@/components/frame";
import { Outline } from "@/components/icons";
import { ProviderWay } from "@/components/provision";
import { RoleNote } from "@/components/role";
import { NoServerWay, ServerWay } from "@/components/server-way";
import { hubProblem } from "@/lib/blueprint";
import type { HostedBoxId } from "@/lib/hosted-boxes";
import type { Machine } from "@/lib/machines";
import { useMay } from "@/lib/my-role";
import { NEW_MACHINE_WAYS, WAYS, waysOf } from "@/lib/new-machine";
import type { NewMachineWay } from "@/lib/new-machine";
import { router } from "@/lib/route";

/** The three ways side by side, or one under the other where they are narrow. */
export const WAY_TILES = "grid grid-cols-1 gap-2 @lg:grid-cols-3";

export const WAY_TILE =
  "edge rounded-panel text-muted flex min-w-0 items-start gap-3 px-3 py-3 text-left text-sm [--fill:var(--surface)] @lg:flex-col @lg:gap-2";

/** What a way's tile holds: its mark, its name and what it is for. */
export const WayWords = ({ way }: { way: NewMachineWay }) => {
  const { about, glyph, label } = WAYS[way];

  return (
    <>
      <Outline className="size-4 shrink-0 @max-lg:mt-0.5" name={glyph} />
      <span className="flex min-w-0 flex-col gap-1">
        <span className="font-heading">{label}</span>
        <span className="text-muted text-xs">{about}</span>
      </span>
    </>
  );
};

interface WaysProps {
  onChoose: (way: NewMachineWay) => void;
  way: NewMachineWay;
  ways: readonly NewMachineWay[];
}

const Ways = ({ onChoose, way, ways }: WaysProps) => (
  <SegmentedControl
    aria-label="Where the machine is"
    className={WAY_TILES}
    onValueChange={(next) => {
      const chosen = NEW_MACHINE_WAYS.find((each) => each === next);

      if (chosen !== undefined) {
        onChoose(chosen);
      }
    }}
    value={way}
  >
    {ways.map((each) => (
      <SegmentedControlItem
        className={`${WAY_TILE} hover:text-fg data-checked:text-fg cursor-pointer transition-[color,background-color,border-color] duration-(--speed-quick) data-checked:[--edge-line:var(--muted)] data-checked:[--fill:var(--hover)]`}
        key={each}
        value={each}
      >
        <WayWords way={each} />
      </SegmentedControlItem>
    ))}
  </SegmentedControl>
);

const subscribeNever = () => () => null;
const originNow = () => window.location.origin;
const originOnServer = () => "";

const NO_KEY =
  "Set the HUB_KEY secret on the Worker first. A new machine has to know the key to trust.";

export interface NewMachineProps {
  /** The hosted box its address names, for the provider way. */
  box?: HostedBoxId;
  enroll: boolean;
  hubKey: string | null;
  machines: readonly Machine[];
  /** The way its address names, or the first this hub offers when it names none. */
  way?: NewMachineWay;
}

const Body = ({ box, enroll, hubKey, machines, way }: NewMachineProps) => {
  const url = useSyncExternalStore(subscribeNever, originNow, originOnServer);
  const ways = waysOf(enroll);
  const [first] = ways;
  const chosen = way ?? first ?? "server";
  const [seen, setSeen] = useState<ReadonlySet<NewMachineWay>>(new Set());

  if (!seen.has(chosen)) {
    setSeen(new Set([...seen, chosen]));
  }

  const key = hubKey ?? "";
  const why = key === "" ? NO_KEY : hubProblem({ trust: key, url });

  const contents = {
    code: (
      <div className={CARD}>
        <AddMachineSheet enroll={enroll} hubKey={hubKey} machines={machines} />
      </div>
    ),
    provider: (
      <ProviderWay
        box={box ?? null}
        cannot={
          enroll
            ? why
            : "Only a hub on Cloudflare can make the code a new machine joins with, and this one runs on a machine."
        }
        hub={{ trust: key, url }}
        machines={machines}
      />
    ),
    server:
      why === null && enroll ? (
        <ServerWay hub={{ key, url }} machines={machines} />
      ) : (
        <EmptyCard>{enroll ? why : <NoServerWay />}</EmptyCard>
      ),
  } satisfies Record<NewMachineWay, ReactNode>;

  return (
    <>
      <div className="max-w-(--measure)">
        <Ways
          onChoose={(next) => {
            router.navigate(
              { kind: "provision", way: next },
              { replace: true }
            );
          }}
          way={chosen}
          ways={ways}
        />
      </div>
      {ways.map((each) =>
        each === chosen || seen.has(each) ? (
          <div
            className={
              each === "provider" ? "" : "@container max-w-(--measure)"
            }
            hidden={each !== chosen}
            key={each}
          >
            {contents[each]}
          </div>
        ) : null
      )}
    </>
  );
};

/**
 * New machine: the one place a machine is added from. The person picks where it is, and gets the
 * way that suits it. A way that was opened stays in the page, so a code made on it is not lost
 * while another is looked at.
 */
export const NewMachine = (props: NewMachineProps) => {
  const may = useMay();

  return (
    <div className="@container flex flex-col gap-6">
      {may("enroll") ? (
        <Body {...props} />
      ) : (
        <RoleNote ask="enroll" what="Adding a machine" />
      )}
    </div>
  );
};
