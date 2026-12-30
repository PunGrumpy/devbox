import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  jest,
  test,
} from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { act } from "react";
import type { ReactNode } from "react";
import type { Root } from "react-dom/client";

import { Bones, Coming } from "@/components/bones";
import { putBones, SET_BONES, sketchOf } from "@/lib/bones";
import { TabContext } from "@/lib/files-tab";
import { hrefOf, parseRoute } from "@/lib/route";

import { DRAWN } from "../bones/pages";
import { ADDRESSES, SETUPS } from "./browser/words";

const PAGE = `
  <div class="bar">the bar</div>
  <div class="page">
    <h1>the head</h1>
    <a data-tab="all" data-chosen>All</a>
    <a data-tab="offline">Offline</a>
    <section role="tabpanel"><p>the tab</p></section>
  </div>`;

let asked: string[] = [];
let isKept = true;

GlobalRegistrator.register({
  settings: {
    fetch: {
      interceptor: {
        beforeAsyncRequest: async ({ request, window }) => {
          asked.push(new URL(request.url).pathname);

          return await Promise.resolve(
            isKept
              ? new window.Response(PAGE)
              : new window.Response("", { status: 404 })
          );
        },
      },
    },
  },
  url: "https://hub.example.com/",
});

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const { createRoot } = await import("react-dom/client");
const { bonesOf } = await import("../bones/bone");

const SLOW_MS = 8000;

const every = [
  ...new Set<string>([...ADDRESSES, ...SETUPS.map(({ at }) => at)]),
];

const drawn = new Set(Object.values(DRAWN).flat().map(sketchOf));
let root: Root | null = null;

beforeEach(() => {
  asked = [];
  isKept = true;
});

afterEach(async () => {
  await act(async () => {
    root?.unmount();
    await Promise.resolve();
  });
  root = null;
  document.body.replaceChildren();
  window.location.hash = "";
});

afterAll(async () => {
  await GlobalRegistrator.unregister();
});

const placeIn = () => {
  const place = document.createElement("div");

  place.dataset.bones = "";
  document.body.append(place);

  return place;
};

const early = async (at: string) => {
  const place = placeIn();
  const script = `${SET_BONES};export{}//${crypto.randomUUID()}`;

  window.location.hash = `#/${at}`;
  await import(`data:text/javascript,${encodeURIComponent(script)}`);
  await Bun.sleep(1);

  return place;
};

const show = async (page: ReactNode) => {
  const host = document.createElement("div");

  document.body.append(host);
  root = createRoot(host);

  await act(async () => {
    root?.render(page);
    await Bun.sleep(1);
  });

  return host;
};

const chosenIn = (place: HTMLElement) =>
  [...place.querySelectorAll<HTMLElement>("[data-chosen]")].map(
    (tab) => tab.dataset.tab
  );

const blocksOf = (html: string) => {
  const { body } = new DOMParser().parseFromString(html, "text/html");

  return bonesOf(body);
};

describe("the blocks of a page", () => {
  test.each(every)("are drawn for #/%s", (at) => {
    const to = hrefOf(parseRoute(`#/${at}`)).replace(/^#\/?/u, "");

    expect(drawn).toContain(sketchOf(to));
  });

  test.each(every)(
    "are asked for at #/%s by the same name before the page's own code is here",
    async (at) => {
      const place = await early(at);

      expect(place.dataset.of).toBe(sketchOf(at));
      expect(asked).toEqual([`/bones/${sketchOf(at)}.html`]);
    }
  );

  test("are left alone once the page's own code finds them there", async () => {
    const place = await early("machines");
    const bar = place.firstElementChild;

    await putBones(place, "machines", "all");

    expect(bar).not.toBeNull();
    expect(asked).toHaveLength(1);
    expect(place.firstElementChild).toBe(bar);
  });

  test("have the tab chosen that the address names", async () => {
    const later = placeIn();

    await putBones(later, "projects?state=offline", "all");
    expect(chosenIn(later)).toEqual(["offline"]);
    later.remove();

    const first = await early("machines?state=offline");

    expect(chosenIn(first)).toEqual(["offline"]);
    first.remove();

    expect(chosenIn(await early("machines"))).toEqual(["all"]);
  });

  test("are those of the page that was asked for last", async () => {
    const place = placeIn();

    await Promise.all([
      putBones(place, "storage", "all"),
      putBones(place, "domains", "under the bar"),
    ]);

    expect(place.dataset.of).toBe("domains");
    expect(place.textContent).toContain("the head");
    expect(place.textContent).not.toContain("the bar");
  });

  test("leave the page empty when they do not come, and are asked for again", async () => {
    const place = placeIn();

    isKept = false;
    await putBones(place, "releases", "all");
    expect(place.childNodes).toHaveLength(0);

    isKept = true;
    await putBones(placeIn(), "releases", "all");
    expect(document.body.textContent).toContain("the head");
  });
});

describe("a part of the page as blocks", () => {
  test("has no word in it that the hub sent", () => {
    const html = blocksOf(
      `<h2>Machines <span>12</span></h2>
       <ul><li><a href="#/machines/edge-7">edge-7</a><button title="Restart edge-7">Restart</button></li></ul>
       <input class="field" value="edge-7" aria-label="edge-7">
       <pre>{\n  "name": "edge-7"\n}</pre>`
    );

    expect(html).toContain("<em>Machines </em>");
    expect(html).not.toMatch(/12|edge|Restart|name|href|title/u);
  });

  test("has nothing in it that takes focus", () => {
    const html = blocksOf(
      `<a href="#/">a</a><button>b</button><input class="c"><select class="d"></select>
       <textarea class="e"></textarea><div tabindex="0">f</div>`
    );

    expect(html).not.toMatch(/<(?:a|button|input|select|textarea)\b|tabindex/u);
  });

  test("shows the first rows of a list and no more, and all steps of a way", () => {
    const rows = "<li>row</li>".repeat(30);

    expect(blocksOf(`<ul>${rows}</ul>`).match(/<li>/gu)).toHaveLength(8);
    expect(blocksOf(`<ol>${rows}</ol>`).match(/<li>/gu)).toHaveLength(30);
  });

  test("keeps the place a class gives and not how it looks under a mouse", () => {
    expect(
      blocksOf(`<p class="h-8 hover:h-9 side:px-3 transition-colors">a</p>`)
    ).toContain(`<p class="h-8 side:px-3">`);
  });
});

describe("a page that waits", () => {
  test("shows the blocks of its address, or of the tab that is to come", async () => {
    window.location.hash = "#/setups/4a1f0c9e27b3/files";

    const whole = await show(<Bones />);

    expect(whole.textContent).toContain("the bar");
    whole.remove();

    const tab = await show(
      <TabContext value={{ id: "4a1f0c9e27b3", machines: [], name: "Work" }}>
        <Coming what="these files" />
      </TabContext>
    );

    expect(tab.querySelector("[data-bones]")?.textContent).toBe("the tab");
  });

  test("says what it asked for, and reads out none of the blocks", async () => {
    const page = await show(<Coming what="its projects" />);

    page.querySelector("[inert]")?.remove();

    expect(page.firstElementChild?.getAttribute("aria-busy")).toBe("true");
    expect(page.textContent).toBe("Asking the hub for its projects.");
  });

  test("offers to try again once it has waited long", async () => {
    jest.useFakeTimers();

    const host = document.createElement("div");

    document.body.append(host);
    root = createRoot(host);

    await act(async () => {
      root?.render(<Coming what="its projects" />);
      await Promise.resolve();
    });
    await act(async () => {
      jest.advanceTimersByTime(SLOW_MS);
      await Promise.resolve();
    });
    jest.useRealTimers();

    expect(host.querySelector("output")?.textContent).toBe(
      "The hub has not sent its projects yet.Try again"
    );
  });
});
