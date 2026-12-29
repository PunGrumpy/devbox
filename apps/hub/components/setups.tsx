"use client";

import { Later } from "@/components/later";
import { SetupsSkeleton } from "@/components/setups-frame";
import type { SetupsPage } from "@/components/setups-page";
import { setupsPart } from "@/components/setups-part";

/** The setups of this hub, once their own code is here. */
export const Setups = (props: Parameters<typeof SetupsPage>[0]) => (
  <Later
    coming={<SetupsSkeleton route={props.route} />}
    name="Setups"
    part={setupsPart}
    props={props}
  />
);
