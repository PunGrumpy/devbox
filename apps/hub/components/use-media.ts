import { useCallback, useSyncExternalStore } from "react";

const no = () => false;

/** Whether the browser matches a media query now. */
export const useMedia = (query: string) =>
  useSyncExternalStore(
    useCallback(
      (onChange: () => void) => {
        const media = matchMedia(query);

        media.addEventListener("change", onChange);

        return () => {
          media.removeEventListener("change", onChange);
        };
      },
      [query]
    ),
    () => matchMedia(query).matches,
    no
  );
