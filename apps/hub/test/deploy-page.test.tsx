import { afterAll, afterEach, describe, expect, test } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { act, useSyncExternalStore } from "react";
import type { Root } from "react-dom/client";

import type { Machine } from "@/lib/machines";
import { isThing, placesOf } from "@/lib/places";
import type { Project } from "@/lib/projects";

import { agree, question } from "./support/buttons";
import { allowing } from "./support/machine";
import { project, release } from "./support/projects";
import { settle, step } from "./support/step";

const SHOP = project("shop", {
  deployment: { kept: "2", live: "3", next: null },
  releases: [release("3"), release("2")],
});

const DEPLOYING = {
  ...SHOP,
  deployment: { kept: "2", live: "3", next: "4" },
  releases: [
    release("4", {
      askedAt: "2026-12-02T11:00:00Z",
      endedAt: null,
      outcome: "deploying",
      step: "check",
    }),
    ...SHOP.releases,
  ],
} satisfies Project;

interface Refusal {
  readonly error: string;
}

interface Taken {
  readonly project: string;
  readonly release: string;
}

interface Answers {
  readonly deploy: { readonly body: Refusal | Taken; readonly status: number };
  readonly now: Project;
}

const TAKEN = {
  deploy: { body: { project: "shop", release: "4" }, status: 202 },
  now: DEPLOYING,
} satisfies Answers;

let answers: Answers = TAKEN;
let taken = false;
let isUnread = false;
const sent: string[] = [];

const answerTo = (path: string) => {
  if (path === "/api/projects" && isUnread) {
    return { body: { error: "The hub restarts." }, status: 503 };
  }

  if (path === "/api/projects") {
    return { body: { projects: [taken ? answers.now : SHOP] }, status: 200 };
  }

  return path.endsWith("/deploy")
    ? answers.deploy
    : {
        body: {
          cut: false,
          lines: ["Checking /healthz on port 3000"],
          log: "deploy",
          release: "4",
        },
        status: 200,
      };
};

GlobalRegistrator.register({
  settings: {
    fetch: {
      interceptor: {
        beforeAsyncRequest: async ({ request, window }) => {
          const { pathname, search } = new URL(request.url);
          const said = request.method === "POST" ? await request.text() : "";

          sent.push(`${request.method} ${pathname}${search} ${said}`.trim());

          const { body, status } = answerTo(pathname);

          taken ||= status === 202;

          return new window.Response(JSON.stringify(body), {
            headers: { "content-type": "application/json" },
            status,
          });
        },
      },
    },
  },
  url: "https://hub.example.com/",
});

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const { createRoot } = await import("react-dom/client");
const { Projects } = await import("@/components/projects");
const { projectsStore } = await import("@/lib/projects-store");
const { parseRoute, router } = await import("@/lib/route");

const NOW = Date.parse("2026-12-02T12:00:00Z");

const AT = "#/projects/edge-7/shop";

const markAt = (address: string) => {
  const route = parseRoute(address);

  return isThing(route)
    ? placesOf(route, { machines: [], projects: [DEPLOYING] }).places.find(
        ({ key }) => key === "releases"
      )?.mark
    : undefined;
};

const Page = ({ on }: { on: Machine }) => {
  const route = useSyncExternalStore(router.subscribe, router.getRoute);

  const state = useSyncExternalStore(
    projectsStore.subscribe,
    projectsStore.getState
  );

  return route.kind === "project" ? (
    <Projects
      hub={null}
      now={NOW}
      onRetry={() => {}}
      route={route}
      snapshot={{ cloudflare: null, machines: [on] }}
      state={state}
    />
  ) : null;
};

let root: Root | null = null;

const mount = async (on: Machine, at = AT) => {
  window.location.hash = at;
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);

  await step(() => {
    root?.render(<Page on={on} />);
  });
  await settle();
};

const shown = () =>
  document.querySelector('section[id^="place-"]:not([hidden])') ??
  document.body;

const said = () => shown().textContent;

const button = (name: string) =>
  [...shown().querySelectorAll("button")].findLast(
    ({ firstElementChild, textContent }) =>
      (firstElementChild?.textContent ?? textContent) === name
  );

const waits = (name: string) =>
  button(name)?.getAttribute("aria-disabled") === "true";

const press = async (name: string) => {
  await step(() => {
    button(name)?.focus();
    button(name)?.click();
  });
  await settle();
};

afterEach(async () => {
  await step(() => {
    root?.unmount();
  });
  document.body.replaceChildren();
  answers = TAKEN;
  taken = false;
  isUnread = false;
  sent.length = 0;
});

afterAll(async () => {
  await GlobalRegistrator.unregister();
});

const becomes = async (now: Project) => {
  taken = true;
  answers = { ...TAKEN, now };
  await act(async () => {
    await projectsStore.refresh();
  });
};

const ENDED = {
  ...SHOP,
  deployment: { kept: "3", live: "4", next: null },
  releases: [release("4"), ...SHOP.releases],
} satisfies Project;

const ENDED_AGAIN = {
  ...SHOP,
  deployment: { kept: "4", live: "5", next: null },
  releases: [release("5"), ...ENDED.releases],
} satisfies Project;

describe("Deploy", () => {
  test("asks for the newest version, then shows the deploy its machine is at", async () => {
    await mount(allowing("edge-7", "deploy", "project-log"));
    await press("Deploy");

    expect(sent).toContain(
      'POST /api/machines/edge-7/deploy {"project":"shop"}'
    );
    expect(said()).toContain("Deploying release 4");
    expect(said()).toContain("Visitors still get release 3, until the switch.");
    expect(said()).toContain("Checking /healthz on port 3000");
    expect(
      document.querySelector('[aria-current="step"]')?.textContent
    ).toContain("Check");
  });

  test("waits, with Roll back, while a deploy is on its way, and says why", async () => {
    await mount(allowing("edge-7", "deploy", "project-log"));
    await press("Deploy");

    expect(waits("Deploy")).toBe(true);
    expect(waits("Roll back")).toBe(true);
    expect(said()).toContain("One deploy at a time.");

    const before = sent.filter((each) => each.startsWith("POST"));
    await press("Deploy");
    await press("Roll back");

    expect(sent.filter((each) => each.startsWith("POST"))).toEqual(before);
    expect(question()).toBeNull();
  });

  test.each(["Deploy", "Roll back"])(
    "%s keeps the focus from its press until the deploy has ended",
    async (name) => {
      await mount(allowing("edge-7", "deploy", "project-log"));
      await press(name);

      if (name === "Roll back") {
        await agree();
      }

      expect(sent.some((each) => each.startsWith("POST"))).toBe(true);
      expect(said()).toContain("One deploy at a time.");
      expect(document.activeElement).toBe(button(name) ?? null);
      expect(button(name)?.disabled).toBe(false);

      await becomes(ENDED);

      expect(document.activeElement).toBe(button(name) ?? null);
      expect(waits(name)).toBe(false);
    }
  );

  test("leaves the focus where the person went while it was on its way", async () => {
    await mount(allowing("edge-7", "deploy", "project-log"));
    await press("Deploy");

    const field = document.createElement("input");
    document.body.append(field);
    await step(() => {
      field.focus();
    });
    await becomes(ENDED);

    expect(document.activeElement).toBe(field);
  });

  test("says the hub's own words when it is refused, and can be pressed again", async () => {
    const error = "Docker does not answer on edge-7, so it runs no projects.";

    answers = { ...TAKEN, deploy: { body: { error }, status: 409 } };
    await mount(allowing("edge-7", "deploy", "project-log"));
    await press("Deploy");

    expect(document.querySelector('[role="alert"]')?.textContent).toBe(error);
    expect(waits("Deploy")).toBe(false);
  });

  test("says no more why one was refused once a newer one has ended", async () => {
    const error = "The hub restarts.";

    answers = { ...TAKEN, deploy: { body: { error }, status: 503 } };
    await mount(allowing("edge-7", "deploy", "project-log"));
    await press("Deploy");

    expect(said()).toContain(error);

    await becomes({
      ...SHOP,
      deployment: { kept: "3", live: "4", next: null },
      releases: [release("4"), ...SHOP.releases],
    });

    expect(said()).not.toContain(error);
  });

  test("still says why yours was refused while somebody else's deploy goes", async () => {
    const error = "edge-7 is already deploying that project.";

    answers = {
      deploy: { body: { error }, status: 409 },
      now: DEPLOYING,
    };
    await mount(allowing("edge-7", "deploy", "project-log"));
    await press("Deploy");
    await becomes(DEPLOYING);

    expect(said()).toContain("Deploying release 4");
    expect(said()).toContain(error);
  });

  test("still says why yours was refused where the page had missed an earlier release", async () => {
    const error = "This takes the role of member.";

    answers = {
      deploy: { body: { error }, status: 403 },
      now: {
        ...SHOP,
        deployment: { kept: "3", live: "4", next: null },
        releases: [release("4"), ...SHOP.releases],
      },
    };
    await mount(allowing("edge-7", "deploy", "project-log"));
    taken = true;
    await press("Deploy");

    expect(said()).toContain(error);

    await becomes({
      ...SHOP,
      deployment: { kept: "4", live: "5", next: null },
      releases: [release("5"), release("4"), ...SHOP.releases],
    });

    expect(said()).not.toContain(error);
  });

  test.each([
    ["the hub refused", "This takes the role of member.", 403],
    ["had no answer", "edge-7 did not start the deploy.", 502],
  ])(
    "still says why one that %s did not start, when the read after it fails and the next has an earlier release",
    async (_, error, status) => {
      answers = { deploy: { body: { error }, status }, now: ENDED };
      await mount(allowing("edge-7", "deploy", "project-log"));
      isUnread = true;
      await press("Deploy");
      isUnread = false;
      await becomes(ENDED);

      expect(said()).toContain(error);

      await becomes(ENDED_AGAIN);

      expect(said()).not.toContain(error);
    }
  );

  test("takes back that it did not start once the page shows the deploy", async () => {
    answers = {
      deploy: {
        body: { error: "edge-7 did not start the deploy." },
        status: 502,
      },
      now: DEPLOYING,
    };
    await mount(allowing("edge-7", "deploy", "project-log"));
    await press("Deploy");

    expect(said()).toContain("did not start the deploy");

    await becomes(DEPLOYING);

    expect(said()).toContain("Deploying release 4");
    expect(said()).not.toContain("did not start the deploy");
  });

  test("shows how far it is even where the page may not read what it says", async () => {
    await mount(allowing("edge-7", "deploy"));
    await press("Deploy");

    expect(said()).toContain("Deploying release 4");
    expect(sent.some((each) => each.includes("project-log"))).toBe(false);
    expect(said()).toContain(
      "writing a project's secrets or backing a project up"
    );
  });
});

describe("a release that fails after one the page followed", () => {
  test("is the one it shows", async () => {
    await mount(allowing("edge-7", "deploy"));
    await press("Deploy");
    await becomes({
      ...SHOP,
      deployment: { kept: "3", live: "4", next: null },
      releases: [
        release("5", { outcome: "failed", step: "check" }),
        release("4"),
        ...SHOP.releases,
      ],
    });

    expect(said()).toContain("Release 5 failed");
  });
});

describe("Roll back", () => {
  test("asks no more once the release it named is not the one kept, and deploys nothing", async () => {
    await mount(allowing("edge-7", "deploy"));
    await press("Roll back");

    expect(question()).not.toBeNull();

    await becomes({ ...SHOP, deployment: { ...SHOP.deployment, kept: null } });

    expect(question()).toBeNull();
    expect(button("Roll back")).toBeUndefined();

    await becomes(SHOP);

    expect(question()).toBeNull();
    expect(sent.some((each) => each.startsWith("POST"))).toBe(false);
  });

  test("asks first, and then names the release its machine kept", async () => {
    answers = {
      ...TAKEN,
      now: {
        ...SHOP,
        deployment: { kept: "2", live: "3", next: "4" },
        releases: [
          release("4", {
            back: "2",
            endedAt: null,
            outcome: "deploying",
            step: "start",
          }),
          ...SHOP.releases,
        ],
      },
    };
    await mount(allowing("edge-7", "deploy", "project-log"));
    await press("Roll back");

    expect(question()?.textContent).toContain(
      "Send the visitors of shop back to release 2"
    );
    expect(sent.some((each) => each.startsWith("POST"))).toBe(false);

    await agree();

    expect(sent).toContain(
      'POST /api/machines/edge-7/deploy {"project":"shop","release":"2"}'
    );
    expect(said()).toContain("Rolling back to release 2");
    expect(said()).toContain("Nothing to build");
    expect(said()).toContain("Release 4Back to release 2");
  });
});

describe("a machine that takes no deploys from the hub", () => {
  test("has neither button, and says how root allows them", async () => {
    await mount(allowing("edge-7", "journal"));

    expect(button("Deploy")).toBeUndefined();
    expect(button("Roll back")).toBeUndefined();
    expect(said()).toContain(
      "does not allow setting up a project, removing a project, deploying, reading what a project printed, writing a project's secrets or backing a project up"
    );
    expect(said()).toContain(
      "--ops journal,project,remove-project,deploy,project-log,project-secret,backup-project"
    );
  });
});

const reads = () => sent.filter((each) => each.includes("project-log"));

const open = async (at: string) => {
  await step(() => {
    window.location.hash = at;
  });
  await settle();
};

const link = (name: string) =>
  [...shown().querySelectorAll("a")].find(
    (each) => (each.getAttribute("aria-label") ?? each.textContent) === name
  );

describe("the Logs tab", () => {
  test("reads what the app prints once it opens, and again when asked", async () => {
    await mount(allowing("edge-7", "project-log"));

    expect(reads()).toEqual([]);

    await open(`${AT}/logs`);

    expect(reads()).toHaveLength(1);
    expect(reads().at(0)).toContain("log=app");
    expect(said()).toContain("Checking /healthz on port 3000");

    await press("Read again");

    expect(reads()).toHaveLength(2);
  });

  test("reads the deploy of the release its address names, which a row of Releases links to", async () => {
    await mount(allowing("edge-7", "project-log"), `${AT}/releases`);

    const to = link("View the log of release 2")?.getAttribute("href") ?? "";

    expect(parseRoute(to)).toEqual({
      kind: "project",
      machine: "edge-7",
      name: "shop",
      release: "2",
      tab: "logs",
    });

    await open(to);

    expect(reads()).toHaveLength(1);
    expect(reads().at(0)).toContain("log=deploy");
    expect(reads().at(0)).toContain("release=2");
  });

  test("says so when its machine no longer has the release, and reads the app instead", async () => {
    await mount(allowing("edge-7", "project-log"), `${AT}/logs?release=1`);

    expect(said()).toContain("edge-7 no longer has release 1.");
    expect(reads().at(0)).toContain("log=app");
  });

  test("reads nothing where its machine does not allow it, and says how root does", async () => {
    await mount(allowing("edge-7", "deploy"), `${AT}/logs`);

    expect(reads()).toEqual([]);
    expect(said()).toContain("does not allow reading what a project printed");
    expect(said()).not.toContain("removing a project");
  });
});

describe("a project's Releases", () => {
  test("goes back to the kept release, and then shows it on its way", async () => {
    await mount(allowing("edge-7", "deploy"), `${AT}/releases`);
    await press("Roll back");

    expect(question()?.textContent).toContain(
      "Send the visitors of shop back to release 2"
    );

    await agree();

    expect(sent).toContain(
      'POST /api/machines/edge-7/deploy {"project":"shop","release":"2"}'
    );
    expect(router.getRoute()).toEqual({
      kind: "project",
      machine: "edge-7",
      name: "shop",
      tab: "overview",
    });
  });

  test("have a mark in the sidebar while a deploy runs and another place shows", () => {
    expect(markAt(`${AT}/data`)).toEqual({
      look: "going",
      said: "a deploy is on its way",
    });
    expect(markAt(AT)).toBeNull();
  });
});
