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
import { PILL } from "@/components/frame";
import { CloseIcon, PlusIcon } from "@/components/icons";
import { requestEnroll, withoutSpoke } from "@/lib/actions";
import { ADD_MACHINE, openDialog } from "@/lib/dialog";
import type { Machine } from "@/lib/machines";
import { AGENTS, APPS, TEMPLATES, templateOf, TOOLS } from "@/lib/recipe";
import type { Field, Problems } from "@/lib/recipe";
import { runOf, sheetReducer, startSheet } from "@/lib/sheet";
import type { Run, Sheet, SheetEvent, SshFields, Where } from "@/lib/sheet";
import { markSignedOut } from "@/lib/store";

const FIELD =
  "edge text-nav text-ink rounded-panel placeholder:text-muted caret-accent w-full px-3 py-2 font-mono [--fill:var(--surface)] aria-invalid:[--edge-bottom:var(--accent)] aria-invalid:[--edge-top:var(--accent)]";

const PRIMARY =
  "press bg-ink text-nav text-paper shrink-0 cursor-pointer rounded-full px-4 py-1.5 hover:opacity-80 disabled:cursor-default disabled:opacity-40";

const WHERE = [
  { label: "On the machine", value: "paste" },
  { label: "Over SSH", value: "ssh" },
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

interface ChipProps {
  name: string;
  on: boolean;
  onToggle: () => void;
  why: string;
}

const Chip = ({ name, on, onToggle, why }: ChipProps) => (
  <button
    aria-pressed={on}
    className="press edge rounded-panel hover:text-ink aria-pressed:text-ink text-soft flex cursor-pointer flex-col items-start gap-0.5 px-3 py-2 text-left [--fill:var(--surface)] aria-pressed:[--edge-bottom:var(--accent)] aria-pressed:[--edge-top:var(--accent)] aria-pressed:[--fill:var(--hover)]"
    onClick={onToggle}
    type="button"
  >
    <span className="text-nav flex w-full items-center gap-2">
      {name}
      <span
        aria-hidden="true"
        className={`ml-auto size-[7px] rounded-full ${on ? "bg-accent" : "bg-rule"}`}
      />
    </span>
    <span className="text-muted text-xs">{why}</span>
  </button>
);

interface StepProps {
  dispatch: Dispatch<SheetEvent>;
  ids: Record<Field, string>;
  problems: Problems;
  sheet: Sheet;
  tried: boolean;
}

const WhereStep = ({
  dispatch,
  ids,
  problems,
  sheet,
  tried,
  waiting,
}: StepProps & { waiting: readonly string[] }) => {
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
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3">
              {SSH_FIELDS.map(({ field, label, placeholder, wide }) => (
                <div className={wide ? "col-span-2" : ""} key={field}>
                  <Input
                    id={ids[field]}
                    label={label}
                    onChange={(value) => {
                      dispatch({ type: "ssh", field, value });
                    }}
                    placeholder={placeholder}
                    problem={problems[field]}
                    shown={shown(sheet.ssh[field])}
                    value={sheet.ssh[field]}
                  />
                </div>
              ))}
            </div>
            <p className="text-nav text-soft">
              The command runs ssh from your computer. ssh asks for the password
              itself when the machine wants one, so this page never sees it. A
              machine on a private network works through a jump host or your own
              VPN.
            </p>
          </>
        )}
      </fieldset>
    </Step>
  );
};

interface ChipGroupProps<Id extends string> {
  items: readonly { id: Id; name: string; why: string }[];
  legend: string;
  on: readonly Id[];
  onToggle: (id: Id) => void;
}

const ChipGroup = <Id extends string>({
  items,
  legend,
  on,
  onToggle,
}: ChipGroupProps<Id>) => {
  const pressed = new Set(on);

  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="text-nav text-soft mb-2">{legend}</legend>
      <div className="grid grid-cols-2 gap-2">
        {items.map(({ id, name, why }) => (
          <Chip
            key={id}
            name={name}
            on={pressed.has(id)}
            onToggle={() => {
              onToggle(id);
            }}
            why={why}
          />
        ))}
      </div>
    </fieldset>
  );
};

const TemplatePicker = ({
  dispatch,
  sheet,
}: Pick<StepProps, "dispatch" | "sheet">) => {
  const current = templateOf(sheet);

  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="text-nav text-soft mb-2">Start from</legend>
      <div className="bg-wash text-nav inline-flex self-start rounded-full p-0.5">
        {TEMPLATES.map(({ id, name }) => (
          <label
            className="text-soft has-checked:bg-surface has-checked:text-ink hover:text-ink cursor-pointer rounded-full px-3 py-1.5 transition-[color] duration-100 has-checked:shadow-(--shadow-icon) has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-(--focus)"
            key={id}
          >
            <input
              checked={current?.id === id}
              className="sr-only"
              name="template"
              onChange={() => {
                dispatch({ id, type: "template" });
              }}
              type="radio"
              value={id}
            />
            {name}
          </label>
        ))}
      </div>
      <p aria-live="polite" className="text-nav text-soft">
        {current === null
          ? "Custom. Your own choices below; a template starts them over."
          : current.why}
      </p>
    </fieldset>
  );
};

const WhatStep = ({
  dispatch,
  sheet,
}: Pick<StepProps, "dispatch" | "sheet">) => (
  <Step number="02" title="What">
    <TemplatePicker dispatch={dispatch} sheet={sheet} />
    <ChipGroup
      items={AGENTS}
      legend="Agents"
      on={sheet.agents}
      onToggle={(id) => {
        dispatch({ id, type: "agent" });
      }}
    />
    <ChipGroup
      items={APPS}
      legend="Apps"
      on={sheet.apps}
      onToggle={(id) => {
        dispatch({ id, type: "app" });
      }}
    />
    <ChipGroup
      items={TOOLS}
      legend="Tools"
      on={sheet.tools}
      onToggle={(id) => {
        dispatch({ id, type: "tool" });
      }}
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

const RunStep = ({ copyRef, enroll, run, sheet }: RunStepProps) => (
  <Step number="03" title="Run">
    {run.kind === "fix" ? (
      <ul className="text-nav text-soft flex flex-col gap-1">
        {Object.values(run.problems).map((problem) => (
          <li key={problem}>{problem}</li>
        ))}
      </ul>
    ) : null}
    {run.kind === "ready" ? (
      <div>
        <p aria-live="polite" className="text-nav text-soft">
          {leadOf(sheet, run)}
        </p>
        <Command copyRef={copyRef} selected={0} texts={[run.command]} />
      </div>
    ) : null}
    {sheet.failure === null ? null : (
      <p aria-live="polite" className="text-nav text-ink" role="alert">
        {sheet.failure}
      </p>
    )}
    <div className="flex items-center justify-end gap-3">
      {enroll && run.kind !== "ready" ? (
        <p className="text-nav text-muted mr-auto">
          The command holds a code that works once, for ten minutes.
        </p>
      ) : null}
      <button className={PRIMARY} disabled={sheet.minting} type="submit">
        {run.kind === "ready" ? "Copy command" : null}
        {run.kind !== "ready" && sheet.minting ? "Making…" : null}
        {run.kind !== "ready" && !sheet.minting ? "Make a command" : null}
      </button>
    </div>
  </Step>
);

const FIELDS = [
  "name",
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

  const [sheet, dispatch] = useReducer(
    sheetReducer,
    waiting[0] ?? "",
    startSheet
  );

  const [tried, setTried] = useState(false);
  const run = runOf(sheet, hubKey, enroll);
  const problems = run.kind === "fix" ? run.problems : {};

  useEffect(() => {
    if (sheet.minted !== null) {
      copyRef.current?.scrollIntoView({ block: "nearest" });
    }
  }, [sheet.minted]);

  const expire = useCallback((code: string) => {
    dispatch({ code, type: "expired" });
  }, []);

  const ids = {
    hub: `${base}-hub`,
    host: `${base}-host`,
    identity: `${base}-identity`,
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

  const handleSubmit = () => {
    if (run.kind === "fix") {
      setTried(true);
      const first = FIELDS.find((field) => problems[field] !== undefined);

      if (first !== undefined) {
        document
          .querySelector<HTMLInputElement>(`#${CSS.escape(ids[first])}`)
          ?.focus();
      }
    } else if (run.kind === "ready") {
      copyRef.current?.click();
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
      <WhereStep
        dispatch={dispatch}
        ids={ids}
        problems={problems}
        sheet={sheet}
        tried={tried}
        waiting={waiting}
      />
      <WhatStep dispatch={dispatch} sheet={sheet} />
      <RunStep copyRef={copyRef} enroll={enroll} run={run} sheet={sheet} />
      {sheet.minted === null ? null : (
        <Expiry
          code={sheet.minted.code}
          expiresAt={sheet.minted.expiresAt}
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
        Add a machine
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
