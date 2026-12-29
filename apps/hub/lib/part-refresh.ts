type Refresh = () => Promise<void>;

const parts = new Set<Refresh>();

/** Has the page's own Refresh ask for a list that only a part of the page loads, once that part is there. */
export const refreshWithPage = (refresh: Refresh) => {
  parts.add(refresh);

  return () => {
    parts.delete(refresh);
  };
};

/** Asks again for every list the parts that were opened have. */
export const refreshParts = async () => {
  await Promise.all(
    [...parts].map(async (refresh) => {
      await refresh();
    })
  );
};
