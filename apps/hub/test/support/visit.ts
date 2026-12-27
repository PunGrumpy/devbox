/** Names the history entry the page is on, as a browser does, or none where `key` is null. */
export const visit = (key: string | null) => {
  Object.defineProperty(globalThis, "navigation", {
    configurable: true,
    value: { currentEntry: key === null ? null : { key } },
  });
};

/** Leaves the page as a browser that does not name its history. */
export const endVisits = () => {
  Reflect.deleteProperty(globalThis, "navigation");
};
