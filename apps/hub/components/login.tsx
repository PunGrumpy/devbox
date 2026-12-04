"use client";

import { useEffect, useId, useRef, useState } from "react";

import { HubLogo } from "@/components/icons";
import {
  describeGitHubError,
  requestGitHubSignIn,
  requestLogin,
  requestSignInWay,
} from "@/lib/auth";
import type { SignInWay } from "@/lib/auth";
import { refresh } from "@/lib/store";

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

const TokenForm = () => {
  const inputId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState("");
  const [form, setForm] = useState<FormState>({ phase: "idle" });

  useEffect(() => {
    input.current?.focus();
  }, []);

  const handleSubmit = async () => {
    const trimmed = value.trim();

    if (trimmed === "") {
      input.current?.focus();

      return;
    }

    setForm({ phase: "submitting" });
    setValue("");

    const outcome = await requestLogin(trimmed);

    if (!outcome.ok) {
      setForm({ message: outcome.message, phase: "error" });
      input.current?.focus();

      return;
    }

    const next = await refresh();

    if (next.status === "signed-out") {
      setForm({
        message:
          "The hub did not keep the session. Check that cookies are enabled.",
        phase: "error",
      });
      input.current?.focus();
    }
  };

  const submitting = form.phase === "submitting";

  return (
    <form
      className="mt-6 flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        void handleSubmit();
      }}
    >
      <p className="text-nav text-soft">
        Print the token on the hub machine with{" "}
        <code className="text-ink font-mono text-[0.875em] whitespace-nowrap">
          devbox hub token
        </code>
        .
      </p>
      {form.phase === "error" ? <Alert message={form.message} /> : null}
      <label className="sr-only" htmlFor={inputId}>
        Hub token
      </label>
      <input
        autoComplete="off"
        className="edge text-nav text-ink placeholder:text-muted caret-accent rounded-panel w-full px-3 py-2 font-mono [--fill:var(--surface)]"
        id={inputId}
        onChange={(event) => {
          setValue(event.target.value);
        }}
        placeholder="Paste token"
        readOnly={submitting}
        ref={input}
        spellCheck={false}
        type="password"
        value={value}
      />
      <div className="flex justify-end">
        <button
          className={BUTTON}
          disabled={submitting || value.trim() === ""}
          type="submit"
        >
          {submitting ? "Signing in…" : "Sign in"}
        </button>
      </div>
    </form>
  );
};

interface Asked {
  readonly refused: string | null;
  readonly way: SignInWay;
}

/** How this hub signs the page in, asked once; null until it answers. */
export const useSignInWay = () => {
  const [asked, setAsked] = useState<Asked | null>(null);

  useEffect(() => {
    let current = true;

    const ask = async () => {
      const answered = await requestSignInWay();

      if (current) {
        setAsked({
          refused: takeGitHubError(),
          way: answered ?? { github: false, user: null },
        });
      }
    };

    void ask();

    return () => {
      current = false;
    };
  }, []);

  return asked;
};

const formFor = (asked: Asked | null) => {
  if (asked === null) {
    return null;
  }

  return asked.way.github ? (
    <GitHubForm refused={asked.refused} />
  ) : (
    <TokenForm />
  );
};

export const LoginGate = () => {
  const asked = useSignInWay();

  return (
    <main className="mx-auto flex min-h-dvh max-w-[26rem] flex-col justify-center px-6 py-16">
      <HubLogo className="size-12" />
      {formFor(asked)}
    </main>
  );
};
