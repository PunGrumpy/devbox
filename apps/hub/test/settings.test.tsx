import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  test,
} from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
import type { Root } from "react-dom/client";

import { Settings } from "@/components/settings";
import type { SignedIn } from "@/lib/auth";
import type { HubSettings } from "@/lib/hub-settings";
import type { SettingsSection } from "@/lib/route";
import type { Offers } from "@/lib/search";
import { followTheme, PAGE_COLOR } from "@/lib/theme";
import { hiddenAreas, themePreference } from "@/lib/view";

import { settledStep, step } from "./support/step";

const SETTINGS: HubSettings = {
  address: "https://hub.example.com",
  notices: { host: "hooks.example.com", programs: true, signed: false },
  problems: { notices: [], tokens: [] },
  runsOn: "cloudflare",
};

const USER: SignedIn = {
  id: "7654321",
  image: null,
  login: "octocat",
  name: "Mona",
};

let settings: HubSettings | null = SETTINGS;

const asked: string[] = [];

let slow: { path: string; until: Promise<null> } | null = null;

GlobalRegistrator.register({
  settings: {
    fetch: {
      interceptor: {
        beforeAsyncRequest: async ({ request, window }) => {
          asked.push(new URL(request.url).pathname);

          await (slow?.path === new URL(request.url).pathname
            ? slow.until
            : Promise.resolve());

          return settings === null
            ? new window.Response(null, { status: 503 })
            : new window.Response(JSON.stringify(settings));
        },
      },
    },
  },
  url: "https://hub.example.com/",
});

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const { createRoot } = await import("react-dom/client");

const roots: Root[] = [];
let signedOut = 0;

beforeEach(() => {
  signedOut = 0;
  asked.length = 0;
  slow = null;
  settings = SETTINGS;
});

afterEach(async () => {
  await step(() => {
    for (const root of roots.splice(0)) {
      root.unmount();
    }
  });
  document.body.replaceChildren();
  document.head.replaceChildren();
  themePreference.choose("system");
  hiddenAreas.choose("");
});

afterAll(async () => {
  await GlobalRegistrator.unregister();
});

const opened = async (
  section: SettingsSection,
  {
    offers = new Set(),
    user = USER,
  }: { offers?: Offers; user?: SignedIn | null } = {}
) => {
  const host = document.createElement("div");

  document.body.append(host);

  const shown = createRoot(host);

  roots.push(shown);
  await settledStep(() => {
    shown.render(
      <Settings
        offers={offers}
        onSignOut={() => {
          signedOut += 1;
        }}
        search="⌘K"
        section={section}
        user={user}
      />
    );
  });

  return host;
};

const rows = (page: HTMLElement) =>
  [...page.querySelectorAll("li")].map(({ textContent }) => textContent);

const button = (page: HTMLElement, name: string) =>
  [...page.querySelectorAll("button")].find(
    ({ textContent }) => textContent === name
  );

const bars = () =>
  [
    ...document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]'),
  ].map(({ content }) => content);

describe("what is the person's own", () => {
  test("Profile says who is signed in, and signs them out", async () => {
    const page = await opened("profile");

    expect(rows(page)[0]).toContain("Mona");
    expect(rows(page)[0]).toContain("octocat");
    expect(rows(page)[0]).toContain("GitHub id 7654321");

    await step(() => {
      button(page, "Sign out")?.click();
    });

    expect(signedOut).toBe(1);
  });

  test("a chosen theme dresses the page and the browser's bar, and System takes it off", async () => {
    for (const media of ["light", "dark"]) {
      const bar = document.createElement("meta");

      bar.name = "theme-color";
      bar.media = `(prefers-color-scheme: ${media})`;
      document.head.append(bar);
    }

    const stop = followTheme();
    const page = await opened("appearance");

    await step(() => {
      button(page, "Dark")?.click();
    });
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(localStorage.getItem("devbox.theme")).toBe("dark");
    expect(bars()).toEqual([PAGE_COLOR.dark, PAGE_COLOR.dark]);

    await step(() => {
      button(page, "System")?.click();
    });
    expect(document.documentElement.dataset.theme).toBeUndefined();
    expect(bars()).toEqual([PAGE_COLOR.light, PAGE_COLOR.dark]);
    stop();
  });

  test("Shortcuts lists the pages this hub has, and no page it does not", async () => {
    const without = rows(await opened("shortcuts")).join(" ");

    const all = rows(
      await opened("shortcuts", { offers: new Set(["projects"]) })
    ).join(" ");

    expect(without).toContain("Machines");
    expect(without).not.toContain("Projects");
    expect(all).toContain("Projects");
  });

  test("asks the hub nothing", async () => {
    await opened("appearance");

    expect(asked).toEqual([]);
  });
});

const switches = (page: HTMLElement) => [
  ...page.querySelectorAll<HTMLInputElement>('input[role="switch"]'),
];

const nameOf = (control: Element) => control.getAttribute("aria-label");

const isOff = (control: Element | undefined) =>
  control?.getAttribute("aria-disabled") === "true";

const switchOf = (page: HTMLElement, name: string) => {
  const found = switches(page).find((each) => nameOf(each) === name);

  if (found === undefined) {
    throw new Error(`there is no switch for ${name}`);
  }

  return found;
};

const taken = (page: HTMLElement) =>
  switches(page).flatMap((each) => (each.checked ? [] : [nameOf(each)]));

describe("which pages the sidebar lists", () => {
  test("there is a switch for each page this hub has but Home, Needs a look and Settings", async () => {
    const page = await opened("appearance");

    expect(switches(page).map(nameOf)).toEqual([
      "Activity",
      "Machines",
      "Dotfiles",
      "Factory",
      "Backups",
      "Storage",
      "Topology",
      "Marketplace",
    ]);

    const all = await opened("appearance", { offers: new Set(["projects"]) });

    expect(switches(all).map(nameOf)).toContain("Databases");
  });

  test("a switch takes one page out and puts it back, and the browser keeps it", async () => {
    const page = await opened("appearance");

    await step(() => {
      switchOf(page, "Topology").click();
    });
    await step(() => {
      switchOf(page, "Backups").click();
    });

    expect(taken(page)).toEqual(["Backups", "Topology"]);
    expect(localStorage.getItem("devbox.hidden")).toBe("#/topology #/backups");
    expect(taken(await opened("appearance"))).toEqual(["Backups", "Topology"]);

    await step(() => {
      switchOf(page, "Topology").click();
    });

    expect(localStorage.getItem("devbox.hidden")).toBe("#/backups");
  });

  test("one button puts them all back and keeps focus, with nothing to do while they are all there", async () => {
    const page = await opened("appearance");
    const all = button(page, "Show all");

    expect(isOff(all)).toBe(true);

    await step(() => {
      switchOf(page, "Topology").click();
      switchOf(page, "Factory").click();
    });

    expect(isOff(all)).toBe(false);

    await step(() => {
      all?.focus();
      all?.click();
    });

    expect(taken(page)).toEqual([]);
    expect(document.activeElement).toBe(all ?? null);
    expect(isOff(all)).toBe(true);
  });

  test("Factory's switch says that its count goes with it, and no other does", async () => {
    const page = await opened("appearance");

    const said = switches(page).flatMap((each) => {
      const about = each.getAttribute("aria-describedby");

      return about === null
        ? []
        : [
            [
              nameOf(each),
              document.querySelector(`[id="${about}"]`)?.textContent,
            ],
          ];
    });

    expect(said).toEqual([
      ["Factory", "Its count of agents that need you goes with it."],
    ]);
  });
});

describe("how the hub is set up", () => {
  test("Agent access says which setting opens nothing any more, and shows no other", async () => {
    settings = {
      ...SETTINGS,
      problems: {
        notices: [],
        tokens: ["HUB_READ_TOKEN no longer opens anything"],
      },
    };

    const page = await opened("agents");
    const said = rows(page);

    expect(said[0]).toBe("HUB_READ_TOKEN no longer opens anything.");
    expect(page.textContent).not.toContain("Not set");
  });

  test("Agent access asks for its two answers at once, and shows neither before the other", async () => {
    const { promise, resolve } = Promise.withResolvers<null>();

    slow = { path: "/api/agent-tokens", until: promise };
    settings = {
      ...SETTINGS,
      problems: { notices: [], tokens: ["HUB_READ_TOKEN opens nothing"] },
    };

    const page = await opened("agents");

    expect(asked.toSorted()).toContain("/api/agent-tokens");
    expect(asked.toSorted()).toContain("/api/settings");
    expect(rows(page)).toEqual([]);

    await settledStep(() => {
      resolve(null);
    });
    await settledStep();

    expect(rows(page).length).toBeGreaterThan(0);
  });

  test("People waits for its list, and shows nothing before it", async () => {
    const { promise, resolve } = Promise.withResolvers<null>();

    slow = { path: "/api/people", until: promise };

    const page = await opened("people");

    expect(asked).toContain("/api/people");
    expect(page.querySelector("[role=alert], button")).toBeNull();

    await settledStep(() => {
      resolve(null);
    });
    await settledStep();

    expect(page.querySelector("[role=alert]")).not.toBeNull();
  });

  test("Notices names the host they go to, and leads to the Marketplace to add more", async () => {
    expect(rows(await opened("notices"))[0]).toEndWith("hooks.example.com");

    settings = { ...SETTINGS, notices: null };

    const page = await opened("notices");

    expect(page.textContent).toContain("The hub’s settings name no webhook.");
    expect(
      page.querySelector('a[href="#/marketplace/notices"]')?.textContent
    ).toBe("Marketplace");
  });

  test("says where to change a setting by where the hub runs", async () => {
    const onWorker = await opened("notices");

    expect(onWorker.textContent).toContain("Worker");

    settings = { ...SETTINGS, runsOn: "machine" };

    const onMachine = await opened("notices");

    expect(onMachine.textContent).toContain("~/.config/devbox/hub/env");
  });

  test("a hub that does not answer can be asked again", async () => {
    settings = null;

    const page = await opened("general");

    expect(page.querySelector('[role="alert"]')).not.toBeNull();

    settings = SETTINGS;
    await settledStep(() => {
      button(page, "Try again")?.click();
    });

    expect(page.querySelector('[role="alert"]')).toBeNull();
    expect(page.textContent).toContain("https://hub.example.com");
  });
});
