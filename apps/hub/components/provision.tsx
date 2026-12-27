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
import type { Dispatch, RefObject } from "react";
import { flushSync } from "react-dom";

import { useFocusNext } from "@/components/actions";
import { BrandMark } from "@/components/brand";
import { Command } from "@/components/command";
import { CopyLabel, useCopied } from "@/components/copy";
import {
  ActionRow,
  ARRIVE,
  Countdown,
  Expiry,
  Input,
  Step,
} from "@/components/form";
import {
  ACTION,
  CARD,
  CardFoot,
  Choice,
  EmptyCard,
  PILL,
  PRIMARY,
  SMALL_ACTION,
} from "@/components/frame";
import { LinkOutIcon, Solid } from "@/components/icons";
import { useJoinCode } from "@/components/join-code";
import { RunMark } from "@/components/mark";
import { OpTicks } from "@/components/op-ticks";
import { PageLink } from "@/components/page-link";
import {
  applyCommand,
  DOTFILES,
  fileNameOf,
  problemsOf,
  PROVIDER_KINDS,
  providerFields,
  PROVIDERS,
  textOfFile,
} from "@/lib/blueprint";
import type { JoinedHub, ProviderKind } from "@/lib/blueprint";
import { HOSTED_BOX_IDS, HOSTED_BOXES } from "@/lib/hosted-boxes";
import type { HostedBoxId } from "@/lib/hosted-boxes";
import { DOCS } from "@/lib/integrations";
import type { Machine } from "@/lib/machines";
import {
  editable,
  provisionReducer,
  START,
  STEP_TITLES,
  SUMMARY,
  takenName,
} from "@/lib/provision";
import type { Phase, Provision, ProvisionEvent } from "@/lib/provision";
import { hrefOf, router } from "@/lib/route";

/** Where the form and the file it writes stand: side by side where there is room for both. */
export const TWO_COLUMNS =
  "grid grid-cols-1 items-start gap-8 @4xl:grid-cols-[minmax(0,1fr)_minmax(0,24rem)] @6xl:grid-cols-[minmax(0,1fr)_minmax(0,30rem)]";

const DocsLink = ({ href, label }: { href: string; label: string }) => (
  <a className={PILL} href={href} rel="noreferrer" target="_blank">
    {label}
    <LinkOutIcon />
  </a>
);

interface FormProps {
  dispatch: Dispatch<ProvisionEvent>;
  idOf: (place: string) => string;
  problems: ReadonlyMap<string, string>;
  state: Provision;
  tried: boolean;
}

const Providers = ({
  dispatch,
  provider,
}: {
  dispatch: Dispatch<ProvisionEvent>;
  provider: ProviderKind;
}) => (
  <SegmentedControl
    aria-label="Provider"
    className="grid grid-cols-3 gap-2"
    onValueChange={(next) => {
      const chosen = PROVIDER_KINDS.find((kind) => kind === next);

      if (chosen !== undefined) {
        dispatch({ type: "provider", value: chosen });
      }
    }}
    value={provider}
  >
    {PROVIDER_KINDS.map((kind) => {
      const { icon, name } = PROVIDERS[kind];

      return (
        <SegmentedControlItem
          className="edge rounded-panel text-muted hover:text-fg data-checked:text-fg flex min-w-0 cursor-pointer flex-col items-start gap-2 px-2 py-3 text-left text-sm transition-[color,background-color,border-color] duration-(--speed-quick) [--fill:var(--surface)] data-checked:[--edge-line:var(--muted)] data-checked:[--fill:var(--hover)] @sm:px-3"
          key={kind}
          value={kind}
        >
          <BrandMark
            brand={{ kind: null, mark: null, icon, name }}
            className="size-5"
            fallback="machines"
          />
          <span className="max-w-full truncate">{name}</span>
        </SegmentedControlItem>
      );
    })}
  </SegmentedControl>
);

const Commands = ({ commands }: { commands: readonly string[] }) => (
  <p className="text-muted -mt-2 text-xs leading-normal">
    To see what each takes, run{" "}
    {commands.map((command, index) => (
      <span key={command}>
        {index === 0 ? null : ", "}
        <code className="text-fg font-mono">{command}</code>
      </span>
    ))}
    .
  </p>
);

const Where = ({ dispatch, idOf, problems, state, tried }: FormProps) => {
  const { at, name, provider } = state.draft;
  const fields = providerFields(provider);

  return (
    <>
      <Providers dispatch={dispatch} provider={provider} />
      <Input
        id={idOf("name")}
        label="Name"
        onChange={(value) => {
          dispatch({ field: "name", type: "typed", value });
        }}
        placeholder="edge-7"
        problem={problems.get("name")}
        shown={tried || name.trim() !== ""}
        value={name}
      />
      <div
        className={`grid grid-cols-1 gap-x-3 gap-y-1 ${fields.length === 3 ? "@lg:grid-cols-3" : "@lg:grid-cols-2"}`}
      >
        {fields.map(({ key, label, placeholder }) => {
          const value = at[provider][key] ?? "";
          const place = `provider.${key}`;

          return (
            <Input
              id={idOf(place)}
              key={`${provider}.${key}`}
              label={label}
              onChange={(next) => {
                dispatch({ key, type: "at", value: next });
              }}
              placeholder={placeholder}
              problem={problems.get(place)}
              shown={tried || value.trim() !== ""}
              value={value}
            />
          );
        })}
      </div>
      <Commands commands={fields.map(({ from }) => from)} />
    </>
  );
};

const Who = ({ dispatch, idOf, problems, state, tried }: FormProps) => {
  const { draft, refusedKey } = state;

  return (
    <>
      <p className="text-muted -mt-2 text-sm">
        One user with sudo and no password. Password and root sign-in are off,
        so only these keys get in.
      </p>
      <Input
        id={idOf("user")}
        label="User"
        onChange={(value) => {
          dispatch({ field: "user", type: "typed", value });
        }}
        placeholder="dev"
        problem={problems.get("user")}
        shown={tried || draft.user.trim() !== ""}
        value={draft.user}
      />
      <Input
        id={idOf("sshKeys")}
        label="Public SSH keys, one on each line"
        lines={3}
        onChange={(value) => {
          dispatch({ field: "sshKeys", type: "typed", value });
        }}
        placeholder="ssh-ed25519 AAAA... dev@laptop"
        problem={
          refusedKey
            ? "That was a private key, so the page did not keep it. Paste the line in the .pub file."
            : problems.get("sshKeys")
        }
        shown={tried || refusedKey || draft.sshKeys.trim() !== ""}
        value={draft.sshKeys}
      />
    </>
  );
};

const Dotfiles = ({ dispatch, idOf, problems, state, tried }: FormProps) => {
  const { dotfiles, repo, run } = state.draft;

  return (
    <div className="flex flex-col gap-3">
      <span className="text-muted text-sm">Dotfiles</span>
      <div className="flex">
        <Choice
          className="text-sm"
          label="Dotfiles"
          onChoose={(value) => {
            dispatch({ type: "dotfiles", value });
          }}
          options={DOTFILES}
          value={dotfiles}
        />
      </div>
      {dotfiles === "none" ? null : (
        <div className={`flex flex-col gap-1 ${ARRIVE}`}>
          <Input
            id={idOf("dotfiles.repo")}
            label="Repo"
            onChange={(value) => {
              dispatch({ field: "repo", type: "typed", value });
            }}
            placeholder="https://github.com/example/dotfiles"
            problem={problems.get("dotfiles.repo")}
            shown={tried || repo.trim() !== ""}
            value={repo}
          />
          {dotfiles === "script" ? (
            <Input
              id={idOf("dotfiles.run")}
              label="Script in it to run"
              onChange={(value) => {
                dispatch({ field: "run", type: "typed", value });
              }}
              placeholder="install.sh"
              problem={problems.get("dotfiles.run")}
              shown={tried || run.trim() !== ""}
              value={run}
            />
          ) : null}
          <p className="text-muted text-xs leading-normal">
            {dotfiles === "script"
              ? "The first boot clones the repo to ~/.dotfiles and runs the script once, as your user. The repo must be public, and the script executable."
              : "The first boot installs chezmoi and runs chezmoi init --apply with the repo, once, as your user. The repo must be public."}
          </p>
        </div>
      )}
    </div>
  );
};

const Has = (props: FormProps) => {
  const { dispatch, idOf, problems, state, tried } = props;
  const { packages } = state.draft;

  return (
    <>
      <Input
        id={idOf("packages")}
        label="Packages, if any"
        onChange={(value) => {
          dispatch({ field: "packages", type: "typed", value });
        }}
        placeholder="ripgrep tmux"
        problem={problems.get("packages")}
        shown={tried || packages.trim() !== ""}
        value={packages}
      />
      <Dotfiles {...props} />
    </>
  );
};

const Ops = ({ dispatch, state }: Pick<FormProps, "dispatch" | "state">) => (
  <>
    <p className="text-muted -mt-2 text-sm">
      With none, the hub reads the machine and changes nothing as root.
    </p>
    <OpTicks
      onPress={(op) => {
        dispatch({ op, type: "op" });
      }}
      ops={state.draft.ops}
    />
  </>
);

const KEY_END = '": ';

const Json = ({ text }: { text: string }) => {
  let at = 0;

  return text
    .trimEnd()
    .split("\n")
    .map((line) => {
      const end = line.indexOf(KEY_END);
      const cut = end === -1 ? 0 : end + KEY_END.length;
      const start = at;
      at += line.length + 1;

      return (
        <span key={start}>
          <span className="text-muted">{line.slice(0, cut)}</span>
          {`${line.slice(cut)}\n`}
        </span>
      );
    });
};

interface FileProps {
  name: string;
  onWhole: () => boolean;
  text: string;
}

const saveFile = (name: string, text: string) => {
  const url = URL.createObjectURL(
    new Blob([text], { type: "application/json" })
  );

  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
};

const File = ({ name, onWhole, text }: FileProps) => {
  const { copied, copy } = useCopied(text);

  return (
    <section
      aria-label={`The blueprint, ${name}`}
      className={`${CARD} flex flex-col @4xl:sticky @4xl:top-6 @4xl:max-h-[calc(100dvh-5rem)]`}
    >
      <div className="border-line flex min-h-12 shrink-0 items-center gap-2 border-b py-2 pr-2 pl-4 text-sm">
        <Solid className="text-muted size-4 shrink-0" name="logs" />
        <span className="min-w-0 flex-1 truncate">{name}</span>
        <button
          className={SMALL_ACTION}
          onClick={() => {
            if (onWhole()) {
              void copy();
            }
          }}
          type="button"
        >
          <CopyLabel copied={copied}>Copy</CopyLabel>
        </button>
        <button
          className={SMALL_ACTION}
          onClick={() => {
            if (onWhole()) {
              saveFile(name, text);
            }
          }}
          type="button"
        >
          Save
        </button>
      </div>
      <pre className="min-h-0 flex-1 overflow-auto overscroll-x-contain p-4 font-mono text-xs leading-normal">
        <code>
          <Json text={text} />
        </code>
      </pre>
      <p className="border-line text-muted shrink-0 border-t px-4 py-3 text-xs leading-normal">
        It holds no secret, so it can sit in a repo.
      </p>
    </section>
  );
};

const HIDDEN = "•".repeat(24);

interface CodeProps {
  code: string;
  copyRef: RefObject<HTMLButtonElement | null>;
  name: string;
}

const Code = ({ code, copyRef, name }: CodeProps) => {
  const [shown, setShown] = useState(false);
  const { copied, copy } = useCopied(code);

  return (
    <div className="edge rounded-panel flex min-h-10 items-center gap-2 py-1 pr-2 pl-4">
      <span className="sr-only">{`One-time code for ${name}`}</span>
      <span
        aria-hidden={!shown}
        className="min-w-0 flex-1 truncate font-mono text-xs"
      >
        {shown ? code : HIDDEN}
      </span>
      <button
        aria-label={shown ? "Hide the code" : "Show the code"}
        className={`${SMALL_ACTION} shadow-none!`}
        onClick={() => {
          setShown(!shown);
        }}
        type="button"
      >
        {shown ? "Hide" : "Show"}
      </button>
      <button
        className={SMALL_ACTION}
        onClick={() => {
          void copy();
        }}
        ref={copyRef}
        type="button"
      >
        <CopyLabel copied={copied}>Copy code</CopyLabel>
      </button>
    </div>
  );
};

const codeNote = (phase: Phase) => {
  switch (phase.kind) {
    case "minted": {
      return (
        <>
          <Solid className="size-3.5 shrink-0" name="clock" />
          <span>
            One use · works for <Countdown expiresAt={phase.minted.expiresAt} />{" "}
            more
          </span>
        </>
      );
    }

    case "expired": {
      return (
        <span className="min-w-0 wrap-anywhere">
          {`The code expired. If ${phase.name} joined in time, it shows below once it connects.`}
        </span>
      );
    }

    case "arrived": {
      return null;
    }

    case "editing":
    case "minting": {
      return "The machine joins this hub with a code that works once, for ten minutes.";
    }

    default: {
      return phase satisfies never;
    }
  }
};

const codeButton = (phase: Phase) => {
  if (phase.kind === "minting") {
    return "Making…";
  }

  return phase.kind === "expired" ? "Make a new code" : "Make a code";
};

const Make = ({ file, phase }: { file: string; phase: Phase }) => {
  const copy = useRef<HTMLButtonElement>(null);
  const make = useRef<HTMLButtonElement>(null);

  useFocusNext(copy, phase.kind === "minting");
  useFocusNext(make, phase.kind === "minted");

  return (
    <>
      {phase.kind === "minted" ? (
        <div className={`flex flex-col gap-3 ${ARRIVE}`}>
          <Code
            code={phase.minted.code}
            copyRef={copy}
            key={phase.minted.code}
            name={phase.minted.name}
          />
          <p className="text-muted text-sm wrap-anywhere">
            {`Run this in the folder ${file} is in. It waits for the code: paste it and press Enter. It shows nothing as you paste.`}
          </p>
          <Command text={applyCommand(file)} />
          <p className="text-muted text-sm">
            Then it shows the plan, and asks before it makes anything.
          </p>
        </div>
      ) : null}
      {phase.kind === "editing" && phase.failure !== null ? (
        <p className={`text-fg text-sm ${ARRIVE}`} role="alert">
          {phase.failure}
        </p>
      ) : null}
      {phase.kind === "arrived" ? null : (
        <ActionRow note={codeNote(phase)}>
          {phase.kind === "minted" ? null : (
            <button
              aria-busy={phase.kind === "minting"}
              className={`${PRIMARY} min-w-28`}
              ref={make}
              type="submit"
            >
              {codeButton(phase)}
            </button>
          )}
        </ActionRow>
      )}
    </>
  );
};

const Arrival = ({ onAgain, phase }: { onAgain: () => void; phase: Phase }) => (
  <>
    <output aria-live="polite" className="block">
      {phase.kind === "minted" ? (
        <span className={`flex flex-col gap-1 text-sm ${ARRIVE}`}>
          <span className="flex items-start gap-2">
            <RunMark status="running" />
            <span className="min-w-0 wrap-anywhere">
              {`Waiting for ${phase.minted.name} to connect…`}
            </span>
          </span>
          <span className="text-muted">
            A provider takes a few minutes. Keep this open.
          </span>
        </span>
      ) : null}
      {phase.kind === "arrived" ? (
        <span className={`flex items-center gap-2 text-sm ${ARRIVE}`}>
          <Solid className="size-4 shrink-0" name="online" />
          <span className="min-w-0 wrap-anywhere">
            {`${phase.name} is connected. Its dotfiles may still be on their way.`}
          </span>
        </span>
      ) : null}
    </output>
    {phase.kind === "arrived" ? (
      <div className="flex items-center justify-end gap-3">
        <button className={ACTION} onClick={onAgain} type="button">
          Make another
        </button>
        <PageLink
          className={PRIMARY}
          href={hrefOf({ kind: "machine", name: phase.name, tab: "overview" })}
        >
          Open the machine
        </PageLink>
      </div>
    ) : null}
  </>
);

const placesOf = (provider: ProviderKind) => [
  "name",
  ...providerFields(provider).map(({ key }) => `provider.${key}`),
  "user",
  "sshKeys",
  "packages",
  "dotfiles.repo",
  "dotfiles.run",
];

interface WizardProps {
  hub: JoinedHub;
  machines: readonly Machine[];
}

const problemsNow = (
  { draft, phase }: Provision,
  { hub, machines }: WizardProps
) => {
  const problems = new Map(problemsOf(draft, hub));

  const taken =
    phase.kind === "editing" && !problems.has("name")
      ? takenName(machines, draft.name)
      : null;

  return taken === null ? problems : problems.set("name", taken);
};

const Wizard = ({ hub, machines }: WizardProps) => {
  const base = useId();
  const [state, dispatch] = useReducer(provisionReducer, START);
  const [tried, setTried] = useState(false);
  const mint = useJoinCode(dispatch, machines);
  const { draft, phase } = state;
  const problems = problemsNow(state, { hub, machines });
  const file = fileNameOf(draft);
  const { signIn } = PROVIDERS[draft.provider];

  useEffect(() => {
    dispatch({ machines, type: "listed" });
  }, [machines]);

  const expire = useCallback((code: string) => {
    dispatch({ code, type: "expired" });
  }, []);

  const idOf = (place: string) => `${base}-${place}`;

  const goTo = (place: string) => {
    document.querySelector<HTMLElement>(`#${CSS.escape(idOf(place))}`)?.focus();
  };

  const again = () => {
    flushSync(() => {
      dispatch({ type: "again" });
    });
    goTo("name");
  };

  const whole = () => {
    if (problems.size === 0) {
      return true;
    }

    setTried(true);
    const first = placesOf(draft.provider).find((place) => problems.has(place));

    if (first !== undefined) {
      goTo(first);
    }

    return false;
  };

  const form = { dispatch, idOf, problems, state, tried };

  const parts = [
    <Where {...form} key="where" />,
    <Who {...form} key="who" />,
    <Has {...form} key="has" />,
    <Ops dispatch={dispatch} key="ops" state={state} />,
  ];

  return (
    <form
      className={TWO_COLUMNS}
      onSubmit={(event) => {
        event.preventDefault();

        if ((phase.kind === "editing" || phase.kind === "expired") && whole()) {
          void mint(draft.name.trim());
        }
      }}
    >
      <fieldset className="@container min-w-0" disabled={!editable(state)}>
        <ol className="flex flex-col gap-8">
          {parts.map((part, index) => (
            <Step
              heading="h2"
              key={part.key}
              number={index + 1}
              title={STEP_TITLES[index] ?? ""}
            >
              {part}
            </Step>
          ))}
        </ol>
      </fieldset>
      <div className="min-w-0 @4xl:col-start-2 @4xl:row-span-2 @4xl:row-start-1 @4xl:h-full">
        <File name={file} onWhole={whole} text={textOfFile(draft, hub)} />
      </div>
      <ol className="flex min-w-0 flex-col gap-8" start={parts.length + 1}>
        <Step
          heading="h2"
          number={parts.length + 1}
          title={`Sign your shell in to ${PROVIDERS[draft.provider].name}`}
        >
          <p className="text-muted -mt-2 text-sm">
            {`Do this on your own computer, in the shell you make the machine from. ${signIn.note}`}
          </p>
          <Command text={signIn.command} />
        </Step>
        <Step heading="h2" number={parts.length + 2} title="Make the machine">
          <p className="text-muted -mt-2 text-sm wrap-anywhere">
            {`Save ${file} first. It takes devbox, and OpenTofu or Terraform, on your computer.`}
          </p>
          <Make file={file} phase={phase} />
        </Step>
        <Step
          heading="h2"
          number={parts.length + 3}
          title="It connects to this hub"
        >
          <Arrival onAgain={again} phase={phase} />
        </Step>
      </ol>
      {phase.kind === "minted" ? (
        <Expiry
          code={phase.minted.code}
          expiresAt={phase.minted.expiresAt}
          onExpired={expire}
        />
      ) : null}
    </form>
  );
};

const HostedBox = ({ id }: { id: HostedBoxId }) => {
  const { command, doc, icon, name, steps } = HOSTED_BOXES[id];

  return (
    <div className={`${CARD} max-w-(--measure)`}>
      <div className="flex flex-col gap-3 p-4">
        <p className="font-heading flex items-center gap-2 text-sm">
          <BrandMark
            brand={{ kind: null, mark: null, icon, name }}
            className="size-5"
            fallback="machines"
          />
          {name}
        </p>
        <p className="text-muted text-sm">{steps}</p>
        <Command text={command} />
      </div>
      <CardFoot note="It joins this hub once you add it as a machine you code on.">
        <DocsLink href={doc} label={`${name} docs`} />
      </CardFoot>
    </div>
  );
};

const MAKERS = [
  { key: "blueprint", label: "Your own account" },
  ...HOSTED_BOX_IDS.map((id) => ({ key: id, label: HOSTED_BOXES[id].name })),
] as const;

interface ProviderWayProps extends WizardProps {
  /** The hosted box to show, or null for the person's own account. */
  box: HostedBoxId | null;
  /** Why this hub can make no code for a new machine, or null when it can. */
  cannot: string | null;
}

/**
 * Making a machine: at a cloud provider from one file, with the steps that write it and the
 * commands that make the machine from it, or as a box someone else hosts.
 */
export const ProviderWay = ({
  box,
  cannot,
  hub,
  machines,
}: ProviderWayProps) => (
  <div className="@container flex flex-col gap-6">
    <div className="flex">
      <Choice
        className="text-sm"
        label="Who hosts it"
        onChoose={(maker) => {
          router.navigate(
            maker === "blueprint"
              ? { kind: "provision", way: "provider" }
              : { box: maker, kind: "provision", way: "provider" },
            { replace: true }
          );
        }}
        options={MAKERS}
        value={box ?? "blueprint"}
      />
    </div>
    <div className="flex flex-col gap-6" hidden={box !== null}>
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <p className="text-muted max-w-(--measure) min-w-0 flex-[1_1_20rem] text-sm">
          {SUMMARY}
        </p>
        <DocsLink href={`${DOCS}/provision.md`} label="Docs" />
      </div>
      {cannot === null ? (
        <Wizard hub={hub} machines={machines} />
      ) : (
        <EmptyCard>{cannot}</EmptyCard>
      )}
    </div>
    {box === null ? null : <HostedBox id={box} key={box} />}
  </div>
);
