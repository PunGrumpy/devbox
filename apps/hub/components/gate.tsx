"use client";

import { useRef, useState } from "react";
import type { PropsWithChildren, ReactNode } from "react";

import { useFocusBack } from "@/components/actions";
import { Wordmark } from "@/components/sidebar";
import { requestGitHubSignIn, requestLogout } from "@/lib/auth";
import { pickingAccount } from "@/lib/github-account";

const LEAVE_MS = 10_000;

/** The page of somebody who is not in the hub: its name, over what they can do about it. */
export const Gate = ({
  children,
  wide = false,
}: PropsWithChildren<{ wide?: boolean }>) => (
  <main
    className={`mx-auto flex min-h-dvh flex-col justify-center px-6 py-16 ${wide ? "max-w-[34rem]" : "max-w-[26rem]"}`}
  >
    <Wordmark />
    {children}
  </main>
);

interface GateWordsProps extends PropsWithChildren {
  /** The buttons, the one to press first in front. */
  acts?: ReactNode;
  /** Why the last press came to nothing. */
  problem?: string | null;
  title?: string;
}

/** What the gate says, and the buttons under it. */
export const GateWords = ({
  acts,
  children,
  problem = null,
  title,
}: GateWordsProps) => (
  <div className="mt-6 flex flex-col gap-4">
    <div className="flex flex-col gap-2">
      {title === undefined ? null : (
        <h1
          className="font-heading text-lg wrap-anywhere outline-none"
          tabIndex={-1}
        >
          {title}
        </h1>
      )}
      <div className="text-muted flex flex-col gap-2 text-sm leading-normal wrap-anywhere">
        {children}
      </div>
    </div>
    {problem === null ? null : (
      <p aria-live="polite" className="text-fg text-sm" role="alert">
        {problem}
      </p>
    )}
    {acts === undefined ? null : (
      <div className="flex flex-wrap gap-2">{acts}</div>
    )}
  </div>
);

type GoingState =
  | { readonly phase: "idle" }
  | { readonly phase: "going" }
  | { readonly message: string; readonly phase: "failed" };

interface Leaving {
  readonly onLeave?: () => void;
  readonly pick?: { readonly login: string | null } | undefined;
  readonly signOut?: boolean;
}

/**
 * Leaves for GitHub's sign-in, and says why when it cannot. `pick` has GitHub ask which account, its
 * `login` first, and `signOut` signs this browser out of the hub before that. `onLeave` runs right
 * before the page goes, when nothing can fail any more.
 */
export const useGitHub = (refused: string | null = null) => {
  const [state, setState] = useState<GoingState>(
    refused === null ? { phase: "idle" } : { message: refused, phase: "failed" }
  );

  const pressed = useRef<HTMLElement | null>(null);

  const go = () => {
    if (state.phase !== "going") {
      const had = document.activeElement;

      pressed.current = had instanceof HTMLElement ? had : null;
    }

    setState({ phase: "going" });
  };

  useFocusBack(pressed, state.phase === "going");

  const leave = async () => {
    go();
    const isOut = await requestLogout();

    setState(
      isOut
        ? { phase: "idle" }
        : {
            message: "The hub did not sign this account out. Try again.",
            phase: "failed",
          }
    );

    return isOut;
  };

  const start = async ({ onLeave, pick, signOut = false }: Leaving = {}) => {
    if (signOut && !(await leave())) {
      return;
    }

    go();

    const started = await requestGitHubSignIn();

    if (!started.ok) {
      setState({ message: started.message, phase: "failed" });

      return;
    }

    onLeave?.();
    window.location.assign(
      pick === undefined ? started.url : pickingAccount(started.url, pick.login)
    );
    setTimeout(() => {
      setState({ phase: "idle" });
    }, LEAVE_MS);
  };

  return {
    leave,
    start,
    going: state.phase === "going",
    problem: state.phase === "failed" ? state.message : null,
  };
};
