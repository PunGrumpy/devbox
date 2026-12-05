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
import { installersOf, requestInstall } from "@/lib/install";
import type { InstallRequest } from "@/lib/install";
import type { Machine } from "@/lib/machines";
import { DEFAULTS, sameSpec } from "@/lib/recipe";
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
  wayOf,
} from "@/lib/sheet";
import type { Run, Sheet, SheetEvent, TargetFields, Way } from "@/lib/sheet";
import { markSignedOut } from "@/lib/store";

const FIELD =
  "edge text-nav text-ink rounded-panel placeholder:text-muted caret-accent w-full px-3 py-2 font-mono [--fill:var(--surface)] aria-invalid:[--edge-bottom:var(--accent)] aria-invalid:[--edge-top:var(--accent)]";

const OTHER_WAY =
  "press text-nav text-soft hover:text-ink decoration-rule hover:decoration-soft cursor-pointer self-start underline underline-offset-4 transition-[color,text-decoration-color] disabled:cursor-default disabled:opacity-40";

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

const untilTime = (iso: string) =>
  new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

const Step = ({
  aside,
  children,
  number,
  title,
}: PropsWithChildren<{ aside?: ReactNode; number: string; title: string }>) => (
  <section className="border-rule-half flex flex-col gap-4 border-t px-5 py-5">
    <div className="flex min-h-7 items-center justify-between gap-3">
      <h3 className="text-heading flex items-baseline gap-3">
        <span className="text-muted font-mono text-xs">{number}</span>
        {title}
      </h3>
      {aside}
    </div>
    {children}
  </section>
);

const Reveal = ({ children, open }: PropsWithChildren<{ open: boolean }>) => (
  <div
    className={`grid transition-[grid-template-rows,opacity] duration-(--speed-move) ease-(--ease-out) motion-reduce:transition-none ${open ? "grid-rows-[1fr]" : "grid-rows-[0fr] opacity-0"}`}
    inert={!open}
  >
    <div className="-m-1 min-h-0 overflow-hidden p-1">{children}</div>
  </div>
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

interface StepProps {
  dispatch: Dispatch<SheetEvent>;
  ids: Record<Field, string>;
  problems: Problems;
  sheet: Sheet;
  tried: boolean;
}

const MachineStep = ({
  installer,
  waiting,
  way,
  ...props
}: StepProps & {
  installer: string;
  waiting: readonly string[];
  way: Way;
}) => {
  const { dispatch, ids, problems, sheet, tried } = props;
  const listId = useId();
  const shown = (value: string) => tried || value.trim() !== "";

  return (
    <Step number="01" title="Machine">
      <div>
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
        <Reveal open={way === "install"}>
          <div className="flex flex-col gap-3 pt-4">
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
                  shown={shown(sheet.target[field])}
                  value={sheet.target[field]}
                />
              ))}
            </div>
            <p className="text-nav text-soft">
              {`${installer === "" ? "Your machine" : installer} connects over ssh with its own keys and ssh agent, then runs devbox's installer there. No password is asked for, so the new machine must already let it in with a key.`}
            </p>
          </div>
        </Reveal>
      </div>
    </Step>
  );
};

const WhatStep = ({
  dispatch,
  sheet,
}: Pick<StepProps, "dispatch" | "sheet">) => {
  const usual = sameSpec(sheet, DEFAULTS);

  return (
    <Step
      aside={
        usual ? null : (
          <button
            className={`${OTHER_WAY} ${ARRIVE}`}
            onClick={() => {
              dispatch({ type: "defaults" });
            }}
            type="button"
          >
            Reset to defaults
          </button>
        )
      }
      number="02"
      title="What it gets"
    >
      <p aria-live="polite" className="text-nav text-soft -mt-2">
        {usual
          ? "devbox's defaults are ticked. Tick what else it should have."
          : "Your own choice. The machine gets exactly what is ticked."}
      </p>
      <SpecPicker
        onTick={(tick) => {
          dispatch({ tick, type: "tick" });
        }}
        spec={sheet}
      />
    </Step>
  );
};

const ProblemList = ({ run }: { run: Run }) =>
  run.kind === "fix" ? (
    <ul className="text-nav text-soft flex flex-col gap-1">
      {Object.values(run.problems).map((problem) => (
        <li className={ARRIVE} key={problem}>
          {problem}
        </li>
      ))}
    </ul>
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

interface OtherWayProps {
  disabled?: boolean;
  label: string;
  onChoose: () => void;
}

const OtherWay = ({ disabled = false, label, onChoose }: OtherWayProps) => (
  <button
    className={OTHER_WAY}
    disabled={disabled}
    onClick={onChoose}
    type="button"
  >
    {label}
  </button>
);

const leadOf = (sheet: Sheet, run: Extract<Run, { kind: "ready" }>) => {
  const place = `Run this on ${sheet.name.trim()}.`;

  return run.expiresAt === null
    ? place
    : `${place} Its code works once, until ${untilTime(run.expiresAt)}.`;
};

const buttonOf = (sheet: Sheet, run: Run) => {
  if (run.kind === "ready") {
    return "Copy command";
  }

  return sheet.phase.kind === "minting" ? "Making…" : "Make a command";
};

interface PasteStepProps {
  copyRef: RefObject<HTMLButtonElement | null>;
  dispatch: Dispatch<SheetEvent>;
  enroll: boolean;
  installer: string;
  run: Run;
  sheet: Sheet;
}

const PasteStep = ({
  copyRef,
  dispatch,
  enroll,
  installer,
  run,
  sheet,
}: PasteStepProps) => (
  <Step number="03" title="Run it there">
    <div className={`flex flex-col gap-4 ${ARRIVE}`}>
      {installer === "" ? (
        <p className="text-nav text-soft">
          None of your machines can install it for you yet, so paste a command
          on the machine itself. Once one of yours trusts this hub, it can
          install the next.
        </p>
      ) : null}
      <ProblemList run={run} />
      {run.kind === "ready" ? (
        <div className={ARRIVE}>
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
          className={`${PRIMARY} min-w-34`}
          disabled={sheet.phase.kind === "minting"}
          type="submit"
        >
          {buttonOf(sheet, run)}
        </button>
      </div>
      {installer === "" ? null : (
        <OtherWay
          label={`or install it from ${installer}`}
          onChoose={() => {
            dispatch({ type: "way", value: "install" });
          }}
        />
      )}
    </div>
  </Step>
);

interface InstallStepProps {
  dispatch: Dispatch<SheetEvent>;
  installerId: string;
  installers: readonly string[];
  run: Run;
  sheet: Sheet;
}

const From = ({
  dispatch,
  installerId,
  installers,
  sheet,
}: Omit<InstallStepProps, "run">) => {
  const installer = installerOf(sheet, installers);

  return (
    <div className="text-nav text-soft mr-auto flex min-w-0 items-center gap-2">
      <label htmlFor={installerId}>From</label>
      <select
        className="edge text-ink rounded-full py-1 pr-2 pl-3 [--fill:var(--surface)] enabled:cursor-pointer enabled:hover:[--fill:var(--hover)]"
        disabled={installers.length < 2 || !editable(sheet)}
        id={installerId}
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
  );
};

const InstallStep = (props: InstallStepProps) => {
  const { dispatch, run, sheet } = props;
  const { phase } = sheet;

  return (
    <Step number="03" title="Install">
      {hasProgress(phase) ? (
        <InstallProgress dispatch={dispatch} phase={phase} />
      ) : (
        <div className={`flex flex-col gap-4 ${ARRIVE}`}>
          <ProblemList run={run} />
          <Failure sheet={sheet} />
          <div className="flex flex-wrap items-center justify-end gap-3">
            <From {...props} />
            <button
              className={`${PRIMARY} min-w-24`}
              disabled={phase.kind === "starting"}
              type="submit"
            >
              {phase.kind === "starting" ? "Starting…" : "Install"}
            </button>
          </div>
          <OtherWay
            disabled={phase.kind === "starting"}
            label="or run this on the machine yourself"
            onChoose={() => {
              dispatch({ type: "way", value: "paste" });
            }}
          />
        </div>
      )}
    </Step>
  );
};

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
  const way = wayOf(sheet, installers);
  const installer = installerOf(sheet, installers);

  useEffect(() => {
    if (minted !== null) {
      copyRef.current?.scrollIntoView({ block: "nearest" });
    }
  }, [minted]);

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

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        handleSubmit();
      }}
    >
      <fieldset className="min-w-0" disabled={!editable(sheet)}>
        <MachineStep
          dispatch={dispatch}
          ids={ids}
          installer={installer}
          problems={problems}
          sheet={sheet}
          tried={tried}
          waiting={waiting}
          way={way}
        />
        <WhatStep dispatch={dispatch} sheet={sheet} />
      </fieldset>
      {way === "install" ? (
        <InstallStep
          dispatch={dispatch}
          installerId={`${base}-installer`}
          installers={installers}
          run={run}
          sheet={sheet}
        />
      ) : (
        <PasteStep
          copyRef={copyRef}
          dispatch={dispatch}
          enroll={enroll}
          installer={installer}
          run={run}
          sheet={sheet}
        />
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
