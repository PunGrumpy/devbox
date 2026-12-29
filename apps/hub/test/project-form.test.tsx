import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  jest,
  test,
} from "bun:test";
import { createECDH } from "node:crypto";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { act, useSyncExternalStore } from "react";
import type { Root } from "react-dom/client";

import type { Machine } from "@/lib/machines";
import type { Project } from "@/lib/projects";
import type { RepoSaid } from "@/lib/repo-look";

import { allowing, machine } from "./support/machine";
import { project, release } from "./support/projects";
import { settle, step } from "./support/step";
import { endVisits, visit } from "./support/visit";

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

let refuse: { readonly error: string; readonly status: number } | null = null;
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
  readonly at: Map<string, Answer>;
  look: Answer;
}

const answers: Answers = { at: new Map(), look: READ };
let refuseSecret = false;

const taking = (method: string, path: string, repo: string) => {
  if (path === "/api/repo") {
    return answers.at.get(repo) ?? answers.look;
  }

  if (path.endsWith("/project-secret")) {
    return refuseSecret
      ? { body: { error: "Its env file cannot be written." }, status: 502 }
      : { body: { name: "DATABASE_URL", project: "blog" }, status: 200 };
  }

  if (path === "/api/projects") {
    return { body: { projects: listed }, status: 200 };
  }

  if (method !== "GET" && refuse !== null) {
    return { body: { error: refuse.error }, status: refuse.status };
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
          const { pathname, search, searchParams } = new URL(request.url);
          const said = request.method === "POST" ? await request.text() : "";

          sent.push(`${request.method} ${pathname}${search} ${said}`.trim());

          if (request.method === "POST") {
            await held;
          }

          const { body, status } = taking(
            request.method,
            pathname,
            searchParams.get("url") ?? ""
          );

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
const { PLAIN_BRANCH_UNTIL } = await import("@/lib/project-spec");
const { LOOK_PAUSE_MS } = await import("@/lib/repo-look");
const { UnwrittenSecrets } = await import("@/components/unwritten");
const { unwrittenStore } = await import("@/lib/unwritten");

const NOW = Date.parse("2026-12-02T12:00:00Z");

const Page = ({ on }: { on: readonly Machine[] }) => {
  const route = useSyncExternalStore(router.subscribe, router.getRoute);

  const state = useSyncExternalStore(
    projectsStore.subscribe,
    projectsStore.getState
  );

  return (
    <>
      <UnwrittenSecrets />
      {route.kind === "project" ||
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
      ) : null}
    </>
  );
};

let root: Root | null = null;

const report = async (...on: readonly Machine[]) => {
  await step(() => {
    root?.render(<Page on={on} />);
  });
};

const mount = async (hash: string, ...on: readonly Machine[]) => {
  window.location.hash = hash;
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await report(...on);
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
    button(name)?.focus();
    button(name)?.click();
  });
  await settle();
};

const becomes = async (next: Project) => {
  listed = [next];
  await act(async () => {
    await projectsStore.refresh();
  });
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
  await step(() => {
    jest.advanceTimersByTime(LOOK_PAUSE_MS);
  });
  await settle();
};

const posted = () => sent.filter((each) => each.startsWith("POST"));

let person = "";

beforeEach(() => {
  person = crypto.randomUUID();
  jest.useFakeTimers();
});

afterEach(async () => {
  await step(() => {
    root?.unmount();
  });
  jest.useRealTimers();
  document.body.replaceChildren();
  endVisits();
  listed = [SHOP];
  refuse = null;
  answers.at.clear();
  unwrittenStore.drop({ machine: "edge-7", name: "blog" });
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

const valueField = () =>
  document.querySelector<HTMLInputElement>('input[type="password"]');

const giveValue = async (text: string) => {
  await step(() => {
    const value = valueField();

    if (value !== null) {
      Object.getOwnPropertyDescriptor(
        Object.getPrototypeOf(value),
        "value"
      )?.set?.call(value, text);
      value.dispatchEvent(new Event("input", { bubbles: true }));
    }
  });
};

const pasteValue = async (text: string) => {
  const clipboardData = new DataTransfer();

  clipboardData.setData("text", text);
  await step(() => {
    valueField()?.dispatchEvent(
      new ClipboardEvent("paste", {
        clipboardData,
        bubbles: true,
        cancelable: true,
      })
    );
  });
};

const enter = async () => {
  await step(() => {
    document.querySelector("form")?.requestSubmit();
  });
  await settle();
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

  test("sends no branch its machine is too old to take, and says what to do", async () => {
    await mount("#/projects/new", {
      ...EDGE,
      daemon: { version: PLAIN_BRANCH_UNTIL },
    });
    await fill();
    await change("Branch", "fix/#1284-login");
    await press("Deploy");

    expect(posted()).toEqual([]);
    expect(document.activeElement).toBe(field("Branch"));
    expect(field("Branch")?.getAttribute("aria-invalid")).toBe("true");
    expect(said()).toContain(
      "devbox on edge-7 is too old to take # in a branch."
    );

    await report({ ...EDGE, daemon: { version: "0.3.0" } });
    await pause();
    await press("Deploy");

    expect(said()).not.toContain("too old");
    expect(posted()[0]).toContain('"branch":"fix/#1284-login"');
  });

  test("says nothing of the branch where the machine takes no project at all", async () => {
    await mount("#/projects/new", allowing("core-4", "journal"));
    await typeRepo("https://github.com/example/blog/tree/feature/c++-build");

    expect(field("Branch")).toBeNull();
    expect(said()).not.toContain("too old");
    expect(said()).toContain("core-4 does not allow");
  });

  test("does not write over a project of the same name", async () => {
    await mount("#/projects/new", EDGE);
    await fill();
    await change(NAME, "shop");
    await press("Deploy");

    expect(sent.some((each) => each.startsWith("POST"))).toBe(false);
    expect(said()).toContain("That machine has a project of this name");
  });

  test("keeps its name for a second try, once the first may have started", async () => {
    refuse = { error: "It did not answer in time.", status: 504 };
    await mount("#/projects/new", EDGE);
    await fill();
    await press("Deploy");

    expect(said()).toContain("It did not answer in time.");

    listed = [BLOG, SHOP];
    await act(async () => {
      await projectsStore.refresh();
    });

    expect(field(NAME)?.value).toBe("blog");
    expect(said()).toContain("That machine has a project of this name");

    await press("Deploy");

    expect(posted()).toHaveLength(1);
  });

  test("says what the machine refused it for, and keeps what was typed", async () => {
    refuse = { error: REFUSED, status: 409 };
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
    expect(said()).not.toContain("does not allow setting up a project");
  });

  test("cannot be sent to a machine that does not allow it", async () => {
    await mount("#/projects/new", allowing("core-4", "journal"));
    await typeRepo();

    expect(button("Deploy")?.disabled).toBe(true);
    expect(said()).toContain("does not allow setting up a project");
    expect(said()).toContain("--ops journal,project");
  });

  test("says what a machine needs when none has a daemon", async () => {
    await mount("#/projects/new", machine("lab-3"));

    expect(said()).toContain("No machine here can run a project yet.");
  });
});

test("a new project starts on the machine its address names", async () => {
  const LAB = allowing("lab-9", "project");

  await mount("#/projects/new?machine=lab-9", EDGE, LAB);
  await fill();
  await press("Deploy");

  expect(posted()[0]).toStartWith("POST /api/machines/lab-9/project ");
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

  test("is read on a branch whose letters mean something in an address", async () => {
    await mount("#/projects/new", EDGE);
    await typeRepo("https://github.com/example/blog/tree/fix/%231+2@a");

    expect(sent).toContain(
      "GET /api/repo?branch=fix%2F%231%2B2%40a&url=https%3A%2F%2Fgithub.com%2Fexample%2Fblog"
    );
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

  test("answers for its own address alone", async () => {
    const other = "https://github.com/example/new";

    answers.look = { ...READ, body: { ...READ.body, branch: "master" } };
    answers.at.set(other, {
      body: { ...READ.body, branch: "trunk", port: 9000 },
      status: 200,
    });
    await mount("#/projects/new", EDGE);
    await fill();

    expect(said()).toContain("Branchmaster");

    await write(REPO, other);

    expect(said()).not.toContain("master");
    expect(button("Deploy")?.disabled).toBe(true);

    await enter();

    expect(posted()).toEqual([]);

    await pause();
    await press("Deploy");

    expect(posted()[0]).toContain('"port":9000');
    expect(posted()[0]).toContain(`"branch":"trunk"`);
  });

  test("says nothing for the ssh address typed after it", async () => {
    answers.look = { ...READ, body: { ...READ.body, branch: "master" } };
    await mount("#/projects/new", EDGE);
    await fill();
    await typeRepo("git@github.com:example/new.git");
    await press("Deploy");

    expect(posted()[0]).toContain('"port":3000');
    expect(posted()[0]).toContain('"branch":"main"');
  });

  test("keeps what it said when a second look fails", async () => {
    answers.look = {
      ...READ,
      body: { ...READ.body, branch: "master", dockerfile: false },
    };
    await mount("#/projects/new", EDGE);
    await fill();

    answers.look = { body: { error: "GitHub is busy." }, status: 429 };
    await press("look again");
    await pause();
    await press("Deploy");

    expect(posted()[0]).toContain('"port":8080');
    expect(posted()[0]).toContain('"branch":"master"');
  });

  test.each(["git@git.example.com:web.git", "https://git.example.com/web"])(
    "at %s opens the rest, though it is not looked up as a repo of someone",
    async (address) => {
      await mount("#/projects/new", EDGE);
      await write(REPO, address);
      await enter();

      expect(field(DOMAIN)).not.toBeNull();
      expect(sent.join("\n")).not.toContain("/api/repo");

      await write(DOMAIN, "blog.example.com");
      await press("Deploy");

      expect(posted()[0]).toContain(`"url":"${address}"`);
    }
  );

  test("is not looked up at an address with a login in it, nor on a branch git would refuse", async () => {
    await mount("#/projects/new", EDGE);
    await typeRepo("https://dev:made-up-login@github.com/example/web.git");

    expect(sent.join("\n")).not.toContain("/api/repo");
    expect(field(REPO)?.getAttribute("aria-invalid")).toBe("true");

    await typeRepo();
    sent.length = 0;
    await change("Branch", "no such");
    await pause();

    expect(sent.join("\n")).not.toContain("/api/repo");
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

  test("that its machine refused are said on the page it goes on to", async () => {
    refuseSecret = true;
    await mount("#/projects/new", HOLDS);
    await fill();
    await giveValue("made-up-value");
    await press("Deploy");

    expect(window.location.hash).toBe("#/projects/edge-7/blog");

    const alert = document.querySelector('[role="alert"]');

    expect(alert?.textContent).toStartWith(
      "blog deploys without DATABASE_URL. Its env file cannot be written."
    );
    expect(
      [...document.querySelectorAll("a")]
        .find(({ textContent }) => textContent === "Write them again")
        ?.getAttribute("href")
    ).toBe("#/projects/edge-7/blog/settings");

    await press("Dismiss");

    expect(said()).not.toContain("deploys without");
  });

  test("that its machine refused are said though the person went elsewhere", async () => {
    const answer = Promise.withResolvers<null>();

    refuseSecret = true;
    held = answer.promise;
    await mount("#/projects/new", HOLDS);
    await fill();
    await giveValue("made-up-value");
    await press("Deploy");
    await step(() => {
      router.navigate({ kind: "projects" });
    });
    answer.resolve(null);
    await settle();
    await settle();

    expect(window.location.hash).toBe("#/projects");
    expect(said()).toContain("blog deploys without DATABASE_URL.");
  });

  test("hold the deploy when one pasted is not a line, and it says so", async () => {
    await mount("#/projects/new", HOLDS);
    await fill();
    await pasteValue("made-up\nvalue");

    expect(said()).toContain("A value is one line.");

    await press("Deploy");

    expect(posted()).toEqual([]);
    expect(document.activeElement).toBe(valueField());
  });

  test("hold the deploy when a paste of several lines is refused over a value that was there", async () => {
    await mount("#/projects/new", HOLDS);
    await fill();
    await giveValue("the-old-value");
    await pasteValue("made-up\nvalue");
    await press("Deploy");

    expect(posted()).toEqual([]);
    expect(said()).toContain("A value is one line.");

    await giveValue("the-new-value");
    await press("Deploy");

    expect(posted()).toHaveLength(2);
  });

  test("hold the deploy when a paste of several lines is refused in a row with no name", async () => {
    answers.look = { ...READ, body: { ...READ.body, env: [] } };
    await mount("#/projects/new", HOLDS);
    await fill();
    await press("Add secrets");
    await pasteValue("made-up\nvalue");
    await press("Deploy");

    expect(posted()).toEqual([]);
    expect(said()).toContain("A value is one line.");
  });

  test("keep a row that refused a paste when the branch changes what the repo names", async () => {
    await mount("#/projects/new", HOLDS);
    await fill();
    await pasteValue("made-up\nvalue");
    answers.look = { ...READ, body: { ...READ.body, env: ["OTHER"] } };
    await change("Branch", "next");
    await pause();

    expect(said()).toContain("A value is one line.");

    await press("Deploy");

    expect(posted()).toEqual([]);
  });

  test("fill the row that refused a paste from an env file pasted into it after", async () => {
    answers.look = { ...READ, body: { ...READ.body, env: [] } };
    await mount("#/projects/new", HOLDS);
    await fill();
    await press("Add secrets");
    await pasteValue("made-up\nvalue");
    await pasteValue("DATABASE_URL=one\nSESSION_SECRET=two");

    expect(document.querySelectorAll('input[type="password"]')).toHaveLength(2);

    await press("Deploy");

    expect(posted()).toHaveLength(3);
  });

  test("are no longer said to be missing once the project's own page has written them", async () => {
    refuseSecret = true;
    await mount("#/projects/new", HOLDS);
    await fill();
    await giveValue("made-up-value");
    await press("Deploy");

    expect(said()).toContain("blog deploys without DATABASE_URL.");

    refuseSecret = false;
    await step(() => {
      router.navigate({
        kind: "project",
        machine: "edge-7",
        name: "blog",
        tab: "settings",
      });
    });
    await press("Add secrets");
    await write("Name", "DATABASE_URL");
    await giveValue("made-up-value");
    await press("Save");

    expect(said()).not.toContain("deploys without");
  });

  test("are said when the machine took the project without saying so in time", async () => {
    refuse = {
      error: "edge-7 did not answer in time, and may have acted on it.",
      status: 504,
    };
    await mount("#/projects/new", HOLDS);
    await fill();
    await giveValue("made-up-value");
    listed = [BLOG, SHOP];
    await press("Deploy");

    expect(said()).toContain(
      "blog deploys without DATABASE_URL. edge-7 did not say in time that it took blog, so they were not sent."
    );
  });

  test("ask for another machine when the chosen one leaves the hub", async () => {
    await mount("#/projects/new", HOLDS);
    await fill();
    await giveValue("made-up-value");
    await report(allowing("node-8", "project", "project-secret"));

    expect(button("Deploy")?.disabled).toBe(true);
    expect(said()).toContain(
      "edge-7 is not on this hub now. Pick another machine."
    );
    expect(said()).not.toContain("cannot take these now");
    expect(valueField()?.value).toBe("made-up-value");
  });

  test("stay while the machine cannot take them, and hold the deploy", async () => {
    await mount("#/projects/new", HOLDS);
    await fill();
    await giveValue("made-up-value");
    await report(EDGE);

    expect(valueField()?.value).toBe("made-up-value");
    expect(button("Deploy")?.disabled).toBe(true);
    expect(said()).toContain("edge-7 cannot take these now.");

    await report(HOLDS);

    expect(valueField()?.value).toBe("made-up-value");
    expect(button("Deploy")?.disabled).toBe(false);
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

  test("knows its own change when the answer to it was lost", async () => {
    refuse = { error: "It did not answer in time.", status: 504 };
    await mount("#/projects/edge-7/shop/change", EDGE);
    await write("Checked at", "/up");
    await press("Change and deploy");

    listed = [{ ...SHOP, spec: { ...SHOP.spec, health: "/up" } }];
    await act(async () => {
      await projectsStore.refresh();
    });

    expect(said()).not.toContain("was changed since");
    expect(button("Change and deploy")?.disabled).toBe(false);
  });

  test("moves nobody to its button when a deploy that ran before they came ends", async () => {
    listed = [BLOG];
    await mount("#/projects/edge-7/blog/change", EDGE);
    await becomes({ ...BLOG, deployment: { ...BLOG.deployment, next: null } });

    expect(button("Change and deploy")?.disabled).toBe(false);
    expect(document.activeElement).toBe(document.body);
  });

  test("keeps the keyboard on its button through a deploy that somebody else started", async () => {
    const free = { ...BLOG, deployment: { ...BLOG.deployment, next: null } };

    listed = [free];
    await mount("#/projects/edge-7/blog/change", EDGE);
    await step(() => {
      button("Change and deploy")?.focus();
    });
    await becomes(BLOG);

    expect(button("Change and deploy")?.getAttribute("aria-disabled")).toBe(
      "true"
    );
    expect(button("Change and deploy")?.disabled).toBe(false);

    await becomes(free);

    expect(button("Change and deploy")?.getAttribute("aria-disabled")).toBe(
      "false"
    );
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

    expect(button("Change and deploy")?.getAttribute("aria-disabled")).toBe(
      "true"
    );
    expect(said()).toContain("A change can start once it ends.");

    await press("Change and deploy");

    expect(posted()).toEqual([]);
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

  test("leaves for the list too when someone else was first", async () => {
    refuse = { error: "edge-7 has no project named shop.", status: 404 };
    await mount("#/projects/edge-7/shop", EDGE);
    await press("Remove");
    listed = [];
    await press("Remove");

    expect(window.location.hash).toBe("#/projects");
    expect(said()).toContain("No projects yet.");
  });

  test("says why it was refused, and stays", async () => {
    refuse = { error: REFUSED, status: 409 };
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
      "does not allow removing a project, deploying, reading what a project printed, writing a project's secrets or backing a project up"
    );
    expect(said()).not.toContain("Remove this project");
  });
});

const comeTo = async (key: string, hash: string, on = EDGE) => {
  await step(() => {
    root?.unmount();
  });
  document.body.replaceChildren();
  visit(`${person} ${key}`);
  await mount(hash, on);
};

const LOST = "The page never keeps secrets";

describe("a form that was left, on the way back", () => {
  test("has what was typed for a new project, and a new visit has nothing", async () => {
    await comeTo("new", "#/projects/new");
    await fill();
    await change("Port", "4000");
    await comeTo("list", "#/projects");
    await comeTo("new", "#/projects/new");
    await pause();

    expect(field(REPO)?.value).toBe("https://github.com/example/blog");
    expect(field(DOMAIN)?.value).toBe("blog.example.com");
    expect(said()).toContain("4000");

    await comeTo("another", "#/projects/new");

    expect(field(REPO)?.value).toBe("");
  });

  test("shows all of a new project from an image at once", async () => {
    await comeTo("image", "#/projects/new");
    await press("Use an image instead");
    await write("Image", "ghcr.io/example/blog:1");
    await write(DOMAIN, "blog.example.com");
    await comeTo("list", "#/projects");
    await comeTo("image", "#/projects/new");

    expect(field(DOMAIN)?.value).toBe("blog.example.com");
  });

  test("does not undo what someone else changed meanwhile", async () => {
    const hash = "#/projects/edge-7/shop/change";
    const first = SHOP.spec.domains.join("\n");

    await comeTo("change", hash);
    await write(DOMAINS, `${first}\nmine.example.com`);
    await comeTo("list", "#/projects");

    listed = [
      {
        ...SHOP,
        spec: {
          ...SHOP.spec,
          domains: [...SHOP.spec.domains, "third.example.com"],
        },
      },
    ];
    await act(async () => {
      await projectsStore.refresh();
    });
    await comeTo("change", hash);

    expect(field(DOMAINS)?.value).toBe(`${first}\nmine.example.com`);
    expect(said()).toContain("shop was changed since you opened this.");
    expect(button("Change and deploy")?.disabled).toBe(true);

    await press("Start again from that");

    expect(field(DOMAINS)?.value).toBe(`${first}\nthird.example.com`);
    expect(button("Change and deploy")?.disabled).toBe(false);
  });

  test("starts from the project as it is now when nothing was typed", async () => {
    const hash = "#/projects/edge-7/shop/change";

    await comeTo("change", hash);
    await comeTo("list", "#/projects");
    listed = [{ ...SHOP, spec: { ...SHOP.spec, port: 8080 } }];
    await act(async () => {
      await projectsStore.refresh();
    });
    await comeTo("change", hash);

    expect(field("Port")?.value).toBe("8080");
    expect(said()).not.toContain("was changed since");
  });

  test("has no repo address that held a login", async () => {
    await comeTo("login", "#/projects/new");
    await typeRepo("https://made-up:word@github.com/example/blog");
    await comeTo("list", "#/projects");
    await comeTo("login", "#/projects/new");

    expect(field(REPO)?.value).toBe("");
  });

  test("is empty once the machine took the project, though the person went elsewhere first", async () => {
    const answer = Promise.withResolvers<null>();

    held = answer.promise;
    await comeTo("sent", "#/projects/new");
    await fill();
    await press("Deploy");
    await comeTo("list", "#/projects");
    answer.resolve(null);
    await settle();
    await comeTo("sent", "#/projects/new");

    expect(posted()).toHaveLength(1);
    expect(field(REPO)?.value).toBe("");
  });

  test("still has it when the machine refused the project", async () => {
    refuse = { error: "Not now.", status: 409 };
    await comeTo("refused", "#/projects/new");
    await fill();
    await press("Deploy");
    await comeTo("list", "#/projects");
    await comeTo("refused", "#/projects/new");

    expect(field(REPO)?.value).toBe("https://github.com/example/blog");
  });

  test("still knows its own change when the answer to it was lost", async () => {
    refuse = { error: "It did not answer in time.", status: 504 };
    await comeTo("sent", "#/projects/edge-7/shop/change");
    await write("Checked at", "/up");
    await press("Change and deploy");
    await comeTo("list", "#/projects");

    listed = [{ ...SHOP, spec: { ...SHOP.spec, health: "/up" } }];
    await act(async () => {
      await projectsStore.refresh();
    });
    await comeTo("sent", "#/projects/edge-7/shop/change");

    expect(field("Checked at")?.value).toBe("/up");
    expect(said()).not.toContain("was changed since");
  });

  test("says that secrets are to be typed again, only when there were some", async () => {
    const holds = allowing("edge-7", "project", "project-secret");

    await comeTo("secrets", "#/projects/new", holds);
    await fill();
    expect(said()).not.toContain(LOST);
    await giveValue("made-up-value");
    await comeTo("list", "#/projects", holds);
    await comeTo("secrets", "#/projects/new", holds);
    await pause();

    expect(said()).toContain(LOST);
    expect(valueField()?.value).toBe("");

    await comeTo("none", "#/projects/new", holds);
    await fill();
    await comeTo("list", "#/projects", holds);
    await comeTo("none", "#/projects/new", holds);
    await pause();

    expect(said()).not.toContain(LOST);
  });
});

describe("a field that goes in as something else", () => {
  test("shows the name, the domain and the path that will be used, and sends those", async () => {
    await mount("#/projects/new", EDGE);
    await fill();
    expect(said()).not.toContain("Will be");
    await write(DOMAIN, "https://App.example.com/");
    await change(NAME, "My App");
    await change("Checked at", "healthz");

    expect(said()).toContain("Will be app.example.com");
    expect(said()).toContain("Will be my-app");
    expect(said()).toContain("Will be /healthz");

    await press("Deploy");

    expect(posted()[0]).toContain('"domains":["app.example.com"]');
    expect(posted()[0]).toContain('"health":"/healthz"');
    expect(posted()[0]).toContain('"name":"my-app"');
  });

  test("shows the name it would have where a project has that already", async () => {
    await mount("#/projects/new", EDGE);
    await fill();
    await change(NAME, "SHOP");

    expect(said()).toContain("Will be shop");
    expect(said()).toContain("That machine has a project of this name");
  });

  test("is refused where the path starts with a domain", async () => {
    await mount("#/projects/new", EDGE);
    await fill();
    await change("Checked at", "app.example.com/healthz");
    await press("Deploy");

    expect(posted()).toEqual([]);
    expect(said()).toContain("Leave the domain out and start with /");
  });
});
