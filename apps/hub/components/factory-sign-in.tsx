import { useEffect, useRef } from "react";
import type { ReactNode } from "react";

import { PRIMARY } from "@/components/frame";
import {
  SignInActs,
  SignInBody,
  useSignIn,
  useSigningIns,
} from "@/components/sign-in";
import type { Account, Machine } from "@/lib/machines";
import { giveFocusBack } from "@/lib/page-focus";
import { isDoneHere } from "@/lib/signing-in";

interface SignInFirstProps {
  account: Account;
  machine: Machine;
  /** What opens the agent's thread, as the one thing to do. */
  thread: ReactNode;
  /** The same beside the button that signs in, which comes first. */
  threadAfter: ReactNode;
}

/**
 * The sign-in on the Factory page's card, for an agent that failed since its account is signed out,
 * and then the way to its thread.
 */
export const SignInFirst = ({
  account,
  machine,
  thread,
  threadAfter,
}: SignInFirstProps) => {
  const signingIns = useSigningIns();
  const signIn = useSignIn(machine, account, signingIns);
  const { button, driver, isHeldUp, start, turn } = signIn;
  const part = useRef<HTMLDivElement>(null);

  const isDone =
    turn === null && isDoneHere(signingIns, machine.name, account.id);

  useEffect(() => {
    if (isDone) {
      giveFocusBack(part.current?.querySelector("a") ?? null);
    }
  }, [isDone]);

  if (driver === null || isDone) {
    return (
      <div className="factory-acts" ref={part}>
        {thread}
      </div>
    );
  }

  return (
    <div className="flex min-w-0 flex-col gap-4" ref={part}>
      {turn === null ? (
        <div className="factory-acts">
          <button
            aria-disabled={isHeldUp}
            className={PRIMARY}
            data-act
            onClick={() => {
              if (!isHeldUp) {
                start();
              }
            }}
            ref={button}
            type="button"
          >
            Sign in
          </button>
          {threadAfter}
        </div>
      ) : (
        <SignInActs account={account} machine={machine} signIn={signIn} />
      )}
      <SignInBody account={account} machine={machine} signIn={signIn} />
    </div>
  );
};
