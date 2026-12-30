import { afterEach, beforeEach, describe, expect, test } from "bun:test";

import { renderToString } from "react-dom/server";

import { HubSkeleton } from "@/components/skeleton";
import { SET_SHELL } from "@/lib/first-paint";
import { AREA_GROUPS, isListed, mayHide, navLevelOf } from "@/lib/nav";
import { FIRST_WORDS, hrefOf, parseRoute, router } from "@/lib/route";
import { hiddenAreas } from "@/lib/view";

import { ADDRESSES } from "./browser/words";
import { livePage, machine } from "./support/live-page";
import { step } from "./support/step";
import { atWork, thread } from "./support/work";

const { load, show } = livePage(1280);

const HOME = [
  "#/",
  "#/look",
  "#/activity",
  "#/machines",
  "#/setups",
  "#/agents",
  "#/backups",
  "#/storage",
  "#/topology",
  "#/marketplace",
  "#/settings",
];

const without = (...gone: readonly string[]) =>
  HOME.filter((href) => !gone.includes(href));

const hide = (...gone: readonly string[]) => {
  hiddenAreas.choose(gone.join(" "));
};

const go = async (address: string) => {
  await step(() => {
    window.location.hash = address;
    window.dispatchEvent(new Event("hashchange"));
    router.getRoute();
  });
};

const hrefs = (selector: string) =>
  [...document.querySelectorAll(selector)].map((link) =>
    link.getAttribute("href")
  );

const listed = () => hrefs('.side-list[data-level="areas"] a');

const titles = () =>
  [
    ...document.querySelectorAll(
      '.side-list[data-level="areas"] [role="group"]'
    ),
  ].map((group) => group.firstChild?.textContent);

const opener = () =>
  document.querySelector<HTMLElement>("main button[aria-keyshortcuts]");

const lookRow = () =>
  document.querySelector('.side a[href="#/look"]')?.textContent;

const oneWaits = [
  atWork("edge-7", [thread("t1", { status: "waiting" })]),
] as const;

beforeEach(() => {
  hide();
});

afterEach(async () => {
  hide();
  await go("#/");
  document.head.replaceChildren();
});

describe("an area that a person took out of the sidebar", () => {
  test("is not listed, and the others keep their order", async () => {
    await show("#/");

    expect(listed()).toEqual(HOME);

    await step(() => {
      hide("#/storage", "#/activity");
    });

    expect(listed()).toEqual(without("#/activity", "#/storage"));
  });

  test("is listed in its place while it or a page it holds is open", async () => {
    hide("#/machines", "#/topology");

    await show("#/topology");
    expect(listed()).toEqual(without("#/machines"));

    await show("#/machines/edge-7");
    expect(listed()).toEqual(without("#/topology"));
  });

  test.each([
    "#/setups/new",
    "#/setups/4a1f0c9e27b3",
    "#/setups/4a1f0c9e27b3/changes",
    "#/copy?from=desk-1&to=laptop",
    "#/dotfiles",
  ])("Setups is listed at %s", async (at) => {
    hide("#/setups", "#/topology");

    await go(at);
    await show(at);
    expect(listed()).toEqual(without("#/topology"));

    await go("#/");
    await show("#/");
    expect(listed()).toEqual(without("#/setups", "#/topology"));
  });

  test("stays in the list that Settings takes the place of, so no row moves as that leaves or comes back", async () => {
    hide("#/topology");

    await go("#/topology");
    await show("#/topology");
    await go("#/settings");
    await show("#/settings");

    expect(listed()).toEqual(HOME);
  });

  test("takes the title of its group with it when it was the last one there", async () => {
    hide(
      "#/machines",
      "#/setups",
      "#/agents",
      "#/backups",
      "#/storage",
      "#/topology"
    );
    await show("#/");

    expect(titles()).toEqual(["Hub"]);
  });

  test("is never Home, Needs a look or Settings, whatever the browser kept", async () => {
    hide("#/", "#/look", "#/settings", "#/activity");
    await show("#/");

    expect(listed()).toEqual(without("#/activity"));
  });

  test("still opens by its keys", async () => {
    hide("#/topology");
    await go("#/");
    await show("#/");

    await step(() => {
      for (const key of ["g", "t"]) {
        document.body.dispatchEvent(
          new KeyboardEvent("keydown", { bubbles: true, key })
        );
      }
    });

    expect(window.location.hash).toBe("#/topology");
  });

  test("still counts what waits there under Needs a look", async () => {
    const full = machine("edge-7", {
      vitals: {
        cpu: null,
        disk: { total: 100, used: 88 },
        load: 0.1,
        memory: { total: 100, used: 10 },
        network: null,
      },
    });

    hide("#/machines", "#/storage");
    await show("#/", [full]);

    expect(lookRow()).toBe("Needs a look1 waiting");
  });
});

describe("the count of agents", () => {
  test("goes with the Factory's row, also from the button of a folded sidebar", async () => {
    await show("#/", oneWaits);

    expect(opener()?.getAttribute("aria-label")).toBe(
      "Show sidebar, 1 agent needs you"
    );

    await step(() => {
      hide("#/agents");
    });

    expect(opener()?.getAttribute("aria-label")).toBe("Show sidebar");
    expect(opener()?.querySelector("span")).toBeNull();
  });

  test("is there again while the Factory is open", async () => {
    hide("#/agents");
    await show("#/agents", oneWaits);

    expect(opener()?.getAttribute("aria-label")).toBe(
      "Show sidebar, 1 agent needs you"
    );
  });
});

test("focus goes to the row that is open when the row it came from was taken out in between", async () => {
  await show("#/");
  await step(() => {
    document
      .querySelector<HTMLElement>('.side-list:not([inert]) a[href="#/backups"]')
      ?.focus();
  });
  await show("#/settings");
  await step(() => {
    hide("#/backups");
  });
  await show("#/");

  expect(document.activeElement?.textContent).toBe("Home");
});

const AREAS = AREA_GROUPS.flatMap(({ areas }) => areas.map(({ to }) => to));
const ALL_GONE = AREAS.filter(mayHide).map(hrefOf).join(" ");

const painted = async () => {
  const host = document.createElement("div");

  host.append(
    ...new DOMParser().parseFromString(
      renderToString(<HubSkeleton />),
      "text/html"
    ).body.childNodes
  );
  document.body.append(host);
  const script = `${SET_SHELL};export{}//${crypto.randomUUID()}`;

  await import(`data:text/javascript,${encodeURIComponent(script)}`);

  const rule = document.head.querySelector("style")?.textContent ?? "";
  const gone = rule.slice(0, rule.lastIndexOf("{"));

  return {
    rows: hrefs(".side a").filter(
      (href) =>
        gone === "" ||
        document.querySelector(`.side a[href="${href}"]`)?.matches(gone) !==
          true
    ),
    groups: [...document.querySelectorAll(".side [data-guess] > div")].filter(
      (group) => gone === "" || !group.matches(gone)
    ).length,
    level:
      document.querySelector<HTMLElement>(".shell")?.dataset.elsewhere ===
      "places"
        ? "places"
        : "areas",
  };
};

const THINGS_AND_FORMS = [
  "projects/new",
  "projects/new?machine=edge-7",
  "projects/newton/api",
  "projects/new/api",
  "projects/edge-7",
  "projects/edge-7/shop",
  "projects/edge-7/shop?x=/change",
  "projects/edge-7/shop/logs?release=3",
  "projects/edge-7/shop/change",
  "projects/edge-7/shop/changes",
  "projects/edge-7/changelog",
  "projects/edge-7/change",
  "databases/new",
  "databases/newton/orders",
  "machines/newton",
];

describe("before the hub has answered", () => {
  test("the page lists the same areas as after", async () => {
    hide("#/activity", "#/releases");
    await go("#/");
    await load();

    const rows = hrefs(".side a");

    expect(rows).not.toContain("#/activity");
    expect(rows).not.toContain("#/releases");
    expect(rows).toContain("#/projects");
  });

  test("the HTML's guess is painted without them, and without a group that has none left", async () => {
    hide(
      "#/marketplace",
      "#/projects",
      "#/databases",
      "#/releases",
      "#/domains"
    );

    const { groups, rows } = await painted();

    expect(rows).toEqual(without("#/marketplace"));
    expect(groups).toBe(3);
  });

  test("the HTML's guess is painted with the one that is open", async () => {
    hide("#/marketplace", "#/topology");
    await go("#/topology/machine/edge-7");

    const { rows } = await painted();

    expect(rows).toContain("#/topology");
    expect(rows).not.toContain("#/marketplace");
  });

  test.each([...new Set([...ADDRESSES, ...FIRST_WORDS])])(
    "the HTML's guess at #/%s has the rows the page has there",
    async (at) => {
      hide(ALL_GONE);
      await go(`#/${at}`);

      const { rows } = await painted();
      const open = parseRoute(`#/${at}`);

      expect(rows).toEqual(
        AREAS.filter((to) => isListed(to, ALL_GONE, open)).map(hrefOf)
      );
    }
  );

  test.each(
    [...new Set([...ADDRESSES, ...THINGS_AND_FORMS])].filter(
      (at) => navLevelOf(parseRoute(`#/${at}`)) !== "settings"
    )
  )(
    "the HTML's guess at #/%s has the sidebar's list the page has there",
    async (at) => {
      await go(`#/${at}`);

      const { level } = await painted();

      expect<string>(level).toBe(navLevelOf(parseRoute(`#/${at}`)));
    }
  );

  test("the HTML's guess is painted whole for a person who took nothing out", async () => {
    const { groups, rows } = await painted();

    expect(HOME.filter((href) => !rows.includes(href))).toEqual([]);
    expect(groups).toBe(4);
    expect(document.head.querySelector("style")).toBeNull();
  });
});
