"use client";

import {
  SegmentedControl,
  SegmentedControlItem,
} from "@ui-sdk/react/segmented-control";
import {
  useCallback,
  useEffect,
  useId,
  useReducer,
  useRef,
  useState,
} from "react";
import type { Dispatch, PropsWithChildren, ReactNode, Ref } from "react";

import { Command } from "@/components/command";
import { ACTION, PILL, PRIMARY } from "@/components/frame";
import { PlusIcon, Solid } from "@/components/icons";
import type { SolidName } from "@/components/icons";
import { InstallProgress, NextSteps } from "@/components/install-log";
import { Select } from "@/components/select";
import { SpecPicker } from "@/components/spec-picker";
import { requestEnroll, withoutSpoke } from "@/lib/actions";
import { ADD_MACHINE, openDialog } from "@/lib/dialog";
import { installersOf, requestInstall } from "@/lib/install";
import type { InstallRequest } from "@/lib/install";
import type { Machine } from "@/lib/machines";
import { DEFAULTS, sameSpec } from "@/lib/recipe";
import type { Field, Problems } from "@/lib/recipe";
import { fleetSkills } from "@/lib/setup";
import {
  arrivalOf,
  editable,
  failureOf,
  getsOf,
  hasProgress,
  installerOf,
  mintedOf,
  runOf,
  sheetReducer,
  startSheet,
  timeLeft,
  wayOf,
} from "@/lib/sheet";
import type {
  Phase,
  Run,
  Sheet,
  SheetEvent,
  TargetFields,
  Way,
} from "@/lib/sheet";
import type { SkillRef } from "@/lib/skills";
import { markSignedOut } from "@/lib/store";

const INSTALL_SCRIPT =
  "https://github.com/PunGrumpy/devbox/blob/main/install.sh";

const FIELD =
  "edge text-nav text-ink rounded-panel placeholder:text-muted caret-accent w-full px-3 py-2 font-mono [--fill:var(--surface)] aria-invalid:[--edge-bottom:var(--accent)] aria-invalid:[--edge-top:var(--accent)]";

const QUIET_BUTTON =
  "text-nav text-soft hover:text-ink decoration-rule hover:decoration-soft cursor-pointer underline underline-offset-4 transition-[color,text-decoration-color] disabled:cursor-default disabled:opacity-40";

const ARRIVE =
  "transition-[opacity,translate] duration-(--speed-enter) ease-(--ease-out) starting:translate-y-1 starting:opacity-0 motion-reduce:transition-none";

const TARGET_FIELDS = [
  { field: "user", label: "User", placeholder: "pun" },
  { field: "host", label: "Host", placeholder: "edge-7.example.com" },
  { field: "port", label: "Port", placeholder: "22" },
  {
    field: "jump",
    label: "Jump host, if any",
    placeholder: "user@bastion.example.com",
  },
] as const satisfies readonly {
  field: keyof TargetFields & Field;
  label: string;
  placeholder: string;
}[];

const WAYS = [
  { icon: "terminal", key: "paste", label: "One command" },
  { icon: "key", key: "install", label: "Over SSH" },
] as const satisfies readonly { icon: SolidName; key: Way; label: string }[];

interface StepProps extends PropsWithChildren {
  number: number;
  title: string;
}

const Step = ({ children, number, title }: StepProps) => (
  <li className="grid grid-cols-[1.375rem_minmax(0,1fr)] gap-x-3">
    <span
      aria-hidden="true"
      className="border-rule text-soft bg-surface grid size-5.5 place-items-center rounded-full border-[0.5px] font-mono text-xs tabular-nums"
    >
      {number}
    </span>
    <div className="flex min-w-0 flex-col gap-3">
      <h3 className="text-nav text-ink flex min-h-5.5 items-center">{title}</h3>
      {children}
    </div>
  </li>
);

interface InputProps {
  first?: boolean;
  hint?: ReactNode;
  id: string;
  label: string;
  list?: string;
  onChange: (value: string) => void;
  placeholder: string;
  problem: string | undefined;
  shown: boolean;
  value: string;
}

const Input = ({
  first = false,
  hint,
  id,
  label,
  list,
  onChange,
  placeholder,
  problem,
  shown,
  value,
}: InputProps) => {
  const invalid = problem !== undefined && shown;
  const note = invalid ? `text-ink ${ARRIVE}` : "text-muted";

  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label className="text-nav text-soft" htmlFor={id}>
        {label}
      </label>
      <input
        aria-describedby={
          invalid || hint !== undefined ? `${id}-note` : undefined
        }
        aria-invalid={invalid}
        autoComplete="off"
        className={FIELD}
        data-autofocus={first ? "" : undefined}
        id={id}
        list={list}
        onChange={(event) => {
          onChange(event.target.value);
        }}
        placeholder={placeholder}
        spellCheck={false}
        value={value}
      />
      {invalid || hint !== undefined ? (
        <p
          className={`text-xs ${note}`}
          id={`${id}-note`}
          key={invalid ? "problem" : "hint"}
        >
          {invalid ? problem : hint}
        </p>
      ) : null}
    </div>
  );
};

interface FieldsProps {
  dispatch: Dispatch<SheetEvent>;
  ids: Record<Field, string>;
  problems: Problems;
  sheet: Sheet;
  tried: boolean;
}

const NameField = ({
  dispatch,
  ids,
  problems,
  sheet,
  tried,
  waiting,
}: FieldsProps & { waiting: readonly string[] }) => {
  const listId = useId();

  return (
    <div>
      <Input
        first
        hint="Letters, digits, dots and dashes. The hub shows it."
        id={ids.name}
        label="Name"
        list={waiting.length === 0 ? undefined : listId}
        onChange={(value) => {
          dispatch({ type: "name", value });
        }}
        placeholder="edge-7"
        problem={problems.name}
        shown={tried || sheet.name.trim() !== ""}
        value={sheet.name}
      />
      {waiting.length === 0 ? null : (
        <datalist id={listId}>
          {waiting.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </datalist>
      )}
    </div>
  );
};

const TargetGrid = ({ dispatch, ids, problems, sheet, tried }: FieldsProps) => (
  <div className="grid grid-cols-2 gap-3">
    {TARGET_FIELDS.map(({ field, label, placeholder }) => (
      <Input
        id={ids[field]}
        key={field}
        label={label}
        onChange={(value) => {
          dispatch({ type: "target", field, value });
        }}
        placeholder={placeholder}
        problem={problems[field]}
        shown={tried || sheet.target[field].trim() !== ""}
        value={sheet.target[field]}
      />
    ))}
  </div>
);

const HubProblem = ({ run }: { run: Run }) =>
  run.kind === "fix" && run.problems.hub !== undefined ? (
    <p className={`text-nav text-ink ${ARRIVE}`} role="alert">
      {run.problems.hub}
    </p>
  ) : null;

const Failure = ({ sheet }: { sheet: Sheet }) => {
  const failure = failureOf(sheet);

  return failure === null ? null : (
    <p
      aria-live="polite"
      className={`text-nav text-ink ${ARRIVE}`}
      key={failure}
      role="alert"
    >
      {failure}
    </p>
  );
};

const Countdown = ({ expiresAt }: { expiresAt: string }) => {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNow(Date.now());
    }, 1000);

    return () => {
      window.clearInterval(timer);
    };
  }, []);

  return <span className="tabular-nums">{timeLeft(expiresAt, now)}</span>;
};

const Expired = ({ phase }: { phase: Phase }) =>
  phase.kind === "expired" ? (
    <p
      aria-live="polite"
      className={`text-nav text-ink ${ARRIVE}`}
      role="alert"
    >
      {phase.watch === null
        ? "This command expired. Each code works once, for ten minutes."
        : `This command expired. Each code works once, for ten minutes. If ${phase.watch.name} ran it in time, it shows here once it reports.`}
    </p>
  ) : null;

const buttonOf = (sheet: Sheet, run: Run) => {
  if (run.kind === "ready") {
    return "Copy command";
  }

  if (sheet.phase.kind === "minting") {
    return "Making…";
  }

  return sheet.phase.kind === "expired"
    ? "Make a new command"
    : "Make a command";
};

interface ActionRowProps extends PropsWithChildren {
  note?: ReactNode;
}

const ActionRow = ({ children, note }: ActionRowProps) => (
  <div className="flex min-h-8 flex-wrap items-center gap-x-4 gap-y-2">
    <div className="text-nav text-muted flex min-w-0 flex-[1_1_14rem] items-center gap-1.5">
      {note}
    </div>
    <div className="ml-auto flex shrink-0 items-center gap-2">{children}</div>
  </div>
);

const pasteNote = (enroll: boolean, run: Run, phase: Phase) => {
  if (run.kind === "ready") {
    return run.expiresAt === null ? null : (
      <>
        <Solid className="size-3.5 shrink-0" name="clock" />
        <span>
          One use · works for <Countdown expiresAt={run.expiresAt} /> more
        </span>
      </>
    );
  }

  return enroll && phase.kind !== "expired"
    ? "The command holds a code that works once, for ten minutes."
    : null;
};

interface CommandStepProps {
  /** Whether one of your machines could install it over ssh instead. */
  choosable: boolean;
  copyRef: Ref<HTMLButtonElement>;
  enroll: boolean;
  /** The name field, which the form draws so it can find a field that needs fixing. */
  fields: ReactNode;
  run: Run;
  sheet: Sheet;
}

/**
 * The first step of One command: the machine's name, then the command to run there, how long its
 * code works, and the button that makes the command, or copies it once there is one.
 */
export const CommandStep = ({
  choosable,
  copyRef,
  enroll,
  fields,
  run,
  sheet,
}: CommandStepProps) => {
  const { phase } = sheet;
  const arrival = arrivalOf(sheet).kind;
  const shows = run.kind === "ready" && arrival !== "arrived";
  const leads = arrival === "arrived" || arrival === "unsure";

  return (
    <Step
      number={1}
      title={`Run this on ${sheet.name.trim() === "" ? "the machine" : sheet.name.trim()}`}
    >
      <p className="text-nav text-soft -mt-2">
        {choosable
          ? "As you, not root. It installs devbox and what the machine gets."
          : "As you, not root. This works on any machine, and needs nothing there but a shell."}
      </p>
      {fields}
      {shows ? (
        <div className={`-mx-1.25 -mt-4 ${ARRIVE}`}>
          <Command copyRef={copyRef} selected={0} texts={[run.command]} />
        </div>
      ) : null}
      <HubProblem run={run} />
      <Expired phase={phase} />
      <Failure sheet={sheet} />
      {leads ? null : (
        <ActionRow note={pasteNote(enroll, run, phase)}>
          <button
            className={`${PRIMARY} min-w-34`}
            disabled={phase.kind === "minting"}
            type="submit"
          >
            {buttonOf(sheet, run)}
          </button>
        </ActionRow>
      )}
    </Step>
  );
};

interface InstallStepProps {
  dispatch: Dispatch<SheetEvent>;
  /** The fields, which the form draws so it can find one that needs fixing. */
  fields: ReactNode;
  installers: readonly string[];
  run: Run;
  sheet: Sheet;
}

const From = ({
  dispatch,
  installers,
  sheet,
}: Pick<InstallStepProps, "dispatch" | "installers" | "sheet">) => (
  <Select
    className="edge text-ink inline-flex h-7 max-w-full min-w-0 items-center gap-1.5 rounded-full pr-2.5 pl-3 transition-[color,background-color,opacity] duration-(--speed-quick) [--fill:var(--surface)] not-data-disabled:cursor-pointer not-data-disabled:hover:[--fill:var(--hover)] data-open:[--fill:var(--hover)]"
    disabled={installers.length < 2 || !editable(sheet)}
    label="From"
    labelShown
    onChoose={(value) => {
      dispatch({ type: "installer", value });
    }}
    options={installers.map((name) => ({ label: name, value: name }))}
    value={installerOf(sheet, installers)}
  />
);

/**
 * The first step of Over SSH: the name, how one of your machines reaches the new one, the button
 * that starts the install and which machine runs it, then the install's log as it goes.
 */
export const InstallStep = ({
  dispatch,
  fields,
  installers,
  run,
  sheet,
}: InstallStepProps) => {
  const { phase } = sheet;
  const installer = installerOf(sheet, installers);

  return (
    <Step number={1} title="Install it from one of yours">
      <p className="text-nav text-soft -mt-2">
        {`${installer} connects over ssh with its own keys and ssh agent, then runs devbox's installer there. No password is asked for, so the new machine must already let it in with a key.`}
      </p>
      {fields}
      <HubProblem run={run} />
      <Failure sheet={sheet} />
      {hasProgress(phase) ? (
        <InstallProgress dispatch={dispatch} phase={phase} />
      ) : (
        <ActionRow
          note={
            <From dispatch={dispatch} installers={installers} sheet={sheet} />
          }
        >
          <button
            className={`${PRIMARY} min-w-24`}
            disabled={phase.kind === "starting"}
            type="submit"
          >
            {phase.kind === "starting" ? "Starting…" : "Install"}
          </button>
        </ActionRow>
      )}
    </Step>
  );
};

const Waiting = ({ name }: { name: string }) => (
  <div className={`flex flex-col gap-1 ${ARRIVE}`}>
    <p className="text-nav text-ink flex items-center gap-2">
      <span
        aria-hidden="true"
        className="bg-accent size-1.5 shrink-0 rounded-full motion-safe:animate-pulse"
      />
      {`Waiting for ${name} to report…`}
    </p>
    <p className="text-nav text-muted">
      Keep this open. It shows up in your list as soon as it reports.
    </p>
  </div>
);

interface ArrivalStepProps {
  dispatch: Dispatch<SheetEvent>;
  sheet: Sheet;
}

/**
 * The second step: the page watches for the new machine, says so live, and once it reports says
 * that and leads to it.
 */
export const ArrivalStep = ({ dispatch, sheet }: ArrivalStepProps) => {
  const arrival = arrivalOf(sheet);
  const name = sheet.name.trim() === "" ? "the machine" : sheet.name.trim();
  const how = sheet.way === "install" ? "Install" : "Copy the command";

  return (
    <Step number={2} title="It reports to this hub">
      <p className="text-nav text-soft -mt-2">
        Once devbox is on it, its spoke tells this hub what it runs, how busy it
        is and what its agents are doing.
      </p>
      <output aria-live="polite" className="block">
        {arrival.kind === "idle" ? (
          <span className="text-nav text-muted">{`${how}, and this page watches for ${name}.`}</span>
        ) : null}
        {arrival.kind === "waiting" ? <Waiting name={arrival.name} /> : null}
        {arrival.kind === "unsure" ? (
          <span
            className={`text-nav text-ink block ${ARRIVE}`}
          >{`A machine named ${arrival.name} already reports to this hub, so this page cannot tell its next report from the last.`}</span>
        ) : null}
        {arrival.kind === "arrived" ? (
          <span
            className={`text-nav text-ink flex items-center gap-2 ${ARRIVE}`}
          >
            <Solid className="size-4 shrink-0" name="online" />
            {`${arrival.name} reported`}
          </span>
        ) : null}
      </output>
      {arrival.kind === "arrived" || arrival.kind === "unsure" ? (
        <NextSteps
          again="Add another machine"
          dispatch={dispatch}
          to={arrival.name}
        />
      ) : null}
    </Step>
  );
};

interface GetsProps {
  dispatch: Dispatch<SheetEvent>;
  fleet: readonly SkillRef[];
  sheet: Sheet;
}

const Gets = ({ dispatch, fleet, sheet }: GetsProps) => {
  const [open, setOpen] = useState(false);
  const pickerId = useId();
  const usual = sameSpec(sheet, DEFAULTS);

  return (
    <div className="bg-wash border-rule-half flex flex-col gap-4 border-t px-5 py-3">
      <div className="text-nav flex min-h-7.5 items-center gap-x-3 gap-y-1">
        <span className="text-soft shrink-0">Gets</span>
        <p aria-live="polite" className="text-ink side:truncate min-w-0 flex-1">
          {getsOf(sheet)}
          {usual ? (
            <span className="text-muted">{" · devbox's defaults"}</span>
          ) : null}
        </p>
        <button
          aria-controls={pickerId}
          aria-expanded={open}
          className={`${ACTION} [--fill:var(--surface)]`}
          onClick={() => {
            setOpen(!open);
          }}
          type="button"
        >
          {open ? "Done" : "Change"}
        </button>
      </div>
      <div className="flex flex-col gap-4" hidden={!open} id={pickerId}>
        <div className="flex items-center justify-between gap-3">
          <p className="text-nav text-soft">
            {usual
              ? "devbox's defaults are ticked. Tick what else it should have."
              : "Your own choice. The machine gets exactly what is ticked."}
          </p>
          {usual ? null : (
            <button
              className={`${QUIET_BUTTON} shrink-0`}
              onClick={() => {
                dispatch({ type: "defaults" });
              }}
              type="button"
            >
              Reset to defaults
            </button>
          )}
        </div>
        {open ? (
          <SpecPicker
            fleet={fleet}
            onTick={(tick) => {
              dispatch({ tick, type: "tick" });
            }}
            spec={sheet}
          />
        ) : null}
      </div>
    </div>
  );
};

const FinePrint = () => (
  <p className="text-soft border-rule-half flex gap-2 border-t px-5 py-3.5 text-xs leading-normal">
    <Solid className="text-muted mt-px size-3.5 shrink-0" name="info" />
    <span>
      Needs Linux or macOS with curl. It runs as you, not root, and puts devbox
      in your home directory. Its spoke trusts this hub&apos;s key, so the hub
      can update devbox there, change what it has, and have it install devbox on
      another machine over ssh.{" "}
      <a
        className="text-ink decoration-rule hover:decoration-soft underline underline-offset-2"
        href={INSTALL_SCRIPT}
        rel="noreferrer"
        target="_blank"
      >
        Read install.sh
      </a>
      .
    </span>
  </p>
);

const Methods = ({
  dispatch,
  way,
}: {
  dispatch: Dispatch<SheetEvent>;
  way: Way;
}) => (
  <SegmentedControl
    aria-label="How it gets devbox"
    className="bg-wash grid h-8.75 grid-cols-2 gap-0.5 rounded-full p-0.5"
    onValueChange={(next) => {
      const chosen = WAYS.find(({ key }) => key === next);

      if (chosen !== undefined) {
        dispatch({ type: "way", value: chosen.key });
      }
    }}
    value={way}
  >
    {WAYS.map(({ icon, key, label }) => (
      <SegmentedControlItem
        className="text-nav text-soft hover:text-ink data-checked:bg-surface data-checked:text-ink inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-full whitespace-nowrap transition-[color,background-color,opacity] duration-(--speed-quick) data-checked:shadow-(--shadow-search)"
        key={key}
        value={key}
      >
        <Solid className="size-3.5 shrink-0" name={icon} />
        {label}
      </SegmentedControlItem>
    ))}
  </SegmentedControl>
);

const FIELDS = [
  "name",
  "user",
  "host",
  "port",
  "jump",
] as const satisfies readonly Field[];

interface SheetFormProps {
  enroll: boolean;
  hubKey: string;
  machines: readonly Machine[];
}

interface ExpiryProps {
  code: string;
  expiresAt: string;
  onExpired: (code: string) => void;
}

const Expiry = ({ code, expiresAt, onExpired }: ExpiryProps) => {
  useEffect(() => {
    const timer = window.setTimeout(
      () => {
        onExpired(code);
      },
      Math.max(0, Date.parse(expiresAt) - Date.now())
    );

    return () => {
      window.clearTimeout(timer);
    };
  }, [code, expiresAt, onExpired]);

  return null;
};

const useWatchCopy = (
  dispatch: Dispatch<SheetEvent>,
  machines: readonly Machine[]
) => {
  const copyRef = useRef<HTMLButtonElement | null>(null);

  const watchCopy = useCallback(
    (button: HTMLButtonElement | null) => {
      copyRef.current = button;

      const copied = () => {
        dispatch({ machines, type: "copied" });
      };

      button?.addEventListener("click", copied);

      return () => {
        copyRef.current = null;
        button?.removeEventListener("click", copied);
      };
    },
    [dispatch, machines]
  );

  return { copyRef, watchCopy };
};

const SheetForm = ({ enroll, hubKey, machines }: SheetFormProps) => {
  const base = useId();
  const waiting = withoutSpoke(machines).map(({ name }) => name);
  const installers = installersOf(machines);

  const [sheet, dispatch] = useReducer(
    sheetReducer,
    { installer: installers[0] ?? "", name: waiting[0] ?? "" },
    ({ installer, name }) => startSheet(name, installer)
  );

  const [tried, setTried] = useState(false);
  const run = runOf(sheet, hubKey, enroll, installers);
  const problems = run.kind === "fix" ? run.problems : {};
  const minted = mintedOf(sheet);
  const way = wayOf(sheet, installers);
  const { copyRef, watchCopy } = useWatchCopy(dispatch, machines);

  useEffect(() => {
    dispatch({ machines, type: "listed" });
  }, [machines]);

  const expire = useCallback(
    (code: string) => {
      dispatch({ code, type: "expired" });
    },
    [dispatch]
  );

  const ids = {
    hub: `${base}-hub`,
    host: `${base}-host`,
    jump: `${base}-jump`,
    name: `${base}-name`,
    port: `${base}-port`,
    user: `${base}-user`,
  } satisfies Record<Field, string>;

  const mint = async () => {
    const name = sheet.name.trim();
    dispatch({ type: "minting" });

    const outcome = await requestEnroll(name);

    if (outcome.ok) {
      dispatch({
        minted: { ...outcome, url: window.location.origin },
        type: "minted",
      });
    } else if (outcome.signedOut) {
      markSignedOut();
    } else {
      dispatch({ message: outcome.message, type: "failed" });
    }
  };

  const install = async (request: InstallRequest) => {
    dispatch({ type: "starting" });

    const started = await requestInstall(request);

    if (started.ok) {
      dispatch({
        job: {
          installer: request.installer,
          name: request.name,
          run: started.run,
          target: `${request.user}@${request.host}`,
        },
        type: "started",
        machines,
      });

      return;
    }

    dispatch({ message: started.message, type: "refused" });

    if (started.signedOut) {
      markSignedOut();
    }
  };

  const handleSubmit = () => {
    if (!editable(sheet)) {
      return;
    }

    if (run.kind === "fix") {
      setTried(true);
      const first = FIELDS.find((field) => problems[field] !== undefined);

      if (first !== undefined) {
        document
          .querySelector<HTMLElement>(`#${CSS.escape(ids[first])}`)
          ?.focus();
      }
    } else if (run.kind === "ready") {
      copyRef.current?.click();
    } else if (run.kind === "install") {
      void install(run.request);
    } else {
      void mint();
    }
  };

  const fieldProps = { dispatch, ids, problems, sheet, tried };

  return (
    <form
      className="flex flex-col"
      onSubmit={(event) => {
        event.preventDefault();
        handleSubmit();
      }}
    >
      <div className="bg-paper flex flex-col gap-5 px-5 pt-4 pb-5">
        {installers.length === 0 ? null : (
          <fieldset className="min-w-0" disabled={!editable(sheet)}>
            <Methods dispatch={dispatch} way={way} />
          </fieldset>
        )}
        <ol className="flex flex-col gap-6">
          {way === "install" ? (
            <InstallStep
              dispatch={dispatch}
              fields={
                <fieldset
                  className="flex min-w-0 flex-col gap-3"
                  disabled={!editable(sheet)}
                >
                  <NameField {...fieldProps} waiting={waiting} />
                  <TargetGrid {...fieldProps} />
                </fieldset>
              }
              installers={installers}
              run={run}
              sheet={sheet}
            />
          ) : (
            <CommandStep
              choosable={installers.length > 0}
              copyRef={watchCopy}
              enroll={enroll}
              fields={
                <fieldset className="min-w-0" disabled={!editable(sheet)}>
                  <NameField {...fieldProps} waiting={waiting} />
                </fieldset>
              }
              run={run}
              sheet={sheet}
            />
          )}
          <ArrivalStep dispatch={dispatch} sheet={sheet} />
        </ol>
      </div>
      <fieldset className="min-w-0" disabled={!editable(sheet)}>
        <Gets dispatch={dispatch} fleet={fleetSkills(machines)} sheet={sheet} />
      </fieldset>
      <FinePrint />
      {minted === null ? null : (
        <Expiry
          code={minted.code}
          expiresAt={minted.expiresAt}
          onExpired={expire}
        />
      )}
    </form>
  );
};

interface AddMachineProps {
  enroll: boolean;
  hubKey: string | null;
  machines: readonly Machine[];
}

interface AddMachineTriggerProps extends AddMachineProps {
  /** Whether the page shows the button that opens the dialog. The dialog stays either way. */
  trigger?: boolean;
}

/** What the dialog holds under its head: the steps that add a machine, or why this hub cannot. */
export const AddMachineSheet = ({
  enroll,
  hubKey,
  machines,
}: AddMachineProps) => {
  if (hubKey !== null && hubKey !== "") {
    return <SheetForm enroll={enroll} hubKey={hubKey} machines={machines} />;
  }

  return (
    <p className="text-nav text-soft bg-paper px-5 py-5">
      {enroll
        ? "Set the HUB_KEY secret on the Worker to see the command that adds a machine."
        : "This hub does not say its key. Update devbox on the hub machine to see the command that adds a machine."}
    </p>
  );
};

/**
 * The button that opens Add a machine, and the dialog itself: a centred modal, as ServerOS draws
 * Connect a machine, that fills a phone's screen. The page behind is inert while it is open, Esc
 * closes it, and focus goes back to what opened it.
 */
export const AddMachine = ({
  trigger = true,
  ...props
}: AddMachineTriggerProps) => {
  const titleId = useId();
  const subtitleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const panel = dialog.current;

    const onBackdrop = (event: MouseEvent) => {
      if (event.target === panel) {
        panel?.close();
      }
    };

    panel?.addEventListener("click", onBackdrop);

    return () => {
      panel?.removeEventListener("click", onBackdrop);
    };
  }, []);

  return (
    <>
      {trigger ? (
        <button
          className={`${PILL} ml-auto cursor-pointer transition-[color,background-color,opacity] duration-(--speed-quick)`}
          onClick={() => {
            openDialog(ADD_MACHINE);
          }}
          type="button"
        >
          <PlusIcon />
          Add<span className="max-side:sr-only"> a machine</span>
        </button>
      ) : null}
      <dialog
        aria-describedby={subtitleId}
        aria-labelledby={titleId}
        className="modal bg-surface text-ink font-sans"
        id={ADD_MACHINE}
        ref={dialog}
      >
        <div className="flex h-full max-h-[inherit] flex-col">
          <header className="border-rule-half flex min-h-19.75 shrink-0 items-center gap-3 border-b px-5 py-3">
            <span className="bg-surface text-ink grid size-9.5 shrink-0 place-items-center rounded-(--radius-icon) shadow-(--shadow-icon)">
              <Solid className="size-4.5" name="machines" />
            </span>
            <div className="flex min-w-0 flex-1 flex-col">
              <h2 className="text-body" id={titleId}>
                Add a machine
              </h2>
              <p className="text-nav text-soft" id={subtitleId}>
                Any Linux or macOS machine you can open a shell on.
              </p>
            </div>
            <kbd className="edge text-soft rounded-full px-2 font-mono text-[0.6875rem] leading-5 pointer-coarse:hidden">
              Esc
            </kbd>
          </header>
          <div className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain">
            <AddMachineSheet {...props} />
          </div>
          <footer className="border-rule-half flex min-h-14.5 shrink-0 items-center justify-end border-t px-5">
            <button
              className={`${PILL} cursor-pointer transition-[color,background-color,opacity] duration-(--speed-quick) [--fill:var(--surface)]`}
              onClick={() => {
                dialog.current?.close();
              }}
              type="button"
            >
              Close
            </button>
          </footer>
        </div>
      </dialog>
    </>
  );
};
