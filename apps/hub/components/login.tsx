"use client";

import { useEffect, useState } from "react";

import { HubLogo } from "@/components/icons";
import {
  describeGitHubError,
  requestGitHubSignIn,
  requestSignInWay,
} from "@/lib/auth";
import type { SignInWay } from "@/lib/auth";

type FormState =
  | { readonly phase: "idle" }
  | { readonly phase: "submitting" }
  | { readonly message: string; readonly phase: "error" };

const BUTTON =
  "bg-ink text-nav text-paper press cursor-pointer rounded-full px-4 py-1.5 hover:opacity-80 disabled:cursor-default disabled:opacity-40";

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

const NotSetUp = () => (
  <div className="mt-6 flex flex-col gap-4">
    <h1 className="text-heading">GitHub sign-in is not set up</h1>
    <p className="text-nav text-soft">
      This hub signs in with GitHub only, and nobody can sign in until it is set
      up.
    </p>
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

/** What the gate shows under the hub's logo for each way the hub signs in. */
export const SignIn = ({ refused, way }: Asked) => {
  switch (way.signIn) {
    case "loading": {
      return null;
    }

    case "ready": {
      return <GitHubForm refused={refused} />;
    }

    case "not-set-up": {
      return <NotSetUp />;
    }

    default: {
      return null;
    }
  }
};

export const LoginGate = () => {
  const { refused, way } = useSignInWay();

  return (
    <main className="mx-auto flex min-h-dvh max-w-[26rem] flex-col justify-center px-6 py-16">
      <HubLogo className="size-12" />
      <SignIn refused={refused} way={way} />
    </main>
  );
};
