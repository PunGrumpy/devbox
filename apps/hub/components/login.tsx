"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { ReactNode } from "react";

import { useFocusBack } from "@/components/actions";
import { Command } from "@/components/command";
import { PRIMARY } from "@/components/frame";
import { Wordmark } from "@/components/sidebar";
import { HubSkeleton } from "@/components/skeleton";
import { UnwrittenSecrets } from "@/components/unwritten";
import {
  describeGitHubError,
  githubCallbackUrl,
  githubSettings,
  githubSettingsText,
  requestGitHubSignIn,
  requestSignInWay,
} from "@/lib/auth";
import type { SignInWay } from "@/lib/auth";
import { subscribe } from "@/lib/store";

const LEAVE_MS = 10_000;

type FormState =
  | { readonly phase: "idle" }
  | { readonly phase: "submitting" }
  | { readonly message: string; readonly phase: "error" };

const Alert = ({ message }: { readonly message: string }) => (
  <p aria-live="polite" className="text-fg text-sm" role="alert">
    {message}
  </p>
);

const takeGitHubError = () => {
  const url = new URL(window.location.href);
  const message = describeGitHubError(url.searchParams.get("error"));

  if (message !== null) {
    url.searchParams.delete("error");
    url.searchParams.delete("error_description");
    window.history.replaceState(window.history.state, "", url);
  }

  return message;
};

const GitHubForm = ({ refused }: { readonly refused: string | null }) => {
  const [form, setForm] = useState<FormState>(
    refused === null ? { phase: "idle" } : { message: refused, phase: "error" }
  );

  const button = useRef<HTMLButtonElement>(null);

  useFocusBack(button, form.phase === "submitting");

  const handleSignIn = async () => {
    setForm({ phase: "submitting" });

    const started = await requestGitHubSignIn();

    if (started.ok) {
      window.location.assign(started.url);
      setTimeout(() => {
        setForm({ phase: "idle" });
      }, LEAVE_MS);

      return;
    }

    setForm({ message: started.message, phase: "error" });
  };

  return (
    <div className="mt-6 flex flex-col gap-4">
      <p className="text-muted text-sm leading-normal">
        Sign in to reach your machines, and the agents, apps and runs on each.
      </p>
      {form.phase === "error" ? <Alert message={form.message} /> : null}
      <div className="flex">
        <button
          className={PRIMARY}
          disabled={form.phase === "submitting"}
          onClick={() => {
            void handleSignIn();
          }}
          ref={button}
          type="button"
        >
          {form.phase === "submitting" ? "Signing in…" : "Sign in with GitHub"}
        </button>
      </div>
    </div>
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
            one as a secret of the Worker.
          </>
        }
      />
    </ol>
  </div>
);

interface Asked {
  readonly refused: string | null;
  readonly way: SignInWay;
}

const ASKING: Asked = { refused: null, way: { signIn: "loading" } };

/** How this hub signs the page in, asked once, and why GitHub sent the browser back, if it did. */
export const useSignInWay = () => {
  const [asked, setAsked] = useState<Asked>(ASKING);

  useEffect(() => {
    let current = true;

    const ask = async () => {
      const way = await requestSignInWay();

      if (current) {
        setAsked({ refused: takeGitHubError(), way });
      }
    };

    void ask();

    return () => {
      current = false;
    };
  }, []);

  return asked;
};

interface SignInProps {
  /** The page's own address, which the setup steps build the callback URL and HUB_URL from. */
  readonly origin: string;
  readonly refused: string | null;
  readonly way: Exclude<SignInWay, { readonly signIn: "loading" }>;
}

/** What the gate shows under the hub's logo for each way the hub signs in. */
export const SignIn = ({ origin, refused, way }: SignInProps) => {
  switch (way.signIn) {
    case "ready": {
      return <GitHubForm refused={refused} />;
    }

    case "not-set-up": {
      return <NotSetUp origin={origin} />;
    }

    default: {
      return way satisfies never;
    }
  }
};

const getOrigin = () => window.location.origin;
const getServerOrigin = () => "";

export const LoginGate = () => {
  const { refused, way } = useSignInWay();
  const origin = useSyncExternalStore(subscribe, getOrigin, getServerOrigin);

  if (way.signIn === "loading") {
    return <HubSkeleton />;
  }

  return (
    <main
      className={`mx-auto flex min-h-dvh flex-col justify-center px-6 py-16 ${way.signIn === "not-set-up" ? "max-w-[34rem]" : "max-w-[26rem]"}`}
    >
      <Wordmark />
      <div className="mt-6 flex flex-col gap-2 empty:hidden">
        <UnwrittenSecrets signedOut />
      </div>
      <SignIn origin={origin} refused={refused} way={way} />
    </main>
  );
};
