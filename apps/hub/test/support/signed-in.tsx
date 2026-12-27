import { useSyncExternalStore } from "react";
import type { PropsWithChildren } from "react";

import { meStore } from "@/lib/me-store";
import { RoleContext } from "@/lib/my-role";

/** Gives a page the role the hub last said, as the whole page does, and an owner's until then. */
export const SignedInRole = ({ children }: PropsWithChildren) => {
  const { user } = useSyncExternalStore(meStore.subscribe, meStore.getState);

  return <RoleContext value={user?.role ?? "owner"}>{children}</RoleContext>;
};
