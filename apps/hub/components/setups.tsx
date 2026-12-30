"use client";

import { Later } from "@/components/later";
import type { SetupsPage } from "@/components/setups-page";
import { setupsPart } from "@/components/setups-part";

/** The setups of this hub, once their own code is here. */
export const Setups = (props: Parameters<typeof SetupsPage>[0]) => (
  <Later name="Setups" part={setupsPart} props={props} />
);
