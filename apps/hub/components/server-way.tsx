"use client";

import {
  useCallback,
  useEffect,
  useId,
  useReducer,
  useRef,
  useState,
} from "react";
import type { Dispatch, ReactNode, Ref, RefObject } from "react";
import { flushSync } from "react-dom";

import { useFocusNext } from "@/components/actions";
import { Command } from "@/components/command";
import { ARRIVE, Countdown, Expiry, Input } from "@/components/form";
import {
  ACTION,
  BusyLabel,
  CARD,
  CardFoot,
  PRIMARY,
  UNDERLINED_LINK,
} from "@/components/frame";
import { Solid } from "@/components/icons";
import { useJoinCode } from "@/components/join-code";
import { RunMark, SeverityMark } from "@/components/mark";
import { OpTicks } from "@/components/op-ticks";
import { PageLink } from "@/components/page-link";
import { dockerInstall, dockerOn } from "@/lib/docker";
import type { DockerInstall } from "@/lib/docker";
import { joinCommand, withheldOf } from "@/lib/host";
import type { DaemonHub } from "@/lib/host";
import { DOCS } from "@/lib/integrations";
import { machineNamed } from "@/lib/machines";
import type { Machine } from "@/lib/machines";
import {
  holderOf,
  opsSaid,
  provisionReducer,
  SERVER_START,
  watchedOf,
} from "@/lib/provision";
import type { Phase, Provision, ProvisionEvent } from "@/lib/provision";
import { nameProblem } from "@/lib/recipe";
import { hrefOf } from "@/lib/route";

const NEEDS = "It needs Linux with systemd, sudo, curl, git and Docker.";

const Allowed = ({
  dispatch,
  state,
}: {
  dispatch: Dispatch<ProvisionEvent>;
  state: Provision;
}) => {
  const [open, setOpen] = useState(false);
  const listId = useId();

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-start gap-x-4">
        <p
          aria-live="polite"
          className="text-muted min-w-0 flex-1 text-sm text-pretty"
        >
          {opsSaid(state.draft.ops)}
        </p>
        <button
          aria-controls={listId}
          aria-expanded={open}
          aria-label={
            open ? "Done choosing" : "Change what the hub may do there"
          }
          className={ACTION}
          onClick={() => {
            setOpen(!open);
          }}
          type="button"
        >
          <BusyLabel busy={open} idle="Change" working="Done" />
        </button>
      </div>
      <div hidden={!open} id={listId}>
        <OpTicks
          onPress={(op) => {
            dispatch({ op, type: "op" });
          }}
          ops={state.draft.ops}
        />
      </div>
    </div>
  );
};

const Note = ({ phase }: { phase: Phase }) => {
  if (phase.kind === "minted") {
    return (
      <span className="flex items-center gap-2">
        <Solid className="size-3.5 shrink-0" name="clock" />
        <span>
          One use · works for <Countdown expiresAt={phase.minted.expiresAt} />{" "}
          more
        </span>
      </span>
    );
  }

  if (phase.kind === "expired") {
    return (
      <span className="text-fg wrap-anywhere" role="alert">
        {`This command expired. If ${phase.name} ran it in time, it shows here once it connects.`}
      </span>
    );
  }

  return "Its code works once, for ten minutes.";
};

const buttonOf = ({ kind }: Phase) => {
  if (kind === "minted") {
    return "Copy command";
  }

  return kind === "expired" ? "Make a new command" : "Make the command";
};

const Waiting = ({ phase }: { phase: Phase }) => {
  const watched = watchedOf(phase);

  if (watched === null) {
    return null;
  }

  return watched.held === undefined ? (
    <span className={`flex items-start gap-2 text-sm ${ARRIVE}`}>
      <RunMark status="running" />
      <span className="min-w-0 wrap-anywhere">
        {`Waiting for ${watched.name} to connect. Keep this open.`}
      </span>
    </span>
  ) : (
    <span className={`block text-sm wrap-anywhere ${ARRIVE}`}>
      {`${watched.name} is connected already, so this page cannot tell the new server from it until the old one stops. `}
      <PageLink
        className={UNDERLINED_LINK}
        href={hrefOf({ kind: "machine", name: watched.name, tab: "overview" })}
      >
        {`Open ${watched.name}`}
      </PageLink>
    </span>
  );
};

const GetDocker = ({
  copyRef,
  install,
}: {
  copyRef: RefObject<HTMLButtonElement | null>;
  install: DockerInstall;
}) =>
  "command" in install ? (
    <button
      className={PRIMARY}
      onClick={() => {
        copyRef.current?.click();
      }}
      type="button"
    >
      Copy command
    </button>
  ) : (
    <a className={PRIMARY} href={install.page} rel="noreferrer" target="_blank">
      Install Docker
    </a>
  );

const NoDocker = ({
  copyRef,
  install,
  name,
}: {
  copyRef: RefObject<HTMLButtonElement | null>;
  install: DockerInstall;
  name: string;
}) => (
  <div className="flex flex-col gap-3">
    <p className="flex items-start gap-2 text-sm">
      <SeverityMark severity="warning" />
      <span className="min-w-0 wrap-anywhere">
        {`${name} runs no Docker service, and projects and databases need one.`}
        {"command" in install ? " Run this there:" : null}
      </span>
    </p>
    {"command" in install ? (
      <Command copyRef={copyRef} text={install.command} />
    ) : null}
  </div>
);

const takesProjects = (machine: Machine) =>
  withheldOf(machine, ["project"]) === null;

interface NextLinkProps {
  className: string;
  machine: Machine | null;
  name: string;
  ref?: Ref<HTMLAnchorElement>;
}

const NextLink = ({ machine, name, ...props }: NextLinkProps) => {
  const takes = machine !== null && takesProjects(machine);

  return (
    <PageLink
      {...props}
      href={hrefOf(
        takes
          ? { kind: "project-form", of: null, machine: machine.name }
          : { kind: "machine", tab: "overview", name }
      )}
    >
      {takes ? "New project" : "Open the machine"}
    </PageLink>
  );
};

const Arrived = ({
  machine,
  name,
  onAgain,
}: {
  machine: Machine | null;
  name: string;
  onAgain: () => void;
}) => {
  const copy = useRef<HTMLButtonElement>(null);
  const next = useRef<HTMLAnchorElement>(null);

  const docker =
    machine !== null && takesProjects(machine) ? dockerOn(machine) : null;

  const install =
    machine !== null && docker === "missing" ? dockerInstall(machine) : null;

  useFocusNext(next, install !== null);

  return (
    <div className={CARD}>
      <div className="flex flex-col gap-4 p-4">
        <output className="flex items-center gap-2 text-sm">
          <Solid className="size-4 shrink-0" name="online" />
          <span className="min-w-0 wrap-anywhere">
            {`${name} is connected`}
            {docker === "there" ? (
              <span className="sr-only">, and Docker runs there</span>
            ) : null}
          </span>
        </output>
        {install === null ? null : (
          <NoDocker copyRef={copy} install={install} name={name} />
        )}
        {docker === "unknown" ? (
          <p className="text-muted text-sm">
            A project needs git and Docker there. This page cannot tell whether
            Docker runs.
          </p>
        ) : null}
      </div>
      <CardFoot
        note={
          install === null
            ? undefined
            : "This page notices when Docker runs, in about a minute."
        }
      >
        <button className={ACTION} onClick={onAgain} type="button">
          Add another
        </button>
        <NextLink
          className={install === null ? PRIMARY : ACTION}
          machine={machine}
          name={name}
          ref={next}
        />
        {install === null ? null : (
          <GetDocker copyRef={copy} install={install} />
        )}
      </CardFoot>
    </div>
  );
};

const NameHint = ({
  editing,
  same,
}: {
  editing: boolean;
  same: Machine | null;
}) => {
  if (same === null) {
    return NEEDS;
  }

  const { name } = same;

  return editing && holderOf([same], name) !== null ? (
    <>
      {`${name} is connected to this hub. `}
      <NextLink className={UNDERLINED_LINK} machine={same} name={name} />
      {`. For another server pick another name: a new command for ${name} disconnects it.`}
    </>
  ) : (
    `${name} is on this hub already. Once the command runs, what holds that name now is disconnected.`
  );
};

interface NamedProps {
  hint: ReactNode;
  name: string;
  onChange: () => void;
}

const Named = ({ hint, name, onChange }: NamedProps) => (
  <div className="flex items-start gap-x-4">
    <div className="flex min-w-0 flex-1 flex-col gap-2">
      <p className="text-muted text-sm">Name</p>
      <p className="font-mono text-sm wrap-anywhere">{name}</p>
      <div className="text-muted text-xs leading-normal wrap-anywhere">
        {hint}
      </div>
    </div>
    <button
      aria-label="Change the name"
      className={ACTION}
      onClick={onChange}
      type="button"
    >
      Change
    </button>
  </div>
);

interface ServerWayProps {
  hub: DaemonHub;
  machines: readonly Machine[];
}

/**
 * Adding a server someone has: its name, what the hub may do there, and the one command that puts
 * devboxd on it, then the server as it reports, with a project as the next step.
 */
export const ServerWay = ({ hub, machines }: ServerWayProps) => {
  const nameId = useId();
  const [state, dispatch] = useReducer(provisionReducer, SERVER_START);
  const [tried, setTried] = useState(false);
  const act = useRef<HTMLButtonElement>(null);
  const copy = useRef<HTMLButtonElement>(null);
  const top = useRef<HTMLElement>(null);
  const mint = useJoinCode(dispatch, machines);
  const { draft, phase } = state;
  const name = draft.name.trim();
  const problem = nameProblem(name);
  const same = machineNamed(machines, name);
  const minting = phase.kind === "minting";

  const hint = (
    <output className="block">
      <NameHint editing={phase.kind === "editing"} same={same} />
    </output>
  );

  const command =
    phase.kind === "minted"
      ? joinCommand(hub, { ...phase.minted, ops: draft.ops })
      : null;

  useFocusNext(top, phase.kind !== "arrived");

  useEffect(() => {
    dispatch({ machines, type: "listed" });
  }, [machines]);

  const expire = useCallback((code: string) => {
    dispatch({ code, type: "expired" });
  }, []);

  const goToName = () => {
    document.querySelector<HTMLElement>(`#${CSS.escape(nameId)}`)?.focus();
  };

  const again = () => {
    flushSync(() => {
      setTried(false);
      dispatch({ type: "again" });
    });
    goToName();
  };

  const rename = () => {
    flushSync(() => {
      dispatch({ field: "name", type: "typed", value: draft.name });
    });
    goToName();
  };

  const submit = () => {
    if (problem !== null) {
      setTried(true);
      goToName();
    } else if (phase.kind === "minted") {
      copy.current?.click();
    } else if (!minting) {
      act.current?.focus({ preventScroll: true });
      void mint(name);
    }
  };

  return (
    <section
      aria-label="A server I have"
      className="flex flex-col gap-4 outline-none"
      ref={top}
      tabIndex={-1}
    >
      {phase.kind === "arrived" ? (
        <Arrived
          machine={machineNamed(machines, phase.name)}
          name={phase.name}
          onAgain={again}
        />
      ) : (
        <form
          className={CARD}
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <div className="flex flex-col gap-4 p-4">
            {phase.kind === "editing" ? (
              <Input
                gives
                hint={hint}
                id={nameId}
                label="Name"
                onChange={(value) => {
                  dispatch({ field: "name", type: "typed", value });
                }}
                placeholder="edge-7"
                problem={problem ?? undefined}
                shown={tried || name !== ""}
                value={draft.name}
              />
            ) : (
              <Named hint={hint} name={name} onChange={rename} />
            )}
            <Allowed dispatch={dispatch} state={state} />
            {phase.kind === "minted" ? (
              <div className={`flex flex-col gap-2 ${ARRIVE}`}>
                <p className="text-sm wrap-anywhere">{`Run this on ${phase.minted.name}:`}</p>
                {command === null ? (
                  <p className="text-sm" role="alert">
                    The hub gave a key, address or code this page cannot use.
                  </p>
                ) : (
                  <Command copyRef={copy} text={command} />
                )}
              </div>
            ) : null}
            {phase.kind === "editing" && phase.failure !== null ? (
              <p className={`text-sm ${ARRIVE}`} role="alert">
                {phase.failure}
              </p>
            ) : null}
            <output aria-live="polite" className="block empty:hidden">
              <Waiting phase={phase} />
            </output>
          </div>
          <CardFoot note={<Note phase={phase} />}>
            <button
              aria-busy={minting}
              className={PRIMARY}
              ref={act}
              type="submit"
            >
              <BusyLabel
                busy={minting}
                idle={buttonOf(phase)}
                working="Making…"
              />
            </button>
          </CardFoot>
        </form>
      )}
      {phase.kind === "minted" ? (
        <Expiry
          code={phase.minted.code}
          expiresAt={phase.minted.expiresAt}
          onExpired={expire}
        />
      ) : null}
    </section>
  );
};

/** Why the first way is not offered on a hub that makes no codes, and what does. */
export const NoServerWay = () => (
  <p className="text-muted text-sm">
    A server joins with a one-time code, and only a hub on Cloudflare makes
    those. This one runs on a machine.{" "}
    <a
      className={UNDERLINED_LINK}
      href={`${DOCS}/cloudflare.md`}
      rel="noreferrer"
      target="_blank"
    >
      Run the hub on Cloudflare
    </a>
  </p>
);
