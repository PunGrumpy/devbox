import { useSyncExternalStore } from "react";
import type { ReactNode } from "react";

import { DatabaseMending } from "@/components/database-acts";
import {
  SMALL_ACTION,
  SMALL_ACTION_LINK,
  SMALL_PRIMARY,
} from "@/components/frame";
import {
  MachineRowMenu,
  MachineRowNotice,
  useMachineControls,
} from "@/components/machine-card";
import { PageLink } from "@/components/page-link";
import {
  Mending,
  ProjectMenu,
  Refused,
  useProjectActs,
} from "@/components/project-acts";
import { RestartAsk, RestartNotice, useRestart } from "@/components/restart";
import { backupKind, databaseStanding } from "@/lib/databases";
import { allowedOps, canRestart, mayReadJournal } from "@/lib/host";
import { databaseMendOf, databaseTabFor } from "@/lib/look";
import type { DatabaseMend, DatabaseTrouble } from "@/lib/look";
import type { Cloudflare, Machine } from "@/lib/machines";
import { actsOn, mendOf } from "@/lib/project-acts";
import type { Trouble } from "@/lib/project-acts";
import { hrefOf } from "@/lib/route";
import { getNow, getServerNow, subscribe } from "@/lib/store";
import type {
  DatabaseThing,
  DomainThing,
  ProjectThing,
  ServiceThing,
  Thing,
} from "@/lib/topology";
import { isT3 } from "@/lib/topology-rows";

interface Fleetwide {
  cloudflare: Cloudflare | null;
  latest: string | null;
}

const PRIMARY_LINK = `${SMALL_PRIMARY} inline-flex items-center`;

const Buttons = ({
  children,
  notice,
}: {
  children: ReactNode;
  notice?: ReactNode;
}) => (
  <div>
    <div className="dense flex flex-wrap items-center gap-2">{children}</div>
    <div className="mt-2 empty:hidden">{notice}</div>
  </div>
);

const Out = ({
  children,
  className,
  href,
}: {
  children: string;
  className: string;
  href: string;
}) => (
  <a className={className} href={href} rel="noreferrer" target="_blank">
    {children}
  </a>
);

const MachineActs = ({
  cloudflare,
  latest,
  machine,
}: Fleetwide & { machine: Machine }) => {
  const controls = useMachineControls(machine, latest, cloudflare);
  const url = machine.t3?.url ?? null;

  return (
    <Buttons notice={<MachineRowNotice controls={controls} />}>
      <PageLink
        className={PRIMARY_LINK}
        href={hrefOf({ kind: "machine", name: machine.name, tab: "overview" })}
      >
        Open machine
      </PageLink>
      {url === null ? null : (
        <Out className={SMALL_ACTION_LINK} href={url}>
          Open T3 Code
        </Out>
      )}
      <MachineRowMenu controls={controls} machine={machine} />
    </Buttons>
  );
};

const ServiceActs = ({
  machine,
  thing,
}: {
  machine: Machine;
  thing: ServiceThing;
}) => {
  const { name } = machine;
  const control = useRestart(name);
  const { ask, cancel, restart } = control;
  const { unit } = thing.of;
  const ops = allowedOps(machine);
  const service = machine.host?.services.find((each) => each.unit === unit);
  const url = isT3(thing) ? (machine.t3?.url ?? null) : null;

  return (
    <Buttons
      notice={
        <RestartNotice machine={name} onClose={cancel} restart={restart} />
      }
    >
      {url === null ? null : (
        <Out className={PRIMARY_LINK} href={url}>
          Open T3 Code
        </Out>
      )}
      <PageLink
        className={url === null ? PRIMARY_LINK : SMALL_ACTION_LINK}
        href={hrefOf({
          kind: "machine",
          tab: service === undefined ? "network" : "services",
          name,
        })}
      >
        {service === undefined ? "Open ports" : "Open services"}
      </PageLink>
      {service !== undefined &&
      ops.has("journal") &&
      mayReadJournal(machine, service.unit) ? (
        <PageLink
          className={SMALL_ACTION_LINK}
          href={hrefOf({
            kind: "machine",
            tab: "logs",
            unit: service.unit,
            name,
          })}
        >
          Logs
        </PageLink>
      ) : null}
      {service !== undefined &&
      ops.has("restart-unit") &&
      canRestart(service) ? (
        <button
          aria-expanded={restart?.phase === "asking"}
          className={SMALL_ACTION}
          disabled={restart?.phase === "sending"}
          onClick={({ currentTarget }) => {
            if (restart?.phase === "asking") {
              cancel();
            } else {
              ask(service.unit, currentTarget);
            }
          }}
          type="button"
        >
          Restart
        </button>
      ) : null}
      <RestartAsk control={control} machine={name} />
    </Buttons>
  );
};

const PROJECT_TROUBLE = new Map<ProjectThing["standing"]["kind"], Trouble>([
  ["down", "down"],
  ["failed", "failed"],
  ["locked", "locked"],
  ["silent", "down"],
]);

const ProjectActs = ({
  machine,
  thing: { of, standing },
}: {
  machine: Machine;
  thing: ProjectThing;
}) => {
  const now = useSyncExternalStore(subscribe, getNow, getServerNow);
  const control = useProjectActs(of);
  const acts = actsOn(of, machine);
  const trouble = PROJECT_TROUBLE.get(standing.kind);
  const mend = trouble === undefined ? null : mendOf(trouble, acts, machine);

  return (
    <Buttons notice={<Refused control={control} />}>
      <PageLink
        className={PRIMARY_LINK}
        href={hrefOf({
          kind: "project",
          machine: of.machine,
          name: of.name,
          tab: "overview",
        })}
      >
        Open project
      </PageLink>
      <Mending control={control} mend={mend} now={now} project={of} />
      <ProjectMenu
        acts={acts}
        canChange={allowedOps(machine).has("project")}
        control={control}
        now={now}
        project={of}
        shown={acts.find((act) => act === mend)}
      />
    </Buttons>
  );
};

interface Mendable {
  mend: DatabaseMend | null;
  trouble: DatabaseTrouble;
}

const databaseMend = ({ of }: DatabaseThing, machine: Machine) => {
  const standing = databaseStanding(of);

  if (standing !== "up" && standing !== "settling") {
    return {
      mend: databaseMendOf(standing, of, machine),
      trouble: standing,
    } satisfies Mendable;
  }

  const mend =
    backupKind(of) === "ready" ? databaseMendOf("backup", of, machine) : null;

  return {
    mend: mend === "back-up" ? mend : null,
    trouble: "backup",
  } satisfies Mendable;
};

const DatabaseActs = ({
  machine,
  thing,
}: {
  machine: Machine;
  thing: DatabaseThing;
}) => {
  const { name } = thing;
  const { mend, trouble } = databaseMend(thing, machine);

  return (
    <Buttons>
      <PageLink
        className={PRIMARY_LINK}
        href={hrefOf({
          kind: "database",
          machine: machine.name,
          tab: "overview",
          name,
        })}
      >
        Open database
      </PageLink>
      <DatabaseMending
        className="contents"
        database={thing.of}
        mend={mend}
        tab={databaseTabFor(trouble)}
      />
    </Buttons>
  );
};

const DomainActs = ({ thing: { href } }: { thing: DomainThing }) => (
  <Buttons>
    <Out className={PRIMARY_LINK} href={href}>
      Visit
    </Out>
  </Buttons>
);

/**
 * What a person can do about a picked thing: what the hub offers for it on its own page, to this
 * role and as far as its machine allows, through the same code.
 */
export const Acts = ({
  machine,
  thing,
  ...fleetwide
}: Fleetwide & { machine: Machine; thing: Thing }) => {
  switch (thing.kind) {
    case "machine": {
      return <MachineActs machine={machine} {...fleetwide} />;
    }

    case "service": {
      return <ServiceActs machine={machine} thing={thing} />;
    }

    case "project": {
      return <ProjectActs machine={machine} thing={thing} />;
    }

    case "database": {
      return <DatabaseActs machine={machine} thing={thing} />;
    }

    case "domain": {
      return <DomainActs thing={thing} />;
    }

    default: {
      return thing satisfies never;
    }
  }
};
