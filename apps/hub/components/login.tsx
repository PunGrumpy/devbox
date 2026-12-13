"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import type { ReactNode } from "react";

import { Command } from "@/components/command";
import { HubLogo } from "@/components/icons";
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

type FormState =
  | { readonly phase: "idle" }
  | { readonly phase: "submitting" }
  | { readonly message: string; readonly phase: "error" };

const BUTTON =
  "bg-ink text-nav text-paper cursor-pointer rounded-full px-4 py-1.5 hover:opacity-80 disabled:cursor-default disabled:opacity-40 transition-[color,background-color,opacity] duration-(--speed-quick)";

const Alert = ({ message }: { readonly message: string }) => (
  <p aria-live="polite" className="text-nav text-ink" role="alert">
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

  const handleSignIn = async () => {
    setForm({ phase: "submitting" });

    const started = await requestGitHubSignIn();

    if (started.ok) {
      window.location.assign(started.url);

      return;
    }

    setForm({ message: started.message, phase: "error" });
  };

  return (
    <div className="mt-6 flex flex-col gap-4">
      <p className="text-nav text-soft">
        This hub lets in the GitHub accounts its owner named.
      </p>
      {form.phase === "error" ? <Alert message={form.message} /> : null}
      <div className="flex justify-end">
        <button
          className={BUTTON}
          disabled={form.phase === "submitting"}
          onClick={() => {
            void handleSignIn();
          }}
          type="button"
        >
          {form.phase === "submitting" ? "Signing in…" : "Sign in with GitHub"}
        </button>
      </div>
    </div>
  );
};

const Code = ({ children }: { readonly children: string }) => (
  <code className="text-ink font-mono text-[0.875em] whitespace-nowrap">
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
  <li className="marker:text-soft pl-1">
    <p className="text-nav text-ink leading-normal">{title}</p>
    {children}
  </li>
);

const NotSetUp = ({ origin }: { readonly origin: string }) => (
  <div className="mt-6 flex flex-col gap-4">
    <h1 className="text-heading">GitHub sign-in is not set up</h1>
    <p className="text-nav text-soft leading-normal">
      This hub signs in with GitHub only, and nobody can sign in until whoever
      runs it sets that up.
    </p>
    <ol className="text-nav flex list-decimal flex-col gap-5 pl-5">
      <SetUpStep title="Make a GitHub OAuth app with this callback URL.">
        <div className="-mx-1.25 -mt-2">
          <Command selected={0} texts={[githubCallbackUrl(origin)]} />
        </div>
      </SetUpStep>
      <SetUpStep title="Give the hub these four settings.">
        <div className="-mx-1.25 -mt-2">
          <Command selected={0} texts={[githubSettingsText(origin)]} />
        </div>
        <dl className="mt-3 flex flex-col gap-2 leading-normal">
          {githubSettings(origin).map(({ about, name }) => (
            <div key={name}>
              <dt className="text-ink font-mono text-[0.8125rem]">{name}</dt>
              <dd className="text-soft">{about}</dd>
            </div>
          ))}
        </dl>
        <p className="text-soft mt-2 leading-normal">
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

interface SignInProps extends Asked {
  /** The page's own address, which the setup steps build the callback URL and HUB_URL from. */
  readonly origin: string;
}

/** What the gate shows under the hub's logo for each way the hub signs in. */
export const SignIn = ({ origin, refused, way }: SignInProps) => {
  switch (way.signIn) {
    case "loading": {
      return null;
    }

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

  return (
    <main
      className={`mx-auto flex min-h-dvh flex-col justify-center px-6 py-16 ${way.signIn === "not-set-up" ? "max-w-[34rem]" : "max-w-[26rem]"}`}
    >
      <HubLogo className="size-12" />
      <SignIn origin={origin} refused={refused} way={way} />
    </main>
  );
};
