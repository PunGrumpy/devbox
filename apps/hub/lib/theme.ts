import { themePreference } from "@/lib/view";
import type { Theme } from "@/lib/view";

/** The colour of the browser's own bar over a phone's page, which is the page's. */
export const PAGE_COLOR = {
  dark: "#131211",
  light: "#efede9",
} satisfies Record<Exclude<Theme, "system">, string>;

const wear = (theme: Theme) => {
  const { dataset } = document.documentElement;

  if (theme === "system") {
    delete dataset.theme;
  } else {
    dataset.theme = theme;
  }

  for (const bar of document.querySelectorAll<HTMLMetaElement>(
    'meta[name="theme-color"]'
  )) {
    const own = bar.media.includes("dark") ? "dark" : "light";

    bar.content = PAGE_COLOR[theme === "system" ? own : theme];
  }
};

const follow = () => {
  wear(themePreference.get());
};

/** Dresses the page in the theme this browser chose, now and each time it chooses another. */
export const followTheme = () => {
  follow();

  return themePreference.subscribe(follow);
};
