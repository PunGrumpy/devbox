"use client";
import { SMALL_ACTION } from "@/components/frame";

import { DATA, VERSION } from "./data";

const go = (key: string, value: string | null) => {
  const next = new URL(location.href);
  if (value === null) {
    next.searchParams.delete(key);
  } else {
    next.searchParams.set(key, value);
  }
  if (key === "v" && value === "C" && next.hash.startsWith("#/skills")) {
    next.hash = "#/machines/desk/users";
  }
  if (key === "v" && value !== "C" && next.hash.startsWith("#/machines/desk/users")) {
    next.hash = "#/skills";
  }
  location.href = next.href;
  if (next.hash !== "") {
    location.reload();
  }
};

const params = new URLSearchParams(location.search);

const NAMES = { A: "A, a library", B: "B, by source", C: "C, this machine" } as const;

/** The prototype's own bar, which is no part of the page. `?bare` leaves it out. */
export const Flip = () =>
  params.has("bare") ? null : (
    <div className="border-fg/20 bg-surface fixed bottom-3 left-1/2 z-40 flex w-max max-w-[calc(100vw-1rem)] -translate-x-1/2 flex-wrap items-center justify-center gap-2 rounded-frame border border-dashed px-3 py-2 text-xs">
      <span className="text-muted">Prototype</span>
      {(["A", "B", "C"] as const).map((each) => (
        <button aria-pressed={VERSION === each} className="aria-pressed:bg-fg aria-pressed:text-page h-7 cursor-pointer rounded-full px-3" key={each} onClick={() => go("v", each)} type="button">{NAMES[each]}</button>
      ))}
      <select aria-label="Data" className="bg-surface border-line h-7 rounded-full border px-2" defaultValue={DATA} onChange={(event) => go("data", event.target.value)}>
        <option value="many">163 skills</option>
        <option value="worst">Worst names</option>
        <option value="few">3 skills</option>
        <option value="none">Nothing yet</option>
      </select>
      <select aria-label="Search" className="bg-surface border-line h-7 rounded-full border px-2" defaultValue={params.get("find") ?? "up"} onChange={(event) => go("find", event.target.value)}>
        <option value="up">Search answers</option>
        <option value="down">skills.sh is down</option>
      </select>
      <a className={`${SMALL_ACTION} inline-flex items-center`} href={VERSION === "C" ? "#/machines/desk/users" : "#/skills"}>Skills</a>
      <a className={`${SMALL_ACTION} inline-flex items-center`} href="#/machines/desk/users">Users tab</a>
      <a className={`${SMALL_ACTION} inline-flex items-center`} href="#/setups/4a1f0c9e27b3">A setup</a>
      <a className={`${SMALL_ACTION} inline-flex items-center`} href="#/new/code">New machine</a>
      <button className="h-7 cursor-pointer px-2" onClick={() => go("look", params.get("look") === "dark" ? "light" : "dark")} type="button">{params.get("look") === "dark" ? "Light" : "Dark"}</button>
    </div>
  );
