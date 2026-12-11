"use client";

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
import { CardFoot, Choice, PILL, PRIMARY } from "@/components/frame";
import { CloseIcon, PlusIcon } from "@/components/icons";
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
  editable,
  failureOf,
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

const FIELD =
  "edge text-nav text-ink rounded-panel placeholder:text-muted caret-accent w-full px-3 py-2 font-mono [--fill:var(--surface)] aria-invalid:[--edge-bottom:var(--accent)] aria-invalid:[--edge-top:var(--accent)]";

const QUIET_BUTTON =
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

const WAYS = [
  { key: "paste", label: "Run a command" },
  { key: "install", label: "Install over ssh" },
] as const satisfies readonly { key: Way; label: string }[];

interface StepFrameProps extends PropsWithChildren {
  aside?: ReactNode;
  number: string;
  title: string;
}

const Step = ({ aside, children, number, title }: StepFrameProps) => (
  <section className="border-rule-half border-t">
    <div className="flex flex-col gap-4 px-5 py-5">
      <div className="flex min-h-7 items-center justify-between gap-3">
        <h3 className="text-heading flex items-baseline gap-3">
          <span className="text-muted font-mono text-xs">{number}</span>
          {title}
        </h3>
        {aside}
      </div>
      {children}
    </div>
  </section>
);

const Foot = ({ children, note }: PropsWithChildren<{ note: ReactNode }>) => (
  <div className="bg-surface shrink-0">
    <CardFoot note={note} sheet>
      {children}
    </CardFoot>
  </div>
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
    <Step
      aside={
        installer === "" ? null : (
          <Choice
            className="text-nav"
            label="How it gets devbox"
            onChoose={(value) => {
              dispatch({ type: "way", value });
            }}
            options={WAYS}
            value={way}
          />
        )
      }
      number="01"
      title="Machine"
    >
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
  fleet,
  sheet,
}: Pick<StepProps, "dispatch" | "sheet"> & { fleet: readonly SkillRef[] }) => {
  const usual = sameSpec(sheet, DEFAULTS);

  return (
    <Step
      aside={
        usual ? null : (
          <button
            className={`${QUIET_BUTTON} ${ARRIVE}`}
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
        fleet={fleet}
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

const watchLine = (sheet: Sheet) => {
  const { phase } = sheet;

  if (phase.kind === "arrived") {
    return `${phase.name} reports to this hub.`;
  }

  if (phase.kind !== "watching") {
    return `Copy it, and this page watches for ${sheet.name.trim()}.`;
  }

  const { name, report } = phase.watch;

  return report === "old"
    ? `A machine named ${name} already reports to this hub, so this page cannot tell its next report from the last.`
    : `Waiting for ${name} to report to this hub…`;
};

const Watching = ({ run, sheet }: { run: Run; sheet: Sheet }) => {
  const { phase } = sheet;
  const line = watchLine(sheet);
  const expiresAt = run.kind === "ready" ? run.expiresAt : null;

  const pulsing = phase.kind === "watching" && phase.watch.report === "none";

  return (
    <div className="text-nav flex min-h-[1lh] items-baseline gap-3">
      <output
        aria-live="polite"
        className={`flex min-w-0 items-baseline gap-2 ${phase.kind === "watching" || phase.kind === "arrived" ? "text-ink" : "text-soft"}`}
      >
        {pulsing ? (
          <span
            aria-hidden="true"
            className="bg-accent size-1.5 shrink-0 -translate-y-px self-center rounded-full motion-safe:animate-pulse"
          />
        ) : null}
        <span className={ARRIVE} key={line}>
          {line}
        </span>
      </output>
      {expiresAt === null || phase.kind === "arrived" ? null : (
        <p className="text-muted ml-auto shrink-0">
          Its code works for <Countdown expiresAt={expiresAt} /> more.
        </p>
      )}
    </div>
  );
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

const leadsTo = ({ phase }: Sheet) => {
  if (phase.kind === "arrived") {
    return phase.name;
  }

  return phase.kind === "watching" && phase.watch.report === "old"
    ? phase.watch.name
    : null;
};

export interface PasteFootProps {
  enroll: boolean;
  run: Run;
  sheet: Sheet;
}

/** The button that makes or copies the command, until the sheet leads to a machine instead. */
export const PasteFoot = ({ enroll, run, sheet }: PasteFootProps) => {
  const { phase } = sheet;

  return leadsTo(sheet) === null ? (
    <Foot
      note={
        enroll && run.kind !== "ready" && phase.kind !== "expired" ? (
          <p>The command holds a code that works once, for ten minutes.</p>
        ) : undefined
      }
    >
      <button
        className={`${PRIMARY} min-w-34`}
        disabled={phase.kind === "minting"}
        type="submit"
      >
        {buttonOf(sheet, run)}
      </button>
    </Foot>
  ) : null;
};

export interface PasteStepProps {
  copyRef: Ref<HTMLButtonElement>;
  dispatch: Dispatch<SheetEvent>;
  /** Whether one of your machines could install it over ssh instead. */
  choosable: boolean;
  run: Run;
  sheet: Sheet;
}

/** The command to paste on the new machine, and, once copied, whether the machine reported. */
export const PasteStep = ({
  choosable,
  copyRef,
  dispatch,
  run,
  sheet,
}: PasteStepProps) => {
  const { phase } = sheet;
  const arrived = phase.kind === "arrived";
  const to = leadsTo(sheet);
  const shows = run.kind === "ready" && !arrived;

  return (
    <Step number="03" title="Run it there">
      <div className={`flex flex-col gap-4 empty:hidden ${ARRIVE}`}>
        {choosable ? null : (
          <p className="text-nav text-soft">
            This works on any machine, and needs nothing there but a shell.
          </p>
        )}
        <ProblemList run={run} />
        {shows || arrived ? (
          <div className={`flex flex-col gap-3 ${ARRIVE}`}>
            {shows ? (
              <div>
                <p className="text-nav text-soft">
                  {`Run this on ${sheet.name.trim()}.`}
                </p>
                <Command copyRef={copyRef} selected={0} texts={[run.command]} />
              </div>
            ) : null}
            <Watching run={run} sheet={sheet} />
          </div>
        ) : null}
        <Expired phase={phase} />
        <Failure sheet={sheet} />
        {to === null ? null : (
          <NextSteps again="Add another machine" dispatch={dispatch} to={to} />
        )}
      </div>
    </Step>
  );
};

interface InstallStepProps {
  dispatch: Dispatch<SheetEvent>;
  installers: readonly string[];
  run: Run;
  sheet: Sheet;
}

const From = ({
  dispatch,
  installers,
  sheet,
}: Omit<InstallStepProps, "run">) => (
  <div className="text-nav text-soft flex min-w-0 items-center gap-2">
    <Select
      className="edge text-ink press inline-flex h-7 max-w-full min-w-0 items-center gap-1.5 rounded-full pr-2.5 pl-3 [--fill:var(--surface)] not-data-disabled:cursor-pointer not-data-disabled:hover:[--fill:var(--hover)] data-open:[--fill:var(--hover)]"
      disabled={installers.length < 2 || !editable(sheet)}
      label="From"
      labelShown
      onChoose={(value) => {
        dispatch({ type: "installer", value });
      }}
      options={installers.map((name) => ({ label: name, value: name }))}
      value={installerOf(sheet, installers)}
    />
  </div>
);

/** The button that starts the install, and which machine runs it, until the install starts. */
export const InstallFoot = (props: Omit<InstallStepProps, "run">) => {
  const { phase } = props.sheet;

  return hasProgress(phase) ? null : (
    <Foot note={<From {...props} />}>
      <button
        className={`${PRIMARY} min-w-24`}
        disabled={phase.kind === "starting"}
        type="submit"
      >
        {phase.kind === "starting" ? "Starting…" : "Install"}
      </button>
    </Foot>
  );
};

const InstallStep = (props: InstallStepProps) => {
  const { dispatch, run, sheet } = props;
  const { phase } = sheet;

  if (hasProgress(phase)) {
    return (
      <Step number="03" title="Install">
        <InstallProgress dispatch={dispatch} phase={phase} />
      </Step>
    );
  }

  return (
    <Step number="03" title="Install">
      <div className={`flex flex-col gap-4 empty:hidden ${ARRIVE}`}>
        <ProblemList run={run} />
        <Failure sheet={sheet} />
      </div>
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

const NEWS: ReadonlySet<Phase["kind"]> = new Set([
  "arrived",
  "installing",
  "minted",
  "watching",
]);

const newsOf = (sheet: Sheet) =>
  failureOf(sheet) ?? (NEWS.has(sheet.phase.kind) ? sheet.phase.kind : null);

const SheetForm = ({ enroll, hubKey, machines }: SheetFormProps) => {
  const base = useId();
  const copyRef = useRef<HTMLButtonElement | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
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

  const news = newsOf(sheet);

  useEffect(() => {
    const steps = scroller.current;

    if (news !== null && steps !== null) {
      steps.scrollTo({ top: steps.scrollHeight });
    }
  }, [news]);

  useEffect(() => {
    dispatch({ machines, type: "listed" });
  }, [machines]);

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
      className="flex min-h-0 flex-1 flex-col"
      onSubmit={(event) => {
        event.preventDefault();
        handleSubmit();
      }}
    >
      <div
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain"
        ref={scroller}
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
          <WhatStep
            dispatch={dispatch}
            fleet={fleetSkills(machines)}
            sheet={sheet}
          />
        </fieldset>
        {way === "install" ? (
          <InstallStep
            dispatch={dispatch}
            installers={installers}
            run={run}
            sheet={sheet}
          />
        ) : (
          <PasteStep
            choosable={installers.length > 0}
            copyRef={watchCopy}
            dispatch={dispatch}
            run={run}
            sheet={sheet}
          />
        )}
      </div>
      {way === "install" ? (
        <InstallFoot
          dispatch={dispatch}
          installers={installers}
          sheet={sheet}
        />
      ) : (
        <PasteFoot enroll={enroll} run={run} sheet={sheet} />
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

interface AddMachineTriggerProps extends AddMachineProps {
  /** Whether the page shows the button that opens the sheet. The sheet stays either way. */
  trigger?: boolean;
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

export const AddMachine = ({
  trigger = true,
  ...props
}: AddMachineTriggerProps) => {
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
      {trigger ? (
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
      ) : null}
      <dialog
        aria-labelledby={titleId}
        className="sheet bg-surface text-ink rounded-panel font-sans"
        id={ADD_MACHINE}
        ref={dialog}
      >
        <div className="flex h-full flex-col">
          <div className="flex shrink-0 items-center justify-between px-5 pt-5 pb-4">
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
        </div>
      </dialog>
    </>
  );
};
