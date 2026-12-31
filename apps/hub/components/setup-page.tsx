"use client";

import { useEffect, useMemo, useState } from "react";

import { Coming } from "@/components/bones";
import { Later } from "@/components/later";
import { PageTabs, TabPanel } from "@/components/page-tabs";
import { SaidContext } from "@/components/setup-acts";
import { setupAddPart } from "@/components/setup-add-part";
import { SetupChanges } from "@/components/setup-changes";
import { SetupFiles } from "@/components/setup-files";
import { SetupJoin } from "@/components/setup-join";
import { SetupLink } from "@/components/setup-link";
import { SetupMachines } from "@/components/setup-machines";
import { SetupOverview } from "@/components/setup-overview";
import { NextMachine } from "@/components/setup-second";
import { SetupHead } from "@/components/setup-top";
import { SETUP_GRID, SETUP_MAIN, SETUP_SIDE } from "@/components/setups-frame";
import { useSettledSignIns, useSigningIns } from "@/components/sign-in";
import { useMay } from "@/lib/my-role";
import { router } from "@/lib/route";
import type { Route } from "@/lib/route";
import { areComing } from "@/lib/setups-lists";
import type { SetupMachine } from "@/lib/setups-lists";
import { ALL } from "@/lib/setups-picking";
import { SETUP_TAB_LABEL } from "@/lib/setups-tabs";
import type { SetupTab } from "@/lib/setups-tabs";
import type { Trust } from "@/lib/setups-trust";
import { viewOf } from "@/lib/setups-view";
import { isDoneHere } from "@/lib/signing-in";

import type { Setup, ThingKind } from "../../../packages/machine/src/setup";

const SAID_MS = 8000;

const useSaid = () => {
  const [said, setSaid] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(
      () => {
        setSaid(null);
      },
      said === null ? 0 : SAID_MS
    );

    return () => {
      clearTimeout(timer);
    };
  }, [said]);

  return { said, setSaid };
};

const tabOf = (route: SetupPageProps["route"]) => {
  if (route.kind === "dotfiles") {
    return "files" satisfies SetupTab;
  }

  return (route.part === "changes" ? "changes" : "overview") satisfies SetupTab;
};

const tabsOf = ({ files, id }: Setup) => [
  {
    key: "overview" as const,
    label: SETUP_TAB_LABEL.overview,
    to: { id, kind: "setup" } satisfies Route,
  },
  {
    count: files?.files,
    key: "files" as const,
    label: SETUP_TAB_LABEL.files,
    to: { kind: "dotfiles", set: id } satisfies Route,
  },
  {
    key: "changes" as const,
    label: SETUP_TAB_LABEL.changes,
    to: { id, kind: "setup", part: "changes" } satisfies Route,
  },
];

interface OverviewProps {
  isOpen: boolean;
  machines: readonly SetupMachine[];
  now: number;
  onAdd: (kind: ThingKind) => void;
  setup: Setup;
  setups: readonly Setup[];
  trust: Trust;
}

const Overview = ({
  isOpen,
  machines,
  now,
  onAdd,
  setup,
  setups,
  trust,
}: OverviewProps) => {
  const [picking, setPicking] = useState(ALL);
  const signingIns = useSigningIns();

  useSettledSignIns(machines);

  const view = useMemo(
    () =>
      viewOf(setup, machines, (machine, account) =>
        isDoneHere(signingIns, machine, account)
      ),
    [machines, setup, signingIns]
  );

  if (isOpen && areComing(machines)) {
    return <Coming what="which skills your machines have" />;
  }

  return (
    <div className={SETUP_GRID}>
      <div className={SETUP_SIDE}>
        <SetupMachines
          machines={machines}
          now={now}
          onSee={(on) => {
            setPicking({ on, query: "", shown: "differs" });
          }}
          setup={setup}
          view={view}
          trust={trust}
        >
          <NextMachine machines={machines} setup={setup} setups={setups} />
        </SetupMachines>
      </div>
      <div className={SETUP_MAIN}>
        <SetupOverview
          machines={machines}
          onAdd={onAdd}
          onPick={setPicking}
          picking={picking}
          setup={setup}
          view={view}
        />
      </div>
    </div>
  );
};

interface SetupPageProps {
  machines: readonly SetupMachine[];
  now: number;
  route: Extract<Route, { kind: "dotfiles" | "setup" }>;
  setup: Setup;
  setups: readonly Setup[];
  trust: Trust;
}

/** One setup: its machines, what they share, its files and what changed in it. */
export const SetupPage = ({
  machines,
  now,
  route,
  setup,
  setups,
  trust,
}: SetupPageProps) => {
  const may = useMay();
  const { said, setSaid } = useSaid();
  const [adding, setAdding] = useState<ThingKind | null>(null);
  const tab = tabOf(route);
  const base = `setup-${setup.id}`;
  const isShared = setup.machines.length > 0;
  const isJoining = route.kind === "setup" && route.part === "join";

  return (
    <SaidContext value={setSaid}>
      <SetupHead
        onAdd={() => {
          setAdding("skill");
        }}
        said={said}
        setup={setup}
        setups={setups}
      />
      <PageTabs
        bare
        base={base}
        current={tab}
        label={setup.name}
        tabs={tabsOf(setup)}
      />
      <TabPanel base={base} current={tab} tab="overview">
        {isShared ? (
          <Overview
            isOpen={tab === "overview"}
            machines={machines}
            now={now}
            onAdd={setAdding}
            setup={setup}
            setups={setups}
            trust={trust}
          />
        ) : (
          <SetupLink into={setup} machines={machines} setups={setups} />
        )}
      </TabPanel>
      <TabPanel base={base} current={tab} tab="files">
        {route.kind === "dotfiles" ? (
          <SetupFiles
            machines={machines}
            now={now}
            route={route}
            setup={setup}
          />
        ) : null}
      </TabPanel>
      <TabPanel base={base} current={tab} tab="changes">
        {tab === "changes" ? (
          <SetupChanges key={setup.id} now={now} setup={setup} />
        ) : null}
      </TabPanel>
      {adding !== null && isShared ? (
        <Later
          coming={<span hidden />}
          name="Add"
          part={setupAddPart}
          props={{
            machines,
            setup,
            kind: adding,
            onClose: () => {
              setAdding(null);
            },
          }}
        />
      ) : null}
      {isJoining && isShared && may("change-setup") ? (
        <SetupJoin
          first={route.machine ?? null}
          machines={machines}
          now={now}
          onClose={() => {
            router.navigate({ id: setup.id, kind: "setup" }, { replace: true });
          }}
          setup={setup}
          setups={setups}
        />
      ) : null}
    </SaidContext>
  );
};
