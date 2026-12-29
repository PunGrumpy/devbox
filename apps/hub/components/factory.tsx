import { useCallback, useSyncExternalStore } from "react";
import type { ComponentProps } from "react";

import type { factoryPage } from "@/components/factory-code";
import { factoryPart } from "@/components/factory-part";
import { Retry } from "@/components/list";
import { useSigningIns } from "@/components/sign-in";
import { FactorySkeleton } from "@/components/skeleton-factory";
import { useKeptWords } from "@/lib/kept";
import { useMay } from "@/lib/my-role";
import type { Route } from "@/lib/route";
import { isDoneHere } from "@/lib/signing-in";

type PageProps = ComponentProps<ReturnType<typeof factoryPage>>;

interface FactoryProps extends Pick<PageProps, "machines" | "now" | "readAt"> {
  readonly route: Extract<Route, { kind: "agents" }>;
}

/** The Factory page, once its code is here. */
export const Factory = ({ route, ...report }: FactoryProps) => {
  const may = useMay();
  const signingIns = useSigningIns();
  const [query, setQuery] = useKeptWords("search", "");

  const code = useSyncExternalStore(
    factoryPart.subscribe,
    factoryPart.getState,
    factoryPart.getState
  );

  const isSignedIn = useCallback(
    (machine: string, account: string) =>
      isDoneHere(signingIns, machine, account),
    [signingIns]
  );

  if (code.kind === "coming") {
    return <FactorySkeleton />;
  }

  if (code.kind === "failed") {
    return (
      <Retry
        onRetry={() => {
          window.location.reload();
        }}
      >
        The Factory did not load.
      </Retry>
    );
  }

  return (
    <code.part
      {...report}
      at={route.at ?? null}
      isSignedIn={isSignedIn}
      machine={route.machine}
      maySignIn={may("sign-in")}
      onSearch={setQuery}
      query={query}
      status={route.status ?? null}
    />
  );
};
