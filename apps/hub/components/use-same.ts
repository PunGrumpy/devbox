import { useState } from "react";

/**
 * `next`, or the very value given last time while that says the same, so that a report with no news
 * draws nothing again. For plain data only.
 */
export const useSame = <Value>(next: Value) => {
  const said = JSON.stringify(next);
  const [last, setLast] = useState({ said, value: next });

  if (last.said === said) {
    return last.value;
  }

  setLast({ said, value: next });

  return next;
};
