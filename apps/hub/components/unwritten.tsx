"use client";

import { useSyncExternalStore } from "react";

import { QUIET_LINK } from "@/components/frame";
import { SeverityMark } from "@/components/mark";
import { PageLink } from "@/components/page-link";
import { hrefOf } from "@/lib/route";
import { unwrittenStore } from "@/lib/unwritten";

const names = new Intl.ListFormat("en", { type: "conjunction" });

interface UnwrittenSecretsProps {
  /** Set where the person has to sign in before any page of the hub opens. */
  signedOut?: boolean;
}

/** Every new project that deploys without secrets typed for it, on whatever page the person is by then. */
export const UnwrittenSecrets = ({
  signedOut = false,
}: UnwrittenSecretsProps) => {
  const unwritten = useSyncExternalStore(
    unwrittenStore.subscribe,
    unwrittenStore.getState,
    unwrittenStore.getServerState
  );

  return unwritten.map(({ listed, machine, name, secrets, why }) => (
    <div
      className="edge rounded-panel flex flex-wrap items-center gap-x-4 gap-y-2 py-3 pr-3 pl-4 text-sm [--fill:var(--hover)]"
      key={`${machine}/${name}`}
      role="alert"
    >
      <div className="flex min-w-0 flex-[1_1_16rem] items-start gap-4">
        <SeverityMark severity="urgent" />
        <p className="min-w-0 wrap-anywhere">
          {`${name} deploys without ${names.format(secrets)}. ${why}`}
          {signedOut ? " Its Settings tab takes them once you are in." : null}
        </p>
      </div>
      {signedOut || !listed ? null : (
        <PageLink
          className={QUIET_LINK}
          href={hrefOf({ machine, name, kind: "project", tab: "settings" })}
        >
          Write them again
        </PageLink>
      )}
      <button
        className={`${QUIET_LINK} cursor-pointer`}
        onClick={() => {
          unwrittenStore.drop({ machine, name });
        }}
        type="button"
      >
        Dismiss
      </button>
    </div>
  ));
};
