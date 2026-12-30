import { afterAll, afterEach, describe, expect, test } from "bun:test";
import { createECDH } from "node:crypto";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { act, useSyncExternalStore } from "react";
import type { Root } from "react-dom/client";
import { z } from "zod";

import { helpPart } from "@/components/help-part";
import type { Machine, Snapshot } from "@/lib/machines";
import type { Project } from "@/lib/projects";

import { question } from "./support/buttons";
import { allowing } from "./support/machine";
import { project, release } from "./support/projects";
import { settle, step } from "./support/step";

const SHOP = project("shop", {
  backup: { last: { last: "never" }, running: false },
  data: [{ path: "/app/data", volume: "devbox-shop-data-1" }],
  sealTo: createECDH("prime256v1").generateKeys("base64url"),
  secrets: ["OLD_KEY"],
  watch: {
    days: [{ checks: 10, day: "2026-12-02", failed: 5 }],
    since: "2026-12-02T11:30:00Z",
    up: false,
    why: "/healthz answered 502",
  },
});

const PRIVATE = {
  branch: "main",
  follow: true,
  kind: "repo",
  url: "git@github.com:example/shop.git",
} satisfies Project["source"];

const LOCKED = project("shop", {
  deployKey: "ssh-ed25519 made-up devbox-shop",
  deployment: { kept: null, live: null, next: null },
  releases: [
    release("1", {
      outcome: "failed",
      step: "build",
      why: "git could not read it. Add the project's deploy key to the repo",
    }),
  ],
  source: PRIVATE,
});

const secretSchema = z.object({
  name: z.string(),
  sealed: z.string().nullable(),
});

let refused: string | null = null;
let listed: readonly Project[] = [SHOP];
let troubles: NonNullable<Snapshot["projectTroubles"]> = {};
const sent: string[] = [];
let held: Promise<unknown> | null = null;
let turnedDown = false;

const change = (over: (project: Project) => Partial<Project>) => {
  listed = listed.map((each) => ({ ...each, ...over(each) }));
};

const secret = (body: string) => {
  const { name, sealed } = secretSchema.parse(JSON.parse(body));

  if (name === refused) {
    return {
      body: { error: "devboxd could not write that project's env file" },
      status: 500,
    };
  }

  change(({ secrets }) => ({
    secrets: [
      ...secrets.filter((each) => each !== name),
      ...(sealed === null ? [] : [name]),
    ],
  }));

  return { body: { name, project: "shop" }, status: 200 };
};

const answerTo = (path: string, body: string) => {
  if (path.endsWith("/project-secret")) {
    return secret(body);
  }

  if (path.endsWith("/deploy")) {
    change(({ releases }) => ({
      deployment: { kept: null, live: "1", next: "2" },
      releases: [
        release("2", { endedAt: null, outcome: "deploying", step: "build" }),
        ...releases,
      ],
    }));

    return { body: { project: "shop", release: "2" }, status: 202 };
  }

  if (path.endsWith("/backup-project") && turnedDown) {
    return { body: { error: "Docker is busy." }, status: 409 };
  }

  if (path.endsWith("/backup-project")) {
    change(() => ({ backup: { last: { last: "never" }, running: true } }));

    return { body: { backingUp: "shop" }, status: 202 };
  }

  return path === "/api/projects"
    ? { body: { projects: listed }, status: 200 }
    : { body: { error: "not here" }, status: 404 };
};

GlobalRegistrator.register({
  settings: {
    fetch: {
      interceptor: {
        beforeAsyncRequest: async ({ request, window }) => {
          const { pathname } = new URL(request.url);
          const said = request.method === "POST" ? await request.text() : "";

          sent.push(`${request.method} ${pathname} ${said}`.trim());

          if (request.method === "POST") {
            await held;
          }

          const { body, status } = answerTo(pathname, said);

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

// WARNING: the list waits for these words, and a busy machine reads their file slower than a test.
await helpPart.ask();

const NOW = Date.parse("2026-12-02T12:00:00Z");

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
      snapshot={{
        cloudflare: null,
        machines: [...on],
        projectTroubles: troubles,
      }}
      state={state}
    />
  ) : null;
};

let root: Root | null = null;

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

const shown = () =>
  document.querySelector('[role="tabpanel"]:not([hidden])') ?? document.body;

const said = () => shown().textContent;

const button = (name: string) =>
  [...shown().querySelectorAll("button")].findLast(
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

const fields = (label: string) =>
  [...document.querySelectorAll("input")].filter(
    ({ id }) =>
      document.querySelector(`label[for="${id}"]`)?.textContent === label
  );

const paste = async (text: string, into: string) => {
  await step(() => {
    const event = new Event("paste", { bubbles: true, cancelable: true });

    Object.assign(event, { clipboardData: { getData: () => text } });
    fields(into).at(-1)?.dispatchEvent(event);
  });
};

const posted = (op: string) =>
  sent.filter((each) => each.startsWith(`POST /api/machines/edge-7/${op}`));

afterEach(async () => {
  await step(() => {
    root?.unmount();
  });
  document.body.replaceChildren();
  listed = [SHOP];
  refused = null;
  troubles = {};
  held = null;
  turnedDown = false;
  sent.length = 0;
});

afterAll(async () => {
  await GlobalRegistrator.unregister();
});

const EDGE = allowing("edge-7", "deploy", "project-secret", "backup-project");
const AT = "#/projects/edge-7/shop";

describe("a private repo without its key", () => {
  test("is a next step with the key, where it goes, and no failure", async () => {
    listed = [LOCKED];
    await mount(AT, EDGE);

    expect(said()).toContain("ssh-ed25519 made-up devbox-shop");
    expect(said()).toContain("looks again every few minutes");
    expect(said()).not.toContain("Release 1 failed");
    expect(
      [...document.querySelectorAll("a")].map(({ href }) => href)
    ).toContain("https://github.com/example/shop/settings/keys/new");
    expect(
      [...document.querySelectorAll("button")].filter(
        ({ textContent }) => textContent === "Deploy"
      )
    ).toHaveLength(1);
  });

  test("still has the key to copy once its machine reads the repo", async () => {
    listed = [{ ...LOCKED, releases: [release("2")] }];
    await mount(AT, EDGE);

    expect(said()).not.toContain("Add its deploy key");
    expect(
      document.querySelector('[aria-label="Copy the deploy key"]')
    ).not.toBeNull();
  });
});

describe("a project's checks", () => {
  test("say how it answers, and what they do not look at", async () => {
    await mount(AT, EDGE);

    expect(said()).toContain("Not answering for 30m");
    expect(said()).toContain("/healthz answered 502.");
    expect(said()).toContain("50.00% of checks answered");
    expect(said()).toContain("says nothing of the domains");
  });
});

describe("a project's data", () => {
  test("is backed up when asked, and says so while it runs", async () => {
    await mount(`${AT}/data`, EDGE);

    expect(said()).toContain("Not backed up yet.");
    await press("Back up now");

    expect(posted("backup-project")).toHaveLength(1);
    expect(said()).toContain("Backing up now.");
  });

  test("says that a machine without backups makes none", async () => {
    listed = [{ ...SHOP, backup: null }];
    await mount(`${AT}/data`, EDGE);

    expect(button("Back up now")).toBeUndefined();
    expect(said()).toContain(
      "edge-7 backs none of this up. Root sets backups up once, on the machine."
    );
    expect(said()).not.toMatch(/restore/iu);
  });

  test("points at the log and the docs when a backup failed, and guesses at no cause", async () => {
    listed = [
      {
        ...SHOP,
        backup: {
          last: { at: "2026-12-02T03:40:00Z", last: "failed", workedAt: null },
          running: false,
        },
      },
    ];
    await mount(`${AT}/data`, EDGE);

    expect(said()).toContain(
      "The last backup failed 8h ago. None has worked yet. Run sudo journalctl -u devboxd on edge-7 to see why"
    );
    expect(
      [...document.querySelectorAll("a")].map(({ href }) => href)
    ).toContain(
      "https://github.com/PunGrumpy/devbox/blob/main/docs/projects.md#bring-it-back"
    );
    expect(button("Back up now")).toBeDefined();
  });

  test("says that one runs, though the last time someone asked it was refused", async () => {
    turnedDown = true;
    await mount(`${AT}/data`, EDGE);
    await press("Back up now");

    expect(said()).toContain("Docker is busy.");

    change(() => ({ backup: { last: { last: "never" }, running: true } }));
    await act(async () => {
      await projectsStore.refresh();
    });

    expect(said()).toContain("Backing up now.");
    expect(said()).not.toContain("Docker is busy.");
  });

  test("says what the hub says of backups that stopped working", async () => {
    troubles = {
      "edge-7": [{ project: "shop", trouble: "stale", workedAt: null }],
    };
    await mount(`${AT}/data`, EDGE);

    expect(said()).toContain("No backup has worked yet.");
    expect(said()).not.toContain("Not backed up yet.");
  });

  test("stays when the project goes, with what deletes it", async () => {
    await mount(`${AT}/settings`, allowing("edge-7", "remove-project"));

    expect(said()).toContain("sudo docker volume rm devbox-shop-data-1");
    await press("Remove");
    expect(question()?.textContent).toContain(
      "Its secrets and its data stay there."
    );
  });
});

const SEAL_BYTES = 65 + 12 + 16;

const take = async (name: string) => {
  await step(() => {
    const off = document.querySelector<HTMLButtonElement>(
      `[aria-label="Take ${name} off"]`
    );

    off?.focus();
    off?.click();
  });
};

const ENV = 'FIRST_KEY="made up one"\nSECOND_KEY=made-up-two\n';

describe("a project's secrets", () => {
  test("take a whole .env, seal each, and leave no value behind", async () => {
    await mount(`${AT}/settings`, EDGE);
    await press("Add secrets");
    await paste(ENV, "Name");

    expect(fields("Name").map(({ value }) => value)).toEqual([
      "FIRST_KEY",
      "SECOND_KEY",
    ]);
    expect(fields("Value").map(({ value }) => value)).toEqual([
      "made up one",
      "made-up-two",
    ]);
    expect(document.documentElement.outerHTML).not.toContain("made up one");

    await press("Save");
    await settle();

    expect(posted("project-secret")).toHaveLength(2);
    expect(sent.join("\n")).not.toMatch(/made up one|made-up-two/u);
    expect(fields("Value")).toEqual([]);
    expect(said()).toContain("Saved. The next release uses it");
    expect(said()).toContain("SECOND_KEY");
  });

  test("stop at the first one the machine does not take, and keep it", async () => {
    refused = "FIRST_KEY";
    await mount(`${AT}/settings`, EDGE);
    await press("Add secrets");
    await paste(ENV, "Name");
    await press("Save");

    expect(posted("project-secret")).toHaveLength(1);
    expect(said()).toContain("FIRST_KEY: devboxd could not write");
    expect(fields("Value").map(({ value }) => value)).toEqual([
      "made up one",
      "made-up-two",
    ]);
  });

  test("are all sent as typed though the person leaves while the first is on its way", async () => {
    const answer = Promise.withResolvers<null>();

    held = answer.promise;
    await mount(`${AT}/settings`, EDGE);
    await press("Add secrets");
    await paste(ENV, "Name");
    await press("Save");
    await step(() => {
      root?.unmount();
    });
    answer.resolve(null);
    await settle();

    const bytes = posted("project-secret").map((each) => {
      const { sealed } = secretSchema.parse(
        JSON.parse(each.slice(each.indexOf("{")))
      );

      return Buffer.from(sealed ?? "", "base64url").length - SEAL_BYTES;
    });

    expect(bytes).toEqual(["made up one".length, "made-up-two".length]);
  });

  test("keep the focus in the rows as one is taken off, and on the card once none is left", async () => {
    await mount(`${AT}/settings`, EDGE);
    await press("Add secrets");
    await paste(ENV, "Name");
    await take("FIRST_KEY");

    expect(document.activeElement?.getAttribute("aria-label")).toBe(
      "Take SECOND_KEY off"
    );

    await take("SECOND_KEY");

    expect(document.activeElement).toBe(button("Add secrets") ?? null);
  });

  test("open Overview at the deploy they ask for, with the focus on its tab", async () => {
    await mount(`${AT}/settings`, EDGE);
    await press("Add secrets");
    await paste(ENV, "Name");
    await press("Save");
    await settle();

    expect(document.activeElement).toBe(button("Add secrets") ?? null);

    await press("Deploy");

    expect(posted("deploy")).toHaveLength(1);
    expect(said()).toContain("Deploying release 2");
    expect(document.activeElement).toBe(
      document.querySelector('[role="tab"][data-tab="overview"]')
    );
  });

  test("send nothing while one is on many lines", async () => {
    await mount(`${AT}/settings`, EDGE);
    await press("Add secrets");
    await paste("line one\nline two", "Value");

    expect(said()).toContain("A value is one line.");
    await paste('CERT="line one\nline two"', "Name");
    await press("Save");

    expect(posted("project-secret")).toEqual([]);
    expect(fields("Value").at(-1)?.getAttribute("aria-invalid")).toBe("true");
    expect(said()).toContain("A value is one line.");
    expect(said()).not.toContain("Give it a value.");
  });

  test.each([
    ["lets the hub write them", EDGE],
    ["does not", allowing("edge-7", "deploy")],
  ])(
    "say which lines of their file cannot be read, beside the names that can, where the machine %s",
    async (_, machine) => {
      const unreadLines = {
        first: [
          { line: 1, why: 'starts with "export"' },
          { line: 4, why: 'has no "="' },
        ],
        more: 3,
      };

      listed = [{ ...SHOP, unreadLines }];
      await mount(`${AT}/settings`, machine);

      expect(said()).toContain(
        "edge-7 cannot read 5 lines of /etc/devbox/projects/shop.env, so every deploy fails."
      );
      expect(said()).toContain('Line 1 starts with "export".');
      expect(said()).toContain('Line 4 has no "=".');
      expect(said()).toContain("And 3 lines more.");
      expect(said()).toContain("Edit the file on edge-7");
      expect(said()).toContain("OLD_KEY");

      listed = [{ ...SHOP, secrets: [], unreadLines }];
      await act(async () => {
        await projectsStore.refresh();
      });

      expect(said()).toContain('Line 1 starts with "export".');
      expect(said()).not.toContain("None set.");
    }
  );

  test("are none set only where every line of their file could be read", async () => {
    listed = [{ ...SHOP, secrets: [] }];
    await mount(`${AT}/settings`, EDGE);

    expect(said()).toContain("None set.");
    expect(said()).not.toContain("cannot read");
  });

  test("show a name their file sets twice once", async () => {
    listed = [{ ...SHOP, secrets: ["OLD_KEY", "NEW_KEY", "OLD_KEY"] }];
    await mount(`${AT}/settings`, EDGE);

    expect(
      [...document.querySelectorAll('[aria-label^="Replace "]')].map((each) =>
        each.getAttribute("aria-label")
      )
    ).toEqual(["Replace OLD_KEY", "Replace NEW_KEY"]);
  });

  test("are listed alone where the machine does not let the hub write them", async () => {
    await mount(`${AT}/settings`, allowing("edge-7", "deploy"));

    expect(said()).toContain("OLD_KEY");
    expect(button("Add secrets")).toBeUndefined();
    expect(said()).toContain("/etc/devbox/projects/shop.env");
  });
});
