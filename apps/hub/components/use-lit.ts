import { useMemo, useSyncExternalStore } from "react";

import { hub } from "@/components/factory-hub";
import { useMedia } from "@/components/use-media";
import { isNight } from "@/lib/factory-look";
import type { FactoryLook } from "@/lib/factory-look";
import type { Lit } from "@/world/engine/run";

/**
 * How a world is lit and how much it moves, for a look, the colours of the page and the time. A person
 * who wants less motion has it still, whatever the look says.
 */
export const useLit = ({ light, pace }: FactoryLook, now: number) => {
  const { themePreference } = hub();
  const isDarkOutside = useMedia("(prefers-color-scheme: dark)");
  const isStill = useMedia("(prefers-reduced-motion: reduce)");

  const theme = useSyncExternalStore(
    themePreference.subscribe,
    themePreference.get,
    themePreference.getServer
  );

  const isDark = theme === "system" ? isDarkOutside : theme === "dark";
  const isLate = isNight(light, isDark, new Date(now).getHours());

  return useMemo(
    () => ({ isNight: isLate, isStill, pace }) satisfies Lit,
    [isLate, isStill, pace]
  );
};
