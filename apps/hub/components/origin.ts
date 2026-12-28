import { useSyncExternalStore } from "react";

const subscribeNothing = () => () => null;
const originNow = () => window.location.origin;
const originOnServer = () => "";

/** The address the page stands at, which no built page knows, so it is empty there. */
export const useOrigin = () =>
  useSyncExternalStore(subscribeNothing, originNow, originOnServer);
