"use client";

import { useEffect, useSyncExternalStore } from "react";

const DATASETS = [
  ["demo", "Demo"],
  ["worst", "Worst case"],
  ["empty", "Empty"],
  ["one", "One"],
  ["few", "Four, no project"],
  ["yours", "Two servers"],
  ["many", "240 machines"],
  ["copies", "To copy a setup"],
  ["busy", "60 agents"],
  ["crowd", "200 agents"],
  ["quiet", "No agent"],
  ["alone", "A setup of one"],
  ["apart", "To link"],
  ["together", "A setup of four"],
  ["dozen", "A setup of twelve"],
  ["folders", "Setups by folder, worst case"],
  ["odd", "A setup with trouble"],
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
    .catch(reportError);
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
      className="border-line bg-surface text-muted fixed bottom-3 left-1/2 z-50 flex -translate-x-1/2 gap-1 rounded-full border p-1 font-sans text-xs"
      aria-label="Fake hub data"
    >
      {DATASETS.map(([key, label]) => (
        <button
          aria-pressed={key === current}
          className="aria-pressed:bg-fg aria-pressed:text-page cursor-pointer rounded-full px-3 py-1"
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
