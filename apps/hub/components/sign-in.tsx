"use client";

import {
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { RefObject } from "react";

import { Command } from "@/components/command";
import { CopyLabel, useCopied } from "@/components/copy";
import { Countdown, FIELD, Step } from "@/components/form";
import {
  ACTION,
  BusyLabel,
  PRIMARY,
  SMALL_ACTION,
  SMALL_QUIET,
} from "@/components/frame";
import { LinkOutIcon } from "@/components/icons";
import { Refusal, RunMark } from "@/components/mark";
import { signInCommand } from "@/lib/copy-ask";
import type { AccountDriver } from "@/lib/copy-ask";
import type { Account, Machine } from "@/lib/machines";
import { useMay } from "@/lib/my-role";
import { followFocus, giveFocusBack } from "@/lib/page-focus";
import { pastedCode } from "@/lib/sign-in-ask";
import {
  accountCalled,
  AGAIN,
  endedWords,
  hasSignedInSibling,
  isForCommand,
  signInDriver,
} from "@/lib/sign-ins";
import {
  getServerSigningIns,
  isDoneHere,
  isGoing,
  signingInStore,
  turnOf,
} from "@/lib/signing-in";
import type { Offer, SigningIns, Turn } from "@/lib/signing-in";

const AGENT = {
  claudeAgent: {
    name: "Claude Code",
    out: "claude.ai",
    site: "claude.ai",
  },
  codex: {
    name: "Codex",
    out: "chatgpt.com",
    site: "auth.openai.com",
  },
} satisfies Record<AccountDriver, { name: string; out: string; site: string }>;

/** The sign-in this page has open, and the accounts it saw signed in that no report names yet. */
export const useSigningIns = () =>
  useSyncExternalStore(
    signingInStore.subscribe,
    signingInStore.getState,
    getServerSigningIns
  );

/** Drops what this page saw by itself of each account that one of `machines` reports by now. */
export const useSettledSignIns = (machines: readonly Machine[]) => {
  useEffect(() => {
    for (const machine of machines) {
      signingInStore.settle(machine);
    }
  }, [machines]);
};

/**
 * Sends focus on once an account is signed in and its row closes with focus in it: to the button of
 * the next account in `ids` that waits, or of the first, or to `last` when none does.
 */
export const useNextSignIn = (
  list: RefObject<HTMLElement | null>,
  signingIns: SigningIns,
  ids: readonly string[],
  last?: RefObject<HTMLElement | null>
) => {
  const { open } = signingIns;
  const at = open === null ? null : `${open.who.machine}/${open.who.account}`;
  const before = useRef(at);

  useEffect(followFocus, []);

  useEffect(() => {
    const left = before.current;

    before.current = at;

    if (left === null || at !== null) {
      return;
    }

    const buttons = new Map(
      [
        ...(list.current?.querySelectorAll<HTMLElement>("[data-sign-in]") ??
          []),
      ].map((button) => [button.dataset.signIn, button])
    );

    const from = ids.indexOf(left) + 1;

    const next = [...ids.slice(from), ...ids.slice(0, from)].find((id) =>
      buttons.has(id)
    );

    giveFocusBack(buttons.get(next) ?? last?.current ?? null);
  }, [at, ids, last, list]);
};

/** What one account's row or card shows of its sign-in. */
export const useSignIn = (
  machine: Machine,
  account: Account,
  signingIns: SigningIns
) => {
  const may = useMay();
  const [isCommandOpen, setIsCommandOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const again = useRef<HTMLButtonElement>(null);
  const driver = may("sign-in") ? signInDriver(machine, account) : null;

  const turn =
    driver === null ? null : turnOf(signingIns, machine.name, account.id);

  const phase = turn?.phase ?? null;

  useEffect(() => {
    if (phase !== null) {
      giveFocusBack(again.current ?? button.current);
    }
  }, [phase]);

  return {
    again,
    button,
    driver,
    isCommandOpen,
    turn,
    command: signInCommand(account),
    hasSibling: hasSignedInSibling(machine, account, (id) =>
      isDoneHere(signingIns, machine.name, id)
    ),
    isHeldUp: turn === null && signingIns.open?.turn.phase === "checking",
    start: () => {
      if (driver !== null) {
        signingInStore.start({
          driver,
          account: account.id,
          machine: machine.name,
        });
      }
    },
    toggleCommand: () => {
      setIsCommandOpen(!isCommandOpen);
    },
  };
};

type SignIn = ReturnType<typeof useSignIn>;

interface PartProps {
  account: Account;
  machine: Machine;
  signIn: SignIn;
}

interface CommandButtonProps {
  called: string;
  isOpen: boolean;
  isShown: boolean;
  onPress: () => void;
}

const CommandButton = ({
  called,
  isOpen,
  isShown,
  onPress,
}: CommandButtonProps) =>
  isShown ? (
    <button
      aria-expanded={isOpen}
      aria-label={`Command for ${called}`}
      className={`${SMALL_QUIET} aria-expanded:text-fg`}
      onClick={onPress}
      type="button"
    >
      Command
    </button>
  ) : null;

/** The buttons of an account that waits: its command, and the one that opens its sign-in or takes it back. */
export const SignInActs = ({
  account: { id, name },
  machine,
  signIn: {
    button,
    command,
    driver,
    isCommandOpen,
    isHeldUp,
    start,
    toggleCommand,
    turn,
  },
}: PartProps) => {
  if (driver === null) {
    return null;
  }

  const isOff = isHeldUp || turn?.phase === "checking";
  const back = turn !== null && isGoing(turn) ? "Cancel" : "Close";
  const word = turn === null ? "Sign in" : back;
  const called = `${name} on ${machine.name}`;

  return (
    <span className="flex max-w-full shrink-0 flex-wrap items-center">
      <CommandButton
        called={called}
        isOpen={isCommandOpen}
        isShown={command !== null && turn?.phase !== "same"}
        onPress={toggleCommand}
      />
      <button
        aria-disabled={isOff}
        aria-expanded={turn !== null}
        aria-label={
          turn === null
            ? `Sign in to ${called}`
            : `${word} signing in to ${called}`
        }
        className={`${SMALL_ACTION} w-18`}
        data-sign-in={turn === null ? `${machine.name}/${id}` : undefined}
        onClick={() => {
          if (isOff) {
            return;
          }

          if (turn === null) {
            start();
          } else {
            signingInStore.takeBack();
          }
        }}
        ref={button}
        type="button"
      >
        {word}
      </button>
    </span>
  );
};

interface LinkProps {
  isAsking: boolean;
  isNext: boolean;
  offer: Offer | null;
  onOpen?: () => void;
  site: string;
}

const GETTING = "Getting the link…";

const PageButton = ({ isAsking, isNext, offer, onOpen, site }: LinkProps) => {
  const label = (
    <span className="inline-flex items-center gap-2">
      <BusyLabel busy={isAsking} idle={`Open ${site}`} working={GETTING} />
      <LinkOutIcon className="size-3.5 shrink-0" />
    </span>
  );

  const look = isNext ? PRIMARY : ACTION;

  return offer === null ? (
    <button aria-busy={isAsking} aria-disabled className={look} type="button">
      {label}
    </button>
  ) : (
    <a
      className={look}
      href={offer.link}
      onClick={onOpen}
      rel="noreferrer noopener"
      target="_blank"
    >
      {label}
    </a>
  );
};

const CopyButton = ({
  label,
  onPress,
  text,
}: {
  label: string;
  onPress?: () => void;
  text: string | null;
}) => {
  const { copied, copy } = useCopied(text ?? "");

  return (
    <button
      aria-disabled={text === null}
      className={ACTION}
      onClick={() => {
        if (text !== null) {
          void copy();
          onPress?.();
        }
      }}
      type="button"
    >
      <CopyLabel copied={copied}>{label}</CopyLabel>
    </button>
  );
};

const SignedInElsewhere = ({ out }: { out: string }) => (
  <p className="text-muted text-sm leading-normal">
    {`Your browser may still be signed in to the account before this one. Sign out at ${out} first, or open the link in a private window.`}
  </p>
);

const NOT_A_CODE =
  "That is not the whole code. Copy all of it, with the # in the middle.";

interface CodeFormProps {
  field: RefObject<HTMLInputElement | null>;
  isChecking: boolean;
  isNext: boolean;
  isReady: boolean;
  onEdit: () => void;
  trouble: string | null;
}

const CodeForm = ({
  field,
  isChecking,
  isNext,
  isReady,
  onEdit,
  trouble,
}: CodeFormProps) => {
  const id = useId();
  const [isWrong, setIsWrong] = useState(false);
  const problem = isWrong ? NOT_A_CODE : trouble;

  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault();

        if (!isReady) {
          return;
        }

        const code = pastedCode(field.current?.value ?? "");

        setIsWrong(code === null);

        if (code === null) {
          field.current?.focus();
        } else {
          signingInStore.send(code);
        }
      }}
    >
      <div className="flex flex-wrap items-center gap-2">
        <input
          aria-describedby={`${id}-note`}
          aria-invalid={isWrong}
          aria-label="The code"
          autoCapitalize="none"
          autoComplete="off"
          autoCorrect="off"
          className={`${FIELD} min-w-0 flex-[1_1_12rem]`}
          enterKeyHint="send"
          onChange={() => {
            setIsWrong(false);
            onEdit();
          }}
          placeholder="Paste the code"
          readOnly={!isReady}
          ref={field}
          spellCheck={false}
          type="text"
        />
        <button
          aria-busy={isChecking}
          aria-disabled={!isReady}
          className={isNext ? PRIMARY : ACTION}
          type="submit"
        >
          <BusyLabel
            busy={isChecking}
            idle="Send the code"
            working="Checking…"
          />
        </button>
      </div>
      <p
        className="text-fg min-h-4 text-xs leading-normal wrap-anywhere"
        id={`${id}-note`}
        role="alert"
      >
        {problem}
      </p>
    </form>
  );
};

interface StepsProps {
  driver: AccountDriver;
  hasSibling: boolean;
  isAsking: boolean;
  isChecking: boolean;
  offer: Offer | null;
  trouble: string | null;
}

const LinkSteps = ({
  driver,
  hasSibling,
  isAsking,
  isChecking,
  offer,
  trouble,
}: StepsProps) => {
  const { out, site } = AGENT[driver];
  const [hasLink, setHasLink] = useState(false);
  const field = useRef<HTMLInputElement>(null);

  const goOn = () => {
    setHasLink(true);
  };

  return (
    <>
      <Step number={1} title={`Open ${site} and agree`}>
        {hasSibling ? <SignedInElsewhere out={out} /> : null}
        <div className="flex flex-wrap items-center gap-2">
          <PageButton
            isAsking={isAsking}
            isNext={!hasLink}
            offer={offer}
            onOpen={() => {
              goOn();

              if (!matchMedia("(pointer: coarse)").matches) {
                field.current?.focus({ preventScroll: true });
              }
            }}
            site={site}
          />
          <CopyButton
            label="Copy the link"
            onPress={goOn}
            text={offer?.link ?? null}
          />
        </div>
      </Step>
      <Step number={2} title="Paste the code it gives you">
        <CodeForm
          field={field}
          isChecking={isChecking}
          isNext={hasLink}
          isReady={offer !== null && !isChecking}
          onEdit={goOn}
          trouble={trouble}
        />
      </Step>
    </>
  );
};

const NO_CODE = "····-·····";

const DeviceSteps = ({
  driver,
  hasSibling,
  isAsking,
  offer,
  trouble,
}: StepsProps) => {
  const { out, site } = AGENT[driver];
  const code = offer?.driver === "codex" ? offer.code : null;

  return (
    <>
      <Step number={1} title="Copy this code">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <code
            className={`font-mono text-2xl leading-9 select-all ${code === null ? "text-muted" : "text-fg"}`}
          >
            {code ?? NO_CODE}
          </code>
          <CopyButton label="Copy the code" text={code} />
        </div>
      </Step>
      <Step number={2} title={`Open ${site} and enter it`}>
        {hasSibling ? <SignedInElsewhere out={out} /> : null}
        <div className="flex">
          <PageButton isAsking={isAsking} isNext offer={offer} site={site} />
        </div>
        <p className="text-muted flex min-h-5 items-start gap-2 text-sm leading-normal">
          {offer === null ? null : <RunMark status="running" />}
          {trouble ?? "This page sees it by itself once you are signed in."}
        </p>
      </Step>
    </>
  );
};

const Steps = (props: StepsProps) => {
  const { driver, offer } = props;

  return (
    <div className="flex flex-col gap-4">
      <ol className="flex flex-col gap-4">
        {driver === "codex" ? (
          <DeviceSteps {...props} />
        ) : (
          <LinkSteps {...props} />
        )}
      </ol>
      <p className="text-muted min-h-4 text-xs">
        {offer === null ? null : (
          <>
            This sign-in ends in{" "}
            <Countdown expiresAt={new Date(offer.endsAt).toISOString()} />.
          </>
        )}
      </p>
    </div>
  );
};

interface AgainProps {
  buttonRef: RefObject<HTMLButtonElement | null>;
  onAgain: () => void;
}

interface EndedProps extends AgainProps {
  again: string | null;
  words: string;
}

const Ended = ({ again, buttonRef, onAgain, words }: EndedProps) => (
  <div className="flex flex-col items-start gap-3 text-sm leading-normal">
    <Refusal>{words}</Refusal>
    {again === null ? null : (
      <button
        className={PRIMARY}
        onClick={onAgain}
        ref={buttonRef}
        type="button"
      >
        {again}
      </button>
    )}
  </div>
);

interface SameProps extends AgainProps {
  called: string;
}

const Same = ({ buttonRef, called, onAgain }: SameProps) => (
  <div className="flex flex-col items-start gap-3 text-sm leading-normal">
    <Refusal>
      {`This is the same account as ${called}. Both use one login now, and share its limits.`}
    </Refusal>
    <div className="flex flex-wrap items-center gap-2">
      <button
        className={PRIMARY}
        onClick={onAgain}
        ref={buttonRef}
        type="button"
      >
        Sign in again
      </button>
      <button
        className={ACTION}
        onClick={() => {
          signingInStore.takeBack();
        }}
        type="button"
      >
        Keep it
      </button>
    </div>
  </div>
);

const said = (turn: Turn, machine: string) => {
  switch (turn.phase) {
    case "asking": {
      return `Asking ${machine} for a link`;
    }

    case "checking": {
      return "Checking the code";
    }

    case "waiting": {
      return "The link is ready";
    }

    case "failed":
    case "refused":
    case "same": {
      return "";
    }

    default: {
      return turn satisfies never;
    }
  }
};

const TurnBody = ({
  driver,
  machine,
  signIn: { again, hasSibling, start },
  turn,
}: Omit<PartProps, "account"> & { driver: AccountDriver; turn: Turn }) => {
  switch (turn.phase) {
    case "asking":
    case "checking":
    case "waiting": {
      return (
        <Steps
          driver={driver}
          hasSibling={hasSibling}
          isAsking={turn.phase === "asking"}
          isChecking={turn.phase === "checking"}
          offer={turn.phase === "asking" ? null : turn.offer}
          trouble={turn.phase === "asking" ? null : turn.trouble}
        />
      );
    }

    case "failed": {
      return (
        <Ended
          again={AGAIN[turn.why]}
          buttonRef={again}
          onAgain={start}
          words={endedWords(turn.why, {
            agent: AGENT[driver].name,
            machine: machine.name,
            site: AGENT[driver].site,
          })}
        />
      );
    }

    case "refused": {
      return (
        <Ended
          again="Try again"
          buttonRef={again}
          onAgain={start}
          words={turn.message}
        />
      );
    }

    case "same": {
      return (
        <Same
          buttonRef={again}
          called={accountCalled(machine, turn.same)}
          onAgain={start}
        />
      );
    }

    default: {
      return turn satisfies never;
    }
  }
};

const showsCommand = (turn: Turn | null, isOpen: boolean) => {
  switch (turn?.phase) {
    case "failed": {
      return isOpen || isForCommand(turn.why);
    }

    case "refused": {
      return true;
    }

    case "same": {
      return false;
    }

    case "asking":
    case "checking":
    case "waiting":
    case undefined: {
      return isOpen;
    }

    default: {
      return turn satisfies never;
    }
  }
};

/** What opens under an account: the steps of its sign-in, how that ended, and its command. */
export const SignInBody = ({ account, machine, signIn }: PartProps) => {
  const { command, driver, isCommandOpen, turn } = signIn;

  const isShown = driver === null || showsCommand(turn, isCommandOpen);

  return (
    <>
      {driver === null || turn === null ? null : (
        <div className="flex flex-col">
          <output className="sr-only">{said(turn, machine.name)}</output>
          <TurnBody
            driver={driver}
            machine={machine}
            signIn={signIn}
            turn={turn}
          />
        </div>
      )}
      {driver === null && command === null ? (
        <p className="text-muted text-xs">Sign in to it in T3 Code.</p>
      ) : null}
      {isShown && command !== null ? (
        <div className="flex flex-col gap-2">
          {driver === null ? null : (
            <p className="text-muted text-sm leading-normal">
              {`Run this in a terminal on ${machine.name}. The hub has no part in it.`}
            </p>
          )}
          <Command
            label={`Copy the command for ${account.name}`}
            text={command}
          />
        </div>
      ) : null}
    </>
  );
};
