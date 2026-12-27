import { describe, expect, test } from "bun:test";

import { renderToStaticMarkup } from "react-dom/server";

import { HubPage } from "@/components/hub";
import type { Machine } from "@/lib/machines";
import type { Project } from "@/lib/projects";
import { parseRoute } from "@/lib/route";

import { machine } from "./support/live-page";
import { elementsOf } from "./support/markup";
import { project, release } from "./support/projects";

const FAILED = project("shop", {
  releases: [
    release("2", { outcome: "failed", step: "check", why: "no answer" }),
    release("1"),
  ],
});

const at = (
  address: string,
  projects: readonly Project[],
  machines: readonly Machine[] = [machine("edge-7")]
) =>
  renderToStaticMarkup(
    <HubPage
      projects={{ phase: "ready", projects }}
      route={parseRoute(address)}
      snapshot={{
        cloudflare: null,
        enroll: false,
        generatedAt: "2026-12-02T10:00:00Z",
        history: {
          latency: {},
          sampleSeconds: 60,
          startedAt: "2026-12-02T10:00:00Z",
          states: {},
          vitals: {},
        },
        key: null,
        latest: { t3: null },
        looping: {},
        machines: [...machines],
        tailscale: true,
      }}
      status="signed-in"
    />
  );

const textsOf = (html: string, selector: string) =>
  elementsOf(html, selector).map(({ text }) => text);

const OFFLINE = machine("edge-9", { state: "offline" });

describe("the page of what needs a look", () => {
  test("names each thing by how soon it wants the person, and leads to it", () => {
    const html = at("#/look", [FAILED], [machine("edge-7"), OFFLINE]);

    expect(textsOf(html, "main h2")).toEqual([
      "Needs you now1",
      "When you have a moment1",
    ]);
    expect(
      elementsOf(html, "main section li p a").map(({ attributes }) =>
        attributes.get("href")
      )
    ).toEqual(["#/projects/edge-7/shop", "#/machines/edge-9"]);
  });

  test("says what would show there when nothing does", () => {
    expect(textsOf(at("#/look", []), "main").join("")).toContain(
      "Nothing needs a look."
    );
  });
});

const all = (html: string) => textsOf(html, 'main section a[href="#/look"]');

describe("Home", () => {
  test("shows a project that failed though every machine is well", () => {
    const html = at("#/", [FAILED]);

    expect(textsOf(html, "main h2")).toEqual([
      "Needs a look1",
      "Nothing needs a look1",
    ]);
    expect(textsOf(html, "main li").join("")).toContain(
      "Release 2 failed at check."
    );
  });

  test("leads to the page of them all only when that holds more", () => {
    expect(all(at("#/", [FAILED]))).toEqual([]);
    expect(all(at("#/", [FAILED], [machine("edge-7"), OFFLINE]))).toEqual([
      "See all 2",
    ]);
  });
});
