const TAB_KEYS = {
  ArrowLeft: (index: number, count: number) => (index - 1 + count) % count,
  ArrowRight: (index: number, count: number) => (index + 1) % count,
  End: (_: number, count: number) => count - 1,
  Home: () => 0,
} satisfies Record<string, (index: number, count: number) => number>;

const isTabKey = (key: string): key is keyof typeof TAB_KEYS =>
  Object.hasOwn(TAB_KEYS, key);

/**
 * The one of `tabs` a key moves to from `tab`, or null for a key that does not move. Left and Right
 * wrap around, and Home and End go to the first and the last tab.
 */
export const tabAfter = <Tab extends string>(
  key: string,
  tab: NoInfer<Tab>,
  tabs: readonly Tab[]
) =>
  isTabKey(key)
    ? (tabs[TAB_KEYS[key](tabs.indexOf(tab), tabs.length)] ?? null)
    : null;
