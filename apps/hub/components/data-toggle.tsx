"use client";

import { useEffect, useSyncExternalStore } from "react";

const DATASETS = [
  ["demo", "Demo"],
  ["worst", "Worst case"],
  ["empty", "Empty"],
  ["one", "One"],
  ["many", "240 machines"],
] as const;

type Dataset = (typeof DATASETS)[number][0];

const isDataset = (word: string | null): word is Dataset =>
  DATASETS.some(([key]) => key === word);

const COOKIE = /(?:^|;\s*)devbox-data=(?<data>[a-z]+)/u;

const cookieData = () => COOKIE.exec(document.cookie)?.groups?.data ?? "demo";

const serverData = () => null;

const subscribe = () => () => null;

const reloadWith = (dataset: Dataset) => {
  const url = new URL(location.href);

  url.searchParams.set("data", dataset);
  location.replace(url);

  return url;
};

const choose = (dataset: Dataset) => {
  cookieStore
    .set({ name: "devbox-data", path: "/", sameSite: "lax", value: dataset })
    .then(() => reloadWith(dataset))
    .catch(() => null);
};

/**
 * The dev server's switch between the fake hub's datasets, pinned to the foot of the window. It
 * keeps the choice in the address, so a reload shows the same data, and in a cookie the fake hub
 * reads. It is not in the built page.
 */
export const DataToggle = () => {
  const held = useSyncExternalStore(subscribe, cookieData, serverData);

  useEffect(() => {
    const asked = new URL(location.href).searchParams.get("data");

    if (isDataset(asked) && asked !== cookieData()) {
      choose(asked);
    }
  }, []);

  if (held === null) {
    return null;
  }

  const current = isDataset(held) ? held : "demo";

  return (
    <fieldset
      className="fixed bottom-3 left-1/2 z-50 flex -translate-x-1/2 gap-0.5 rounded-full bg-neutral-200 p-0.5 font-sans text-xs text-neutral-700 shadow-sm"
      aria-label="Fake hub data"
    >
      {DATASETS.map(([key, label]) => (
        <button
          aria-pressed={key === current}
          className="cursor-pointer rounded-full px-2.5 py-1 aria-pressed:bg-white aria-pressed:text-neutral-950"
          key={key}
          onClick={() => {
            choose(key);
          }}
          type="button"
        >
          {label}
        </button>
      ))}
    </fieldset>
  );
};
