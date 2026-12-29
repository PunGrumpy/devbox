"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import type { ReactNode } from "react";

import { Command } from "@/components/command";
import { DocsLink } from "@/components/docs-link";
import { FIELD } from "@/components/form";
import { ACTION, BusyLabel, PRIMARY, QUIET_LINK } from "@/components/frame";
import { Gate, GateWords, useGitHub } from "@/components/gate";
import { useOrigin } from "@/components/origin";
import { HubSkeleton } from "@/components/skeleton";
import { UnwrittenSecrets } from "@/components/unwritten";
import { MAX_NOTE, requestJoining } from "@/lib/access";
import { askOnce } from "@/lib/ask-once";
import {
  describeGitHubError,
  githubCallbackUrl,
  githubSettings,
  githubSettingsText,
  isNotAllowed,
  readSignInWay,
  requestSignInWay,
  takeGitHubError,
} from "@/lib/auth";
import type { Guest, SignInWay } from "@/lib/auth";
import { STORE_KEY_COMMAND } from "@/lib/notice-places";
import { catchFocus } from "@/lib/page-focus";
import { refreshAfterChange } from "@/lib/store";
import { HUB_KEY_COMMAND } from "@/lib/worker-secrets";

const GitHubForm = ({ refused }: { readonly refused: string | null }) => {
  const { going, problem, start } = useGitHub(describeGitHubError(refused));

  return (
    <GateWords
      acts={
        <button
          className={PRIMARY}
          disabled={going}
          onClick={() => {
            void start(isNotAllowed(refused) ? { pick: { login: null } } : {});
          }}
          type="button"
        >
          {going ? "Signing in…" : "Sign in with GitHub"}
        </button>
      }
      problem={problem}
    >
      <p>
        Sign in to reach your machines, and the agents, apps and runs on each.
      </p>
    </GateWords>
  );
};

interface OtherAccountProps {
  className: string;
  going: boolean;
  start: ReturnType<typeof useGitHub>["start"];
}

const OtherAccount = ({ className, going, start }: OtherAccountProps) => (
  <button
    className={className}
    disabled={going}
    onClick={() => {
      void start({ pick: { login: null }, signOut: true });
    }}
    type="button"
  >
    Use another account
  </button>
);

interface GuestProps {
  guest: Guest;
  onAgain: () => Promise<void>;
}

const AskToJoin = ({ guest: { login }, onAgain }: GuestProps) => {
  const id = useId();
  const { going, problem, start } = useGitHub();
  const [note, setNote] = useState("");
  const [phase, setPhase] = useState<"idle" | "sending">("idle");
  const sending = phase === "sending";
  const [refusal, setRefusal] = useState<string | null>(null);

  const ask = async () => {
    setPhase("sending");
    setRefusal(null);
    const outcome = await requestJoining(note);

    if (!outcome.ok) {
      setRefusal(outcome.message);
    }

    await onAgain();
    setPhase("idle");
  };

  return (
    <GateWords problem={refusal ?? problem} title="Ask to join this hub">
      <p>
        You are signed in as {login}. An owner reads your note and lets you in,
        or says no. You can ask once.
      </p>
      <form
        className="mt-2 flex flex-col gap-2"
        onSubmit={(event) => {
          event.preventDefault();

          if (!sending) {
            void ask();
          }
        }}
      >
        <label htmlFor={id}>Note to the owner, if you like</label>
        <input
          autoComplete="off"
          className={FIELD}
          dir="auto"
          id={id}
          maxLength={MAX_NOTE}
          onChange={({ target }) => {
            setNote(target.value);
          }}
          placeholder="Who you are, and why"
          readOnly={sending}
          value={note}
        />
        <div className="mt-2 flex flex-wrap items-center gap-4">
          <button
            aria-busy={sending}
            className={PRIMARY}
            disabled={sending || going}
            type="submit"
          >
            <BusyLabel busy={sending} idle="Ask to join" working="Asking…" />
          </button>
          <OtherAccount
            className={QUIET_LINK}
            going={going || sending}
            start={start}
          />
        </div>
      </form>
    </GateWords>
  );
};

type Answered = Exclude<Guest["request"], "open">;

const TITLE = {
  closed: ({ login }) => `${login} may not use this hub`,
  refused: () => "An owner said no",
  sent: () => "You asked to join",
} satisfies Record<Answered, (guest: Guest) => string>;

const SAYS = {
  closed: () =>
    "Ask an owner for an invite, and open its link in this browser.",
  refused: ({ login }) =>
    `${login} cannot ask again. You can still come in by an invite, if an owner sends you one.`,
  sent: ({ login }) =>
    `An owner has yet to answer ${login}. Leave this page open, and it lets you in once they say yes. With no answer in 14 days, you can ask again.`,
} satisfies Record<Answered, (guest: Guest) => string>;

const GuestForm = ({ guest, onAgain }: GuestProps) => {
  const { going, leave, problem, start } = useGitHub();
  const [isOut, setIsOut] = useState(false);
  const { request } = guest;

  const signOut = async () => {
    setIsOut(await leave());
  };

  if (isOut) {
    return <GitHubForm refused={null} />;
  }

  if (request === "open") {
    return <AskToJoin guest={guest} onAgain={onAgain} />;
  }

  return (
    <GateWords
      acts={
        <>
          {request === "sent" ? null : (
            <OtherAccount className={PRIMARY} going={going} start={start} />
          )}
          <button
            className={ACTION}
            disabled={going}
            onClick={() => {
              void signOut();
            }}
            type="button"
          >
            Sign out
          </button>
        </>
      }
      problem={problem}
      title={TITLE[request](guest)}
    >
      <p aria-live="polite">{SAYS[request](guest)}</p>
    </GateWords>
  );
};

const Code = ({ children }: { readonly children: string }) => (
  <code className="text-fg font-mono text-sm whitespace-nowrap">
    {children}
  </code>
);

const SetUpStep = ({
  children,
  title,
}: {
  readonly children?: ReactNode;
  readonly title: ReactNode;
}) => (
  <li className="marker:text-muted pl-1">
    <p className="text-fg text-sm leading-normal">{title}</p>
    {children}
  </li>
);

const NotSetUp = ({ origin }: { readonly origin: string }) => (
  <div className="mt-6 flex flex-col gap-4">
    <h1 className="font-heading text-lg">GitHub sign-in is not set up</h1>
    <ol className="flex list-decimal flex-col gap-4 pl-4 text-sm">
      <SetUpStep title="Make a GitHub OAuth app with this callback URL.">
        <div className="mt-2">
          <Command text={githubCallbackUrl(origin)} />
        </div>
      </SetUpStep>
      <SetUpStep title="Give the hub these four settings.">
        <div className="mt-2">
          <Command text={githubSettingsText(origin)} />
        </div>
        <dl className="mt-3 flex flex-col gap-2 leading-normal">
          {githubSettings(origin).map(({ about, name }) => (
            <div key={name}>
              <dt className="text-fg font-mono text-sm">{name}</dt>
              <dd className="text-muted">{about}</dd>
            </div>
          ))}
        </dl>
        <p className="text-muted mt-2 leading-normal">
          <Code>gh api user --jq .id</Code> prints the id of the account gh is
          signed in as.
        </p>
      </SetUpStep>
      <SetUpStep
        title={
          <>
            On a hub machine, add them to <Code>~/.config/devbox/hub/env</Code>{" "}
            and restart <Code>devbox-hub.service</Code>. On Cloudflare, set each
            one with <Code>npx wrangler secret put NAME</Code>, in a checkout of
            your fork after <Code>npx wrangler login</Code>.
          </>
        }
      />
      <SetUpStep title="On Cloudflare, give the Worker its two keys too. No machine can join, and nothing is kept, without them.">
        <div className="mt-2 flex flex-col gap-2">
          <Command text={HUB_KEY_COMMAND} />
          <Command text={STORE_KEY_COMMAND} />
        </div>
      </SetUpStep>
    </ol>
    <p className="text-muted text-sm leading-normal">
      All set, and this page is still here? The hub’s log says which setting is
      wrong. <DocsLink to="hub.md#sign-in-with-github">Set up sign-in</DocsLink>
    </p>
  </div>
);

interface Asked {
  readonly refused: string | null;
  readonly way: SignInWay;
}

const ANSWER_POLL_MS = 15_000;

const ASKING: Asked = { refused: null, way: { signIn: "loading" } };

const guestIn = ({ way }: Asked) =>
  way.signIn === "ready" ? (way.guest ?? null) : null;

const useSignInWay = () => {
  const [asked, setAsked] = useState<Asked>(ASKING);
  const isShown = useRef(false);
  const request = guestIn(asked)?.request ?? null;

  const askAgain = useCallback(async () => {
    const way = await readSignInWay(askOnce);

    if (way === null || !isShown.current) {
      return;
    }

    if (way.signIn === "ready" && way.user !== null) {
      await refreshAfterChange();
    } else {
      setAsked({ way, refused: null });
    }
  }, []);

  useEffect(() => {
    isShown.current = true;

    const ask = async () => {
      const way = await requestSignInWay();

      if (isShown.current) {
        setAsked({ refused: takeGitHubError(), way });
      }
    };

    void ask();

    return () => {
      isShown.current = false;
    };
  }, []);

  useEffect(() => {
    const askWhenSeen = () => {
      if (request !== null && !document.hidden) {
        void askAgain();
      }
    };

    const poll = setInterval(() => {
      if (request === "sent") {
        askWhenSeen();
      }
    }, ANSWER_POLL_MS);

    document.addEventListener("visibilitychange", askWhenSeen);

    return () => {
      clearInterval(poll);
      document.removeEventListener("visibilitychange", askWhenSeen);
    };
  }, [askAgain, request]);

  return { ...asked, askAgain };
};

interface SignInProps {
  /** Asks the hub again how this browser stands, once a guest asked to join. */
  readonly onAgain: () => Promise<void>;
  /** The page's own address, which the setup steps build the callback URL and HUB_URL from. */
  readonly origin: string;
  /** What GitHub sent the browser back with, as `not_allowed`. */
  readonly refused: string | null;
  readonly way: Exclude<SignInWay, { readonly signIn: "loading" }>;
}

/** What the gate shows under the hub's logo for each way the hub signs in. */
export const SignIn = ({ onAgain, origin, refused, way }: SignInProps) => {
  switch (way.signIn) {
    case "ready": {
      return way.guest === null || way.guest === undefined ? (
        <GitHubForm refused={refused} />
      ) : (
        <GuestForm guest={way.guest} onAgain={onAgain} />
      );
    }

    case "not-set-up": {
      return <NotSetUp origin={origin} />;
    }

    default: {
      return way satisfies never;
    }
  }
};

export const LoginGate = () => {
  const { askAgain, refused, way } = useSignInWay();
  const origin = useOrigin();
  const words = useRef<HTMLDivElement>(null);
  const request = way.signIn === "ready" ? way.guest?.request : undefined;
  const requestBefore = useRef(request);

  useEffect(() => {
    if (
      requestBefore.current !== undefined &&
      request !== undefined &&
      requestBefore.current !== request
    ) {
      catchFocus(words.current?.querySelector("h1") ?? null);
    }

    requestBefore.current = request;
  }, [request]);

  if (way.signIn === "loading") {
    return <HubSkeleton />;
  }

  return (
    <Gate wide={way.signIn === "not-set-up"}>
      <div className="mt-6 flex flex-col gap-2 empty:hidden">
        <UnwrittenSecrets signedOut />
      </div>
      <div ref={words}>
        <SignIn
          onAgain={askAgain}
          origin={origin}
          refused={refused}
          way={way}
        />
      </div>
    </Gate>
  );
};
