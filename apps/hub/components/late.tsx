import { useEffect, useState } from "react";
import type { PropsWithChildren } from "react";

import { ARRIVE } from "@/components/form";

const LATE_MS = 180_000;

/** What to look at when a wait has gone on for three minutes, and nothing until then. */
export const Late = ({ children }: PropsWithChildren) => {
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
      {children}
    </span>
  ) : null;
};
