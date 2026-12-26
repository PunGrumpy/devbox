import { afterAll, afterEach, describe, expect, test } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { act, useSyncExternalStore } from "react";
import type { Root } from "react-dom/client";

import type { Machine } from "@/lib/machines";
import type { Project } from "@/lib/projects";

import { machine } from "./support/live-page";
import { project, release } from "./support/projects";
import { step } from "./support/step";

const SHOP = project("shop", {
  deployment: { kept: null, live: "1", next: null },
  releases: [release("1")],
});

const BLOG = project("blog", {
  deployment: { kept: null, live: null, next: "1" },
  releases: [
    release("1", {
      askedAt: "2026-12-02T11:00:00Z",
      endedAt: null,
      outcome: "deploying",
      step: "build",
    }),
  ],
}) satisfies Project;

const REFUSED = "Another project has that domain already.";

let refuse = false;
let listed: readonly Project[] = [SHOP];
const sent: string[] = [];
let held: Promise<unknown> | null = null;

const taking = (method: string, path: string) => {
  if (path === "/api/projects") {
    return { body: { projects: listed }, status: 200 };
  }

  if (method !== "GET" && refuse) {
    return { body: { error: REFUSED }, status: 409 };
  }

  if (method === "DELETE") {
    listed = [];

    return { body: { removed: "shop" }, status: 200 };
  }

  if (method === "POST") {
    listed = [BLOG, SHOP];

    return { body: { project: "blog", release: "1" }, status: 202 };
  }

  return {
    body: {
      cut: false,
      lines: ["Building the Dockerfile"],
      log: "deploy",
      release: "1",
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

          if (request.method === "POST") {
            await held;
          }

          const { body, status } = taking(request.method, pathname);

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
const { router } = await import("@/lib/route");
const { projectsStore } = await import("@/lib/projects-store");

const NOW = Date.parse("2026-12-02T12:00:00Z");

const allowing = (name: string, ...ops: readonly string[]) =>
  machine(name, {
    host: {
      disks: [],
      ops: [...ops],
      ports: [],
      processes: [],
      receivedAt: "2026-12-02T12:00:00Z",
      root: true,
      services: [],
      swap: null,
      updates: null,
    },
  });

const Page = ({ on }: { on: readonly Machine[] }) => {
  const route = useSyncExternalStore(router.subscribe, router.getRoute);

  const state = useSyncExternalStore(
    projectsStore.subscribe,
    projectsStore.getState
  );

  return route.kind === "project" ||
    route.kind === "project-form" ||
    route.kind === "projects" ? (
    <Projects
      hub={null}
      now={NOW}
      onRetry={() => {}}
      route={route}
      snapshot={{ cloudflare: null, machines: [...on] }}
      state={state}
    />
  ) : null;
};

let root: Root | null = null;

const ANSWERED_MS = 20;

const settle = async () => {
  await act(async () => {
    await Bun.sleep(ANSWERED_MS);
  });
};

const mount = async (hash: string, ...on: readonly Machine[]) => {
  window.location.hash = hash;
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);

  await step(() => {
    root?.render(<Page on={on} />);
  });
  await settle();
};

const said = () => document.body.textContent;

const button = (name: string) =>
  [...document.querySelectorAll("button")].findLast(
    ({ firstElementChild, textContent }) =>
      (firstElementChild?.textContent ?? textContent) === name
  );

const press = async (name: string) => {
  await step(() => {
    button(name)?.click();
  });
  await settle();
};

const field = (label: string) =>
  [...document.querySelectorAll<HTMLInputElement>("input, textarea")].find(
    ({ id }) =>
      document.querySelector(`label[for="${id}"]`)?.textContent === label
  ) ?? null;

const write = async (label: string, text: string) => {
  await step(() => {
    const input = field(label);

    if (input === null) {
      return;
    }

    Object.getOwnPropertyDescriptor(
      Object.getPrototypeOf(input),
      "value"
    )?.set?.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
};

const NAME = "Name";
const REPO = "Repo";
const DOMAINS = "Domains, one on each line";

afterEach(async () => {
  await step(() => {
    root?.unmount();
  });
  document.body.replaceChildren();
  listed = [SHOP];
  refuse = false;
  held = null;
  sent.length = 0;
});

afterAll(async () => {
  await GlobalRegistrator.unregister();
});

const EDGE = allowing("edge-7", "project", "project-log", "remove-project");

const fill = async () => {
  await write(NAME, "blog");
  await write(REPO, "https://github.com/example/blog");
  await write(DOMAINS, "blog.example.com");
};

describe("setting a project up", () => {
  test("asks its machine for it, then goes on to its page and the deploy", async () => {
    await mount("#/projects/new", EDGE);
    await fill();
    await press("Set up and deploy");

    expect(sent).toContain(
      `POST /api/machines/edge-7/project ${JSON.stringify({
        data: [],
        domains: ["blog.example.com"],
        health: "/healthz",
        https: true,
        name: "blog",
        port: 3000,
        source: {
          branch: "main",
          follow: false,
          kind: "repo",
          url: "https://github.com/example/blog",
        },
      })}`
    );
    expect(window.location.hash).toBe("#/projects/edge-7/blog");
    expect(said()).toContain("Deploying release 1");
  });

  test("leaves the person where they went while it was asked", async () => {
    const answer = Promise.withResolvers<null>();

    held = answer.promise;
    await mount("#/projects/new", EDGE);
    await fill();
    await press("Set up and deploy");
    await step(() => {
      router.navigate({ kind: "projects" });
    });
    answer.resolve(null);
    await settle();

    expect(sent.some((each) => each.startsWith("POST"))).toBe(true);
    expect(window.location.hash).toBe("#/projects");
  });

  test("sends nothing while a field has to change, and goes to the first of them", async () => {
    await mount("#/projects/new", EDGE);
    await write(NAME, "blog");
    await press("Set up and deploy");

    expect(sent.some((each) => each.startsWith("POST"))).toBe(false);
    expect(document.activeElement).toBe(field(REPO));
    expect(field(REPO)?.getAttribute("aria-invalid")).toBe("true");
    expect(field(NAME)?.getAttribute("aria-invalid")).toBe("false");
  });

  test("does not write over a project of the same name", async () => {
    await mount("#/projects/new", EDGE);
    await fill();
    await write(NAME, "shop");
    await press("Set up and deploy");

    expect(sent.some((each) => each.startsWith("POST"))).toBe(false);
    expect(said()).toContain("That machine has a project of this name");
  });

  test("says what the machine refused it for, and keeps what was typed", async () => {
    refuse = true;
    await mount("#/projects/new", EDGE);
    await fill();
    await press("Set up and deploy");

    expect(document.querySelector('[role="alert"]')?.textContent).toBe(REFUSED);
    expect(field(NAME)?.value).toBe("blog");
    expect(button("Set up and deploy")?.disabled).toBe(false);
  });

  test("starts on a machine that allows it, and says how another would", async () => {
    await mount("#/projects/new", allowing("core-4", "journal"), EDGE);

    expect(said()).toContain("edge-7");
    expect(said()).not.toContain("does not allow project");
  });

  test("cannot be sent to a machine that does not allow it", async () => {
    await mount("#/projects/new", allowing("core-4", "journal"));

    expect(button("Set up and deploy")?.disabled).toBe(true);
    expect(said()).toContain("does not allow project");
    expect(said()).toContain("--ops journal,project");
  });

  test("says what a machine needs when none has a daemon", async () => {
    await mount("#/projects/new", machine("lab-3"));

    expect(said()).toContain("No machine here can run a project yet.");
  });
});

describe("changing a project", () => {
  test("starts from what it was last set to, though that failed and visitors have another", async () => {
    listed = [
      project("shop", {
        releases: [
          release("2", { outcome: "failed", step: "check" }),
          release("1"),
        ],
        spec: {
          ...SHOP.spec,
          domains: ["new.shop.example.com"],
          https: false,
          port: 8080,
        },
      }),
    ];
    await mount("#/projects/edge-7/shop/change", EDGE);

    expect(field(DOMAINS)?.value).toBe("new.shop.example.com");
    expect(field("Port its container listens on")?.value).toBe("8080");
    expect(said()).toContain("For a machine behind another proxy");
    expect(said()).toContain(
      "It was last set to this in release 2, which failed. Visitors keep release 1"
    );
  });

  test("starts from what the hub lists, and keeps its name and machine", async () => {
    await mount("#/projects/edge-7/shop/change", EDGE);

    expect(field(NAME)).toBeNull();
    expect(said()).toContain("shop on edge-7");
    expect(field(DOMAINS)?.value).toBe(
      SHOP.domains.map(({ name }) => name).join("\n")
    );
    expect(button("Change and deploy")?.disabled).toBe(false);
  });

  test("does not undo what someone else changed since it was opened", async () => {
    await mount("#/projects/edge-7/shop/change", EDGE);
    await write("Path that answers once it is up", "/up");

    listed = [{ ...SHOP, spec: { ...SHOP.spec, port: 8080 } }];
    await act(async () => {
      await projectsStore.refresh();
    });

    expect(said()).toContain("shop was changed since you opened this.");
    expect(button("Change and deploy")?.disabled).toBe(true);

    await press("Start again from that");

    expect(field("Port its container listens on")?.value).toBe("8080");
    expect(field("Path that answers once it is up")?.value).toBe("/healthz");
    expect(said()).not.toContain("was changed since");
    expect(document.activeElement).toBe(button("Change and deploy") ?? null);
  });

  test("goes on when all that changed is how the project does", async () => {
    await mount("#/projects/edge-7/shop/change", EDGE);

    listed = [{ ...SHOP, running: false, spec: { ...SHOP.spec } }];
    await act(async () => {
      await projectsStore.refresh();
    });

    expect(said()).not.toContain("was changed since");
    expect(button("Change and deploy")?.disabled).toBe(false);
  });

  test("waits while a deploy is on its way", async () => {
    listed = [BLOG];
    await mount("#/projects/edge-7/blog/change", EDGE);

    expect(button("Change and deploy")?.disabled).toBe(true);
    expect(said()).toContain("A change can start once it ends.");
  });

  test("says when the hub knows no such project", async () => {
    await mount("#/projects/edge-7/ghost/change", EDGE);

    expect(said()).toContain("no project named ghost on edge-7");
  });
});

describe("removing a project", () => {
  test("asks first, then leaves for the list, which has it no more", async () => {
    await mount("#/projects/edge-7/shop", EDGE);
    await press("Remove");

    expect(said()).toContain("Remove shop from edge-7?");
    expect(sent.some((each) => each.startsWith("DELETE"))).toBe(false);

    await press("Remove");

    expect(sent).toContain("DELETE /api/machines/edge-7/project?project=shop");
    expect(window.location.hash).toBe("#/projects");
    expect(said()).toContain("No projects yet.");
  });

  test("says why it was refused, and stays", async () => {
    refuse = true;
    await mount("#/projects/edge-7/shop", EDGE);
    await press("Remove");
    await press("Remove");

    expect(document.querySelector('[role="alert"]')?.textContent).toBe(REFUSED);
    expect(window.location.hash).toBe("#/projects/edge-7/shop");
  });

  test("waits while a deploy is on its way", async () => {
    listed = [BLOG];
    await mount("#/projects/edge-7/blog", EDGE);

    expect(button("Remove")?.disabled).toBe(true);
  });

  test("is not there on a machine that does not allow it, and the page says how", async () => {
    await mount("#/projects/edge-7/shop", allowing("edge-7", "project"));

    expect(button("Remove")).toBeUndefined();
    expect(said()).toContain(
      "does not allow remove-project, deploy, project-log, project-secret or backup-project"
    );
    expect(said()).not.toContain("Remove this project");
  });
});
