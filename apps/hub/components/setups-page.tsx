"use client";

import { useEffect, useMemo, useSyncExternalStore } from "react";

import { Coming } from "@/components/bones";
import { Dotfiles } from "@/components/dotfiles";
import { Retry } from "@/components/list";
import { NoSuch } from "@/components/no-such";
import { NoMachines } from "@/components/pages";
import { RoleNote } from "@/components/role";
import { SetupLink } from "@/components/setup-link";
import { SetupPage } from "@/components/setup-page";
import { SetupWalk } from "@/components/setup-walk";
import { SETUP_COLUMN } from "@/components/setups-frame";
import { DevboxFiles, SetupsList } from "@/components/setups-list";
import { useSetupMachines } from "@/components/use-setup-machines";
import { hasPressedHere } from "@/lib/by-key";
import { NEW_SET } from "@/lib/dotfiles-kept";
import { setNames } from "@/lib/dotfiles-names";
import type { Machine } from "@/lib/machines";
import { useMay } from "@/lib/my-role";
import { hrefOf, router } from "@/lib/route";
import type { SetupsRoute } from "@/lib/route";
import { isFilesOnly, leadOf, showsSkills } from "@/lib/setups-lead";
import type { SetupMachine } from "@/lib/setups-lists";
import { listsStore } from "@/lib/setups-lists-store";
import { setupsStore } from "@/lib/setups-store";
import type { Trust } from "@/lib/setups-trust";
import { useDraft } from "@/lib/use-dotfiles";

import type { Setup } from "../../../packages/machine/src/setup";

interface SetupsPageProps {
  machines: readonly Machine[];
  now: number;
  route: SetupsRoute;
  trust: Trust;
}

const NoSuchSetup = () => (
  <NoSuch
    list={{ href: hrefOf({ kind: "setups" }), label: "See all setups" }}
    title="No such setup"
  >
    This hub keeps no setup at this address. It may have stopped being shared.
  </NoSuch>
);

interface FirstTimeProps {
  machines: readonly SetupMachine[];
  named?: readonly string[];
  setups: readonly Setup[];
}

const FirstTime = ({ machines, named, setups }: FirstTimeProps) => {
  if (!useMay()("add-setup")) {
    return (
      <RoleNote ask="add-setup" what="Linking machines">
        You see here what they share once somebody did.
      </RoleNote>
    );
  }

  return machines.length === 0 ? (
    <NoMachines />
  ) : (
    <>
      <SetupLink
        into={null}
        machines={machines}
        named={named}
        setups={setups}
      />
      <DevboxFiles />
    </>
  );
};

interface ContentsProps extends Omit<SetupsPageProps, "machines"> {
  isStale: boolean;
  machines: readonly SetupMachine[];
  setups: readonly Setup[];
}

const Contents = ({
  isStale,
  machines,
  now,
  route,
  setups,
  trust,
}: ContentsProps) => {
  if (route.kind === "setups") {
    return <FirstTime machines={machines} setups={setups} />;
  }

  if (route.kind === "setup-form") {
    return (
      <FirstTime
        key={route.machines?.join(" ")}
        machines={machines}
        named={route.machines}
        setups={setups}
      />
    );
  }

  const id = route.kind === "setup" ? route.id : route.set;
  const setup = setups.find((each) => each.id === id);

  if (setup === undefined) {
    return isStale ? null : <NoSuchSetup />;
  }

  return route.kind === "setup" && route.part === "sign-in" ? (
    <SetupWalk
      first={route.machine ?? null}
      key={setup.id}
      machines={machines}
      setup={setup}
    />
  ) : (
    <SetupPage
      key={setup.id}
      machines={machines}
      now={now}
      route={route}
      setup={setup}
      setups={setups}
      trust={trust}
    />
  );
};

interface UnheardProps {
  refresh: () => Promise<void>;
  why: string | null;
}

const Unheard = ({ refresh, why }: UnheardProps) =>
  why === null ? null : (
    <div className={SETUP_COLUMN}>
      <Retry
        onRetry={() => {
          void refresh();
        }}
      >
        {why}
      </Retry>
    </div>
  );

/** The setups of this hub: the list of them, one of them, and the page that links machines. */
export const SetupsPage = ({
  machines: listed,
  now,
  route,
  trust,
}: SetupsPageProps) => {
  const { rows, why } = useSyncExternalStore(
    setupsStore.subscribe,
    setupsStore.getState,
    setupsStore.getServerState
  );

  const hasNewFiles = useDraft(NEW_SET) !== null;

  const lead = useMemo(
    () => (rows === null ? null : leadOf(route, rows, hasNewFiles)),
    [hasNewFiles, route, rows]
  );

  useEffect(() => {
    if (rows !== null) {
      setNames.know(rows);
    }
  }, [rows]);

  useEffect(() => {
    if (lead !== null) {
      router.navigate(
        lead.kind === "setup" && hasPressedHere()
          ? { id: lead.id, kind: "setup" }
          : lead,
        { replace: true }
      );
    }
  }, [lead]);

  const isComing = lead !== null || (rows === null && why === null);

  const kept = lead === null ? rows : null;
  const count = (kept?.length ?? 0) + (hasNewFiles ? 1 : 0);
  const isList = route.kind === "setups" && count > 0;

  const { machines, why: whyNoLists } = useSetupMachines(
    listed,
    kept !== null && showsSkills(route, isList)
  );

  if (isFilesOnly(route, rows)) {
    return <Dotfiles machines={machines} now={now} route={route} />;
  }

  return (
    <>
      <Unheard refresh={setupsStore.refresh} why={why} />
      <Unheard refresh={listsStore.refresh} why={whyNoLists} />
      {isComing ? <Coming key="coming" what="its setups" /> : null}
      {isList && kept !== null ? (
        <SetupsList
          hasNewFiles={hasNewFiles}
          machines={machines}
          setups={kept}
        />
      ) : null}
      {isList || kept === null ? null : (
        <div className={SETUP_COLUMN} key="here">
          <Contents
            isStale={why !== null}
            machines={machines}
            now={now}
            route={route}
            setups={kept}
            trust={trust}
          />
        </div>
      )}
    </>
  );
};
