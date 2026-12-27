import { afterEach, describe, expect, test } from "bun:test";

import { renderToStaticMarkup } from "react-dom/server";

import { ProjectMark, SubjectMark } from "@/components/subject-mark";
import type { Project } from "@/lib/projects";
import {
  isSiteIconThere,
  noteSiteIcon,
  siteIconIn,
  siteIconsOf,
} from "@/lib/site-icon";
import { databaseSubject, projectSubject } from "@/lib/subject";

import { machine } from "./support/live-page";
import { project } from "./support/projects";

const ICO = "https://shop.example.com/favicon.ico";
const SVG = "https://shop.example.com/favicon.svg";

const drawn = (shown: Project) =>
  renderToStaticMarkup(<ProjectMark project={shown} />);

describe("a project's mark", () => {
  afterEach(() => {
    noteSiteIcon(ICO, "there");
    noteSiteIcon(SVG, "there");
  });

  test("shows its letter until its site's icon has come, then the icon alone", () => {
    const waiting = drawn(project("shop"));

    expect(waiting).toContain('data-monogram="S"');
    expect(waiting).toContain(`src="${ICO}"`);

    noteSiteIcon(ICO, "there");

    const come = drawn(project("shop"));

    expect(come).not.toContain("data-monogram");
    expect(come).toContain(`src="${ICO}"`);
  });

  test("tries the next place an icon may be, then keeps to its letter", () => {
    noteSiteIcon(ICO, "missing");

    expect(drawn(project("shop"))).toContain(`src="${SVG}"`);

    noteSiteIcon(SVG, "missing");

    const none = drawn(project("shop"));

    expect(none).toContain('data-monogram="S"');
    expect(none).not.toContain("<img");
  });

  test("leaves its letter out of what the row says", () => {
    expect(drawn(project("shop"))).toMatch(/^<span aria-hidden="true"/u);
    expect(drawn(project("shop"))).not.toContain(">S<");
  });
});

describe("where a site's icon may be", () => {
  test("is on the first domain a browser can open", () => {
    expect(
      siteIconsOf(
        project("shop", {
          domains: [
            { certificate: "waiting", name: "new.example.com" },
            { certificate: "off", name: "old.example.com" },
          ],
        })
      )
    ).toEqual([
      "http://old.example.com/favicon.ico",
      "http://old.example.com/favicon.svg",
    ]);
  });

  test.each([
    ["not live", { deployment: { kept: null, live: null, next: "1" } }],
    ["without a domain", { domains: [] }],
    [
      "waiting for its first certificate",
      { domains: [{ certificate: "waiting", name: "new.example.com" }] },
    ],
  ])("is nowhere for a project %s", (_, over) => {
    expect(siteIconsOf(project("shop", over))).toEqual([]);
  });

  test("is not asked for again where it was missing", () => {
    noteSiteIcon("https://a.example.com/favicon.ico", "missing");

    expect(siteIconIn(["https://a.example.com/favicon.ico"])).toBeNull();
    expect(isSiteIconThere("https://a.example.com/favicon.ico")).toBe(false);
  });
});

describe("what a page names", () => {
  test("is the project as the hub knows it, or its name alone until then", () => {
    const shop = project("shop");
    const named = { machine: "edge-7", name: "shop" };

    expect(projectSubject({ projects: [shop] }, named).project).toBe(shop);
    expect(projectSubject({ projects: null }, named).project).toEqual({
      name: "shop",
    });
  });

  test("has a mark even where the hub does not list it", () => {
    const { database } = databaseSubject(
      { machines: [machine("edge-7")] },
      { machine: "edge-7", name: "gone" }
    );

    expect(database).toBeNull();
    expect(
      renderToStaticMarkup(
        <SubjectMark subject={{ kind: "database", database }} />
      )
    ).toContain("<svg");
  });
});
