import { useEffect, useRef } from "react";
import type { Dispatch } from "react";

import { requestEnroll } from "@/lib/actions";
import type { Machine } from "@/lib/machines";
import { holderOf } from "@/lib/provision";
import type { ProvisionEvent } from "@/lib/provision";
import { markSignedOut } from "@/lib/store";

/** Asks the hub for the one-time code a machine joins with, and tells `dispatch` how that goes. */
export const useJoinCode = (
  dispatch: Dispatch<ProvisionEvent>,
  machines: readonly Machine[]
) => {
  const asks = useRef(0);
  const latest = useRef(machines);

  useEffect(() => {
    latest.current = machines;
  }, [machines]);

  return async (name: string) => {
    asks.current += 1;
    const ask = asks.current;
    dispatch({ ask, type: "minting" });

    const outcome = await requestEnroll(name);

    if (outcome.ok) {
      const { code, expiresAt } = outcome;
      const held = holderOf(latest.current, name);

      dispatch({
        ask,
        minted:
          held === null
            ? { code, expiresAt, name }
            : { code, expiresAt, held, name },
        type: "minted",
      });
    } else if (outcome.signedOut) {
      markSignedOut();
    } else {
      dispatch({ ask, message: outcome.message, type: "failed" });
    }
  };
};
