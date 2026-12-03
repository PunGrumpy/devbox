"use client";

import {
  useCallback,
  useEffect,
  useId,
  useReducer,
  useRef,
  useState,
} from "react";
import type { Dispatch, PropsWithChildren, ReactNode, RefObject } from "react";

import { Command } from "@/components/command";
import { PILL, PRIMARY } from "@/components/frame";
import { CloseIcon, PlusIcon } from "@/components/icons";
import { InstallProgress } from "@/components/install-log";
import { SpecPicker } from "@/components/spec-picker";
import { requestEnroll, withoutSpoke } from "@/lib/actions";
import { ADD_MACHINE, openDialog } from "@/lib/dialog";
import { installersOf, reportedMachine, requestInstall } from "@/lib/install";
import type { InstallRequest } from "@/lib/install";
import type { Machine } from "@/lib/machines";
import type { Field, Problems } from "@/lib/recipe";
import {
  editable,
  failureOf,
  hasProgress,
  installerOf,
  mintedOf,
  runOf,
  sheetReducer,
  startSheet,
} from "@/lib/sheet";
import type { Run, Sheet, SheetEvent, SshFields, Where } from "@/lib/sheet";
import { markSignedOut } from "@/lib/store";

const FIELD =
  "edge text-nav text-ink rounded-panel placeholder:text-muted caret-accent w-full px-3 py-2 font-mono [--fill:var(--surface)] aria-invalid:[--edge-bottom:var(--accent)] aria-invalid:[--edge-top:var(--accent)]";

const WHERE = [
  { label: "On the machine", value: "paste" },
  { label: "Over SSH", value: "ssh" },
  { label: "From a machine", value: "machine" },
] as const satisfies readonly { label: string; value: Where }[];

const SSH_FIELDS = [
  { field: "user", label: "User", placeholder: "pun", wide: false },
  {
    field: "host",
    label: "Host",
    placeholder: "edge-7.example.com",
    wide: false,
  },
  { field: "port", label: "Port", placeholder: "22", wide: false },
  {
    field: "jump",
    label: "Jump host, if any",
    placeholder: "user@bastion.example.com",
    wide: false,
  },
  {
    field: "identity",
    label: "Key file, if not your default",
    placeholder: "~/.ssh/id_ed25519",
    wide: true,
  },
] as const satisfies readonly {
  field: keyof SshFields & Field;
  label: string;
  placeholder: string;
  wide: boolean;
}[];

const untilTime = (iso: string) =>
  new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

const Step = ({
  children,
  number,
  title,
}: PropsWithChildren<{ number: string; title: string }>) => (
  <section className="border-rule-half flex flex-col gap-4 border-t px-5 py-5">
    <h3 className="text-heading flex items-baseline gap-3">
      <span className="text-muted font-mono text-xs">{number}</span>
      {title}
    </h3>
    {children}
  </section>
);

interface InputProps {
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
        <p className="text-muted text-xs" id={`${id}-note`}>
          {invalid ? problem : hint}
        </p>
      ) : null}
    </div>
  );
};

interface StepProps {
  dispatch: Dispatch<SheetEvent>;
  ids: Record<Field, string>;
  problems: Problems;
  sheet: Sheet;
  tried: boolean;
}

const sshInputs = (
  { dispatch, ids, problems, sheet, tried }: StepProps,
  fields: readonly (typeof SSH_FIELDS)[number][]
) => (
  <div className="grid grid-cols-2 gap-3">
    {fields.map(({ field, label, placeholder, wide }) => (
      <div className={wide ? "col-span-2" : ""} key={field}>
        <Input
          id={ids[field]}
          label={label}
          onChange={(value) => {
            dispatch({ type: "ssh", field, value });
          }}
          placeholder={placeholder}
          problem={problems[field]}
          shown={tried || sheet.ssh[field].trim() !== ""}
          value={sheet.ssh[field]}
        />
      </div>
    ))}
  </div>
);

const FROM_A_MACHINE = SSH_FIELDS.filter(({ field }) => field !== "identity");

const MachineWay = ({
  installers,
  ...props
}: StepProps & { installers: readonly string[] }) => {
  const { dispatch, ids, problems, sheet } = props;
  const installer = installerOf(sheet, installers);

  return (
    <>
      {installer === "" ? (
        <p className="text-nav text-ink">{problems.installer}</p>
      ) : (
        <div className="flex min-w-0 flex-col gap-1.5">
          <label className="text-nav text-soft" htmlFor={ids.installer}>
            Install from
          </label>
          <select
            className={`${FIELD} cursor-pointer`}
            id={ids.installer}
            onChange={(event) => {
              dispatch({ type: "installer", value: event.target.value });
            }}
            value={installer}
          >
            {installers.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        </div>
      )}
      {sshInputs(props, FROM_A_MACHINE)}
      <p className="text-nav text-soft">
        {`${installer === "" ? "Your machine" : installer} connects over ssh with its own keys and ssh agent, then runs devbox's installer there. No password is asked for, so the new machine must already let it in with a key.`}
      </p>
    </>
  );
};

const WhereStep = ({
  installers,
  waiting,
  ...props
}: StepProps & {
  installers: readonly string[];
  waiting: readonly string[];
}) => {
  const { dispatch, ids, problems, sheet, tried } = props;
  const listId = useId();
  const shown = (value: string) => tried || value.trim() !== "";

  return (
    <Step number="01" title="Where">
      <Input
        hint="Letters, digits, dots and dashes. The hub shows it."
        id={ids.name}
        label="Name"
        list={waiting.length === 0 ? undefined : listId}
        onChange={(value) => {
          dispatch({ type: "name", value });
        }}
        placeholder="edge-7"
        problem={problems.name}
        shown={shown(sheet.name)}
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
      <fieldset className="flex flex-col gap-3">
        <legend className="sr-only">How to reach it</legend>
        <div className="bg-wash text-nav inline-flex self-start rounded-full p-0.5">
          {WHERE.map(({ label, value }) => (
            <label
              className="text-soft has-checked:bg-surface has-checked:text-ink hover:text-ink cursor-pointer rounded-full px-3 py-1.5 transition-[color] duration-100 has-checked:shadow-(--shadow-icon) has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-(--focus)"
              key={value}
            >
              <input
                checked={sheet.where === value}
                className="sr-only"
                name="where"
                onChange={() => {
                  dispatch({ type: "where", value });
                }}
                type="radio"
                value={value}
              />
              {label}
            </label>
          ))}
        </div>
        {sheet.where === "paste" ? (
          <p className="text-nav text-soft">
            Open a terminal on the machine and paste the command there.
          </p>
        ) : null}
        {sheet.where === "machine" ? (
          <MachineWay installers={installers} {...props} />
        ) : null}
        {sheet.where === "ssh" ? (
          <>
            {sshInputs(props, SSH_FIELDS)}
            <p className="text-nav text-soft">
              The command runs ssh from your computer. ssh asks for the password
              itself when the machine wants one, so this page never sees it. A
              machine on a private network works through a jump host or your own
              VPN.
            </p>
          </>
        ) : null}
      </fieldset>
    </Step>
  );
};

const WhatStep = ({
  dispatch,
  sheet,
}: Pick<StepProps, "dispatch" | "sheet">) => (
  <Step number="02" title="What">
    <SpecPicker
      onTemplate={(id) => {
        dispatch({ id, type: "template" });
      }}
      onTick={(tick) => {
        dispatch({ tick, type: "tick" });
      }}
      spec={sheet}
    />
  </Step>
);

interface RunStepProps {
  copyRef: RefObject<HTMLButtonElement | null>;
  enroll: boolean;
  run: Run;
  sheet: Sheet;
}

const leadOf = (sheet: Sheet, run: Extract<Run, { kind: "ready" }>) => {
  const place =
    sheet.where === "ssh"
      ? "Run this in a terminal on your computer."
      : `Run this on ${sheet.name.trim()}.`;

  return run.expiresAt === null
    ? place
    : `${place} Its code works once, until ${untilTime(run.expiresAt)}.`;
};

const ProblemList = ({ run }: { run: Run }) =>
  run.kind === "fix" ? (
    <ul className="text-nav text-soft flex flex-col gap-1">
      {Object.values(run.problems).map((problem) => (
        <li key={problem}>{problem}</li>
      ))}
    </ul>
  ) : null;

const Failure = ({ sheet }: { sheet: Sheet }) => {
  const failure = failureOf(sheet);

  return failure === null ? null : (
    <p aria-live="polite" className="text-nav text-ink" role="alert">
      {failure}
    </p>
  );
};

const buttonOf = (sheet: Sheet, run: Run) => {
  if (run.kind === "ready") {
    return "Copy command";
  }

  return sheet.phase.kind === "minting" ? "Making…" : "Make a command";
};

const RunStep = ({ copyRef, enroll, run, sheet }: RunStepProps) => (
  <Step number="03" title="Run">
    <ProblemList run={run} />
    {run.kind === "ready" ? (
      <div>
        <p aria-live="polite" className="text-nav text-soft">
          {leadOf(sheet, run)}
        </p>
        <Command copyRef={copyRef} selected={0} texts={[run.command]} />
      </div>
    ) : null}
    <Failure sheet={sheet} />
    <div className="flex items-center justify-end gap-3">
      {enroll && run.kind !== "ready" ? (
        <p className="text-nav text-muted mr-auto">
          The command holds a code that works once, for ten minutes.
        </p>
      ) : null}
      <button
        className={PRIMARY}
        disabled={sheet.phase.kind === "minting"}
        type="submit"
      >
        {buttonOf(sheet, run)}
      </button>
    </div>
  </Step>
);

interface InstallStepProps {
  dispatch: Dispatch<SheetEvent>;
  run: Run;
  sheet: Sheet;
}

const InstallStep = ({ dispatch, run, sheet }: InstallStepProps) => {
  const { phase } = sheet;

  return (
    <Step number="03" title="Install">
      {hasProgress(phase) ? (
        <InstallProgress dispatch={dispatch} phase={phase} />
      ) : (
        <>
          <ProblemList run={run} />
          <Failure sheet={sheet} />
          <div className="flex items-center justify-end gap-3">
            <p className="text-nav text-muted mr-auto">
              Its log shows here while it runs.
            </p>
            <button
              className={PRIMARY}
              disabled={phase.kind === "starting"}
              type="submit"
            >
              {phase.kind === "starting" ? "Starting…" : "Install"}
            </button>
          </div>
        </>
      )}
    </Step>
  );
};

const FIELDS = [
  "name",
  "installer",
  "user",
  "host",
  "port",
  "jump",
  "identity",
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

const SheetForm = ({ enroll, hubKey, machines }: SheetFormProps) => {
  const base = useId();
  const copyRef = useRef<HTMLButtonElement>(null);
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
  const { phase } = sheet;

  const reported =
    phase.kind === "waiting" &&
    reportedMachine(machines, phase.job.name) !== undefined;

  useEffect(() => {
    if (minted !== null) {
      copyRef.current?.scrollIntoView({ block: "nearest" });
    }
  }, [minted]);

  useEffect(() => {
    if (reported) {
      dispatch({ type: "reported" });
    }
  }, [reported]);

  const expire = useCallback(
    (code: string) => {
      dispatch({ code, type: "expired" });
    },
    [dispatch]
  );

  const ids = {
    hub: `${base}-hub`,
    host: `${base}-host`,
    identity: `${base}-identity`,
    installer: `${base}-installer`,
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

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        handleSubmit();
      }}
    >
      <fieldset className="min-w-0" disabled={!editable(sheet)}>
        <WhereStep
          dispatch={dispatch}
          ids={ids}
          installers={installers}
          problems={problems}
          sheet={sheet}
          tried={tried}
          waiting={waiting}
        />
        <WhatStep dispatch={dispatch} sheet={sheet} />
      </fieldset>
      {sheet.where === "machine" ? (
        <InstallStep dispatch={dispatch} run={run} sheet={sheet} />
      ) : (
        <RunStep copyRef={copyRef} enroll={enroll} run={run} sheet={sheet} />
      )}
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

export const AddMachineSheet = ({
  enroll,
  hubKey,
  machines,
}: AddMachineProps) => {
  if (hubKey !== null && hubKey !== "") {
    return <SheetForm enroll={enroll} hubKey={hubKey} machines={machines} />;
  }

  return (
    <p className="text-nav text-soft border-rule-half border-t px-5 py-5">
      {enroll
        ? "Set the HUB_KEY secret on the Worker to see the command that adds a machine."
        : "This hub does not say its key. Update devbox on the hub machine to see the command that adds a machine."}
    </p>
  );
};

export const AddMachine = (props: AddMachineProps) => {
  const titleId = useId();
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
      <button
        className={`${PILL} press ml-auto cursor-pointer`}
        onClick={() => {
          openDialog(ADD_MACHINE);
        }}
        type="button"
      >
        <PlusIcon />
        Add<span className="max-side:sr-only"> a machine</span>
      </button>
      <dialog
        aria-labelledby={titleId}
        className="sheet bg-surface text-ink rounded-panel squircle font-sans"
        id={ADD_MACHINE}
        ref={dialog}
      >
        <div className="flex items-center justify-between px-5 pt-5 pb-4">
          <h2 className="text-heading" id={titleId}>
            Add a machine
          </h2>
          <button
            aria-label="Close"
            className="press text-muted hover:text-ink grid size-7 cursor-pointer place-items-center rounded-full"
            onClick={() => {
              dialog.current?.close();
            }}
            type="button"
          >
            <CloseIcon className="size-4" />
          </button>
        </div>
        <AddMachineSheet {...props} />
      </dialog>
    </>
  );
};
