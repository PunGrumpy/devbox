import { afterAll, afterEach, describe, expect, test } from "bun:test";
import { createECDH } from "node:crypto";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { act, useSyncExternalStore } from "react";
import type { Root } from "react-dom/client";

import type { Machine } from "@/lib/machines";
import type { Project } from "@/lib/projects";
import type { RepoSaid } from "@/lib/repo-look";

import { machine } from "./support/live-page";
import { project, release } from "./support/projects";
import { step } from "./support/step";

const SHOP = project("shop", {
  deployment: { kept: null, live: "1", next: null },
  releases: [release("1")],
});

const BLOG = project("blog", {
  sealTo: createECDH("prime256v1").generateKeys("base64url"),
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

const READ = {
  body: {
    branch: "main",
    dockerfile: true,
    env: ["DATABASE_URL", "SESSION_SECRET"],
    port: 8080,
  },
  status: 200,
};

interface Answer {
  readonly body: Partial<RepoSaid> | { readonly error: string };
  readonly status: number;
}

interface Answers {
  look: Answer;
}

const answers: Answers = { look: READ };
let refuseSecret = false;

const taking = (method: string, path: string) => {
  if (path === "/api/repo") {
    return answers.look;
  }

  if (path.endsWith("/project-secret")) {
    return refuseSecret
      ? { body: { error: "Its env file cannot be written." }, status: 502 }
      : { body: { name: "DATABASE_URL", project: "blog" }, status: 200 };
  }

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
const { LOOK_PAUSE_MS } = await import("@/lib/repo-look");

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
const DOMAIN = "Domain";
const DOMAINS = "Domains, one on each line";

const pause = async () => {
  await act(async () => {
    await Bun.sleep(LOOK_PAUSE_MS);
  });
  await settle();
};

const posted = () => sent.filter((each) => each.startsWith("POST"));

afterEach(async () => {
  await step(() => {
    root?.unmount();
  });
  document.body.replaceChildren();
  listed = [SHOP];
  refuse = false;
  refuseSecret = false;
  answers.look = READ;
  held = null;
  sent.length = 0;
});

afterAll(async () => {
  await GlobalRegistrator.unregister();
});

const EDGE = allowing("edge-7", "project", "project-log", "remove-project");

const typeRepo = async (address = "https://github.com/example/blog") => {
  await write(REPO, address);
  await pause();
};

const fill = async () => {
  await typeRepo();
  await write(DOMAIN, "blog.example.com");
};

const change = async (label: string, text: string) => {
  await step(() => {
    document
      .querySelector<HTMLButtonElement>(
        `[aria-label="Change ${label.toLowerCase()}"]`
      )
      ?.click();
  });
  await write(label, text);
};

const giveValue = async (text: string) => {
  await step(() => {
    const value = document.querySelector<HTMLInputElement>(
      'input[type="password"]'
    );

    if (value !== null) {
      value.value = text;
    }
  });
};

describe("setting a project up", () => {
  test("asks its machine for it, then goes on to its page and the deploy", async () => {
    await mount("#/projects/new", EDGE);
    await fill();
    await press("Deploy");

    expect(sent).toContain(
      `POST /api/machines/edge-7/project ${JSON.stringify({
        data: [],
        domains: ["blog.example.com"],
        health: "/",
        https: true,
        name: "blog",
        port: 8080,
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
    await press("Deploy");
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
    await typeRepo();
    await change("Port", "none");
    await press("Deploy");

    expect(posted()).toEqual([]);
    expect(document.activeElement).toBe(field(DOMAIN));
    expect(field(DOMAIN)?.getAttribute("aria-invalid")).toBe("true");
    expect(field("Port")?.getAttribute("aria-invalid")).toBe("true");
  });

  test("does not write over a project of the same name", async () => {
    await mount("#/projects/new", EDGE);
    await fill();
    await change(NAME, "shop");
    await press("Deploy");

    expect(sent.some((each) => each.startsWith("POST"))).toBe(false);
    expect(said()).toContain("That machine has a project of this name");
  });

  test("says what the machine refused it for, and keeps what was typed", async () => {
    refuse = true;
    await mount("#/projects/new", EDGE);
    await fill();
    await press("Deploy");

    expect(document.querySelector('[role="alert"]')?.textContent).toBe(REFUSED);
    expect(field(DOMAIN)?.value).toBe("blog.example.com");
    expect(button("Deploy")?.disabled).toBe(false);
  });

  test("starts on a machine that allows it, and says how another would", async () => {
    await mount("#/projects/new", allowing("core-4", "journal"), EDGE);
    await typeRepo();

    expect(said()).toContain("edge-7");
    expect(said()).not.toContain("does not allow project");
  });

  test("cannot be sent to a machine that does not allow it", async () => {
    await mount("#/projects/new", allowing("core-4", "journal"));
    await typeRepo();

    expect(button("Deploy")?.disabled).toBe(true);
    expect(said()).toContain("does not allow project");
    expect(said()).toContain("--ops journal,project");
  });

  test("says what a machine needs when none has a daemon", async () => {
    await mount("#/projects/new", machine("lab-3"));

    expect(said()).toContain("No machine here can run a project yet.");
  });
});

describe("a new project's repo", () => {
  test("is all the page asks for at first", async () => {
    await mount("#/projects/new", EDGE);

    expect(document.querySelectorAll("form input, form textarea")).toHaveLength(
      1
    );
    expect(field(REPO)).not.toBeNull();
    expect(button("Deploy")).toBeUndefined();
  });

  test("fills in the rest, and each can be changed in its place", async () => {
    await mount("#/projects/new", EDGE);
    await typeRepo();

    expect(sent).toContain(
      "GET /api/repo?url=https%3A%2F%2Fgithub.com%2Fexample%2Fblog"
    );
    expect(said()).toContain("Builds with the Dockerfile at its root.");
    expect(said()).toContain("Port8080");
    expect(field("Port")).toBeNull();

    await change("Port", "9000");

    expect(field("Port")?.value).toBe("9000");

    await step(() => {
      field("Port")?.dispatchEvent(new Event("focusout", { bubbles: true }));
    });

    expect(field("Port")).toBeNull();
    expect(said()).toContain("Port9000");
  });

  test("is read again on the branch the person asks for", async () => {
    await mount("#/projects/new", EDGE);
    await typeRepo("github.com/example/blog/tree/next/");

    expect(sent).toContain(
      "GET /api/repo?branch=next&url=https%3A%2F%2Fgithub.com%2Fexample%2Fblog"
    );

    await change("Branch", "beta");
    await pause();

    expect(sent.at(-1)).toContain("branch=beta");
  });

  test("gives a name that no project on the machine has", async () => {
    await mount("#/projects/new", EDGE);
    await typeRepo("https://github.com/example/shop");

    expect(said()).toContain("Nameshop-2");
  });

  test("says before the deploy that one with no Dockerfile would fail", async () => {
    answers.look = { ...READ, body: { ...READ.body, dockerfile: false } };
    await mount("#/projects/new", EDGE);
    await typeRepo();

    expect(said()).toContain(
      "No Dockerfile at the root of main, so a deploy would fail."
    );

    answers.look = READ;
    await press("look again");
    await pause();

    expect(said()).toContain("Builds with the Dockerfile at its root.");
  });

  test("that cannot be read stops nothing", async () => {
    answers.look = { body: { error: "Nothing is here." }, status: 404 };
    await mount("#/projects/new", EDGE);
    await fill();

    expect(said()).toContain("Check the rest by hand.");
    expect(button("Use its ssh address")).toBeUndefined();

    await press("Deploy");

    expect(posted()[0]).toContain('"port":3000');
  });

  test("that is private is one press from the address its machine takes", async () => {
    answers.look = {
      body: { error: "GitHub shows no public repo." },
      status: 404,
    };
    await mount("#/projects/new", EDGE);
    await typeRepo();
    await press("Use its ssh address");

    expect(field(REPO)?.value).toBe("git@github.com:example/blog.git");
    expect(said()).toContain("needs a deploy key");
    expect(document.activeElement).toBe(field(REPO));
  });

  test("is not needed for an image", async () => {
    await mount("#/projects/new", EDGE);
    await press("Use an image instead");

    expect(document.activeElement).toBe(field("Image"));

    await write("Image", "ghcr.io/example/blog:1.4");
    await write(DOMAIN, "blog.example.com");
    await press("Deploy");

    expect(posted()[0]).toContain(
      '"name":"blog","port":3000,"source":{"image":"ghcr.io/example/blog:1.4","kind":"image"}'
    );
  });
});

describe("a new project's secrets", () => {
  const HOLDS = allowing("edge-7", "project", "project-secret");

  test("follow it to its machine, sealed, without the ones left empty", async () => {
    await mount("#/projects/new", HOLDS);
    await fill();
    await giveValue("made-up-value");
    await press("Deploy");

    const [asked = "", secret = "", ...more] = posted();

    expect(asked).toStartWith("POST /api/machines/edge-7/project ");
    expect(secret).toStartWith(
      'POST /api/machines/edge-7/project-secret {"name":"DATABASE_URL"'
    );
    expect(more).toEqual([]);
    expect(sent.join("\n")).not.toContain("made-up-value");
    expect(window.location.hash).toBe("#/projects/edge-7/blog");
  });

  test("that its machine refused are said, with the way to the project", async () => {
    refuseSecret = true;
    await mount("#/projects/new", HOLDS);
    await fill();
    await giveValue("made-up-value");
    await press("Deploy");

    expect(document.querySelector('[role="alert"]')?.textContent).toBe(
      "It deploys without DATABASE_URL. Its env file cannot be written. Open blog"
    );
    expect(button("Deploy")?.disabled).toBe(true);
    expect(window.location.hash).toBe("#/projects/new");
  });

  test("are offered a few at a time", async () => {
    const env = Array.from({ length: 9 }, (_, index) => `KEY_${index}`);

    answers.look = { ...READ, body: { ...READ.body, env } };
    await mount("#/projects/new", HOLDS);
    await typeRepo();

    expect(document.querySelectorAll('input[type="password"]')).toHaveLength(6);

    await press("Show 3 more the repo names");

    expect(document.querySelectorAll('input[type="password"]')).toHaveLength(9);
    expect(button("Show 3 more the repo names")).toBeUndefined();
  });

  test("are only named where the page cannot write them", async () => {
    await mount("#/projects/new", EDGE);
    await typeRepo();

    expect(document.querySelector('input[type="password"]')).toBeNull();
    expect(said()).toContain(
      "Its example env file names DATABASE_URL, SESSION_SECRET."
    );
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
    expect(field("Port")?.value).toBe("8080");
    expect(said()).toContain("For a machine behind another proxy");
    expect(said()).toContain(
      "It was last set to this in release 2, which failed. Visitors keep release 1"
    );
  });

  test("starts from what the hub lists, and keeps its name and machine", async () => {
    await mount("#/projects/edge-7/shop/change", EDGE);

    expect(field(NAME)).toBeNull();
    expect(said()).toContain("Nameshop");
    expect(said()).toContain("Machineedge-7");
    expect(field(DOMAINS)?.value).toBe(
      SHOP.domains.map(({ name }) => name).join("\n")
    );
    expect(button("Change and deploy")?.disabled).toBe(false);
  });

  test("does not undo what someone else changed since it was opened", async () => {
    await mount("#/projects/edge-7/shop/change", EDGE);
    await write("Checked at", "/up");

    listed = [{ ...SHOP, spec: { ...SHOP.spec, port: 8080 } }];
    await act(async () => {
      await projectsStore.refresh();
    });

    expect(said()).toContain("shop was changed since you opened this.");
    expect(button("Change and deploy")?.disabled).toBe(true);

    await press("Start again from that");

    expect(field("Port")?.value).toBe("8080");
    expect(field("Checked at")?.value).toBe("/healthz");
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
