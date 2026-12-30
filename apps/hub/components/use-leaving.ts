import { useEffect } from "react";

import { hub } from "@/components/has-hub";

/**
 * Calls `close` once the address changes. A tab stays in the page while another shows, and a dialog it
 * left open would hold the whole page, unseen. `close` is the same function in each render.
 */
export const useLeaving = (close: () => void) => {
  useEffect(() => hub().router.subscribe(close), [close]);
};
