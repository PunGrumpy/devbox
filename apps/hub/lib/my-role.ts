import { createContext, use } from "react";

import { may } from "@/lib/roles";
import type { Ask, Role } from "@/lib/roles";

/** The role of whoever reads the page, or null where the hub did not say it. */
export const RoleContext = createContext<Role | null>(null);

export const useMay = () => {
  const role = use(RoleContext);

  return (ask: Ask) => may(role, ask);
};
