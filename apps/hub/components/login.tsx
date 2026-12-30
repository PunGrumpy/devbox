"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";

import { FIELD } from "@/components/form";
import { ACTION, BusyLabel, PRIMARY, QUIET_LINK } from "@/components/frame";
import { Gate, GateWords, useGitHub } from "@/components/gate";
import { Help } from "@/components/help";
import { helpPart } from "@/components/help-part";
import { useOrigin } from "@/components/origin";
import { HubSkeleton } from "@/components/skeleton";
import { UnwrittenSecrets } from "@/components/unwritten";
import { MAX_NOTE, requestJoining } from "@/lib/access";
import { askOnce } from "@/lib/ask-once";
import {
  describeGitHubError,
  isNotAllowed,
  readSignInWay,
  requestSignInWay,
  takeGitHubError,
} from "@/lib/auth";
import type { Guest, SignInWay } from "@/lib/auth";
import { catchFocus } from "@/lib/page-focus";
import { refreshAfterChange } from "@/lib/store";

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
      const way = await requestSignInWay(askOnce);

      if (way.signIn === "not-set-up") {
        await helpPart.ask();
      }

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
      return <Help kind="not-set-up" origin={origin} />;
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
