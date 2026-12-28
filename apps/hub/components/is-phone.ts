import { useSyncExternalStore } from "react";

const PHONE = "(width < 40rem)";

const subscribe = (onChange: () => void) => {
  const phone = matchMedia(PHONE);

  phone.addEventListener("change", onChange);

  return () => {
    phone.removeEventListener("change", onChange);
  };
};

const isPhoneNow = () => matchMedia(PHONE).matches;

/**
 * Whether the window is as narrow as a phone's, for a page whose parts come in another order there. A
 * stylesheet can move them only for the eye, and the keyboard and a screen reader go by the order.
 */
export const useIsPhone = () =>
  useSyncExternalStore(subscribe, isPhoneNow, () => false);
