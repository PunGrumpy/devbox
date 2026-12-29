import { useEffect, useState } from "react";

import { ARRIVE } from "@/components/form";
import { Help } from "@/components/help";
import type { HelpAsked } from "@/components/help-code";

const LATE_MS = 180_000;

/** What to look at when a wait has gone on for three minutes, and nothing until then. */
export const Late = ({
  daemon,
}: Pick<Extract<HelpAsked, { kind: "not-joined" }>, "daemon">) => {
  const [isLate, setIsLate] = useState(false);

  useEffect(() => {
    const wait = window.setTimeout(() => {
      setIsLate(true);
    }, LATE_MS);

    return () => {
      window.clearTimeout(wait);
    };
  }, []);

  return isLate ? (
    <span
      className={`text-muted block text-sm leading-normal wrap-anywhere ${ARRIVE}`}
    >
      <Help daemon={daemon} kind="not-joined" />
    </span>
  ) : null;
};
