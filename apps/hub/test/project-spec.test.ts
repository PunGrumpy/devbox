import { beforeAll, describe, expect, test } from "bun:test";
import path from "node:path";

import { z } from "zod";

import {
  draftOf,
  EMPTY_SPEC,
  MAX_DATA,
  MAX_DOMAINS,
  nameFor,
  specOf,
  sentOf,
  specProblems,
  specSchema,
  takesRepo,
} from "@/lib/project-spec";
import type { ProjectSpec, SpecDraft } from "@/lib/project-spec";

import { project } from "./support/projects";

const DRAFT = {
  ...EMPTY_SPEC,
  domains: "Shop.example.com\nwww.shop.example.com\n",
  name: "shop",
  url: "https://github.com/example/shop",
} satisfies SpecDraft;

const WHOLE = specOf(DRAFT);

const repo = (over: Record<string, boolean | string>) => ({
  ...WHOLE,
  source: {
    branch: "main",
    follow: false,
    kind: "repo",
    url: "https://github.com/example/shop",
    ...over,
  },
});

const image = (name: string) => ({
  ...WHOLE,
  source: { image: name, kind: "image" },
});

const domains = (count: number) =>
  Array.from({ length: count }, (_, index) => `a${index}.example.com`);

const folders = (count: number) =>
  Array.from({ length: count }, (_, index) => `/app/data-${index}`);

const TAKEN = {
  "a branch with a folder": repo({ branch: "feat/check-out" }),
  "a digest": image(`ghcr.io/example/shop@sha256:${"a".repeat(64)}`),
  "a health path in a folder": { ...WHOLE, health: "/api/health.json" },
  "a private repo": repo({ url: "git@github.com:example/shop.git" }),
  "a private repo in folders": repo({
    url: "git@git.example.com:team/web/shop",
  }),
  "a repo it follows": repo({ follow: true }),
  "a repo on another port": repo({
    url: "https://git.example.com:8443/team/shop.git",
  }),
  "a whole project": WHOLE,
  "an image": image("ghcr.io/example/shop:1.4"),
  "as many domains as it can have": { ...WHOLE, domains: domains(MAX_DOMAINS) },
  "as many folders as it can keep": { ...WHOLE, data: folders(MAX_DATA) },
  "no https": { ...WHOLE, https: false },
  "the longest name": { ...WHOLE, name: "a".repeat(32) },
};

const REFUSED = {
  "a branch that is an option": repo({ branch: "--upload-pack=x" }),
  "a branch with two dots": repo({ branch: "a..b" }),
  "a domain with a port": { ...WHOLE, domains: ["shop.example.com:443"] },
  "a field nobody knows": { ...WHOLE, privileged: true },
  "a health path with a query": { ...WHOLE, health: "/healthz?deep=1" },
  "a login in the repo's address": repo({
    url: "https://me:made-up@github.com/example/shop",
  }),
  "a name with a capital": { ...WHOLE, name: "Shop" },
  "a name with a dash at its end": { ...WHOLE, name: "shop-" },
  "a folder that goes up": { ...WHOLE, data: ["/app/../etc"] },
  "a folder that is not from the root": { ...WHOLE, data: ["app/data"] },
  "a folder twice": { ...WHOLE, data: ["/data", "/data"] },
  "a domain twice": {
    ...WHOLE,
    domains: ["app.example.com", "app.example.com"],
  },
  "a private repo as another login": repo({
    url: "root@github.com:example/shop",
  }),
  "a private repo with an option in it": repo({
    url: "git@github.com:-oProxyCommand=x",
  }),
  "a repo with an ssh scheme": repo({
    url: "ssh://git@github.com/example/shop",
  }),
  "a source of another kind": repo({ kind: "compose" }),
  "a word for a domain": { ...WHOLE, domains: ["localhost"] },
  "an image that is an option": image("--help"),
  "an image with a space": image("shop --privileged"),
  "more folders than it can keep": { ...WHOLE, data: folders(MAX_DATA + 1) },
  "more domains than it can have": {
    ...WHOLE,
    domains: domains(MAX_DOMAINS + 1),
  },
  "no data": { ...WHOLE, data: null },
  "no domain": { ...WHOLE, domains: [] },
  "no port": { ...WHOLE, port: 0 },
  "part of a port": { ...WHOLE, port: 80.5 },
  "too high a port": { ...WHOLE, port: 65_536 },
  "too long a name": { ...WHOLE, name: "a".repeat(33) },
};

const verdictsSchema = z.record(z.string(), z.string());

let verdicts: z.infer<typeof verdictsSchema> = {};

describe("the page's copy of a project's rules", () => {
  beforeAll(async () => {
    const ran = Bun.spawn(
      [process.execPath, path.join(import.meta.dir, "support", "project.mjs")],
      { stdin: Response.json({ ...TAKEN, ...REFUSED }) }
    );

    verdicts = verdictsSchema.parse(await new Response(ran.stdout).json());
  });

  test.each(Object.entries(TAKEN))(
    "takes %s, as a machine does",
    (name, spec) => {
      expect(specSchema.safeParse(spec).success).toBe(true);
      expect(verdicts[name]).toBe("taken");
    }
  );

  test.each(Object.entries(REFUSED))(
    "refuses %s, as a machine does",
    (name, spec) => {
      expect(specSchema.safeParse(spec).success).toBe(false);
      expect(verdicts[name]).toBe("refused");
    }
  );
});

describe("a project as the person types it", () => {
  test("is sent with its domains in lower case, and without the empty lines", () => {
    expect(WHOLE).toEqual({
      data: [],
      domains: ["shop.example.com", "www.shop.example.com"],
      health: "/",
      https: true,
      name: "shop",
      port: 3000,
      source: {
        branch: "main",
        follow: false,
        kind: "repo",
        url: "https://github.com/example/shop",
      },
    });
    expect(specProblems(DRAFT).size).toBe(0);
  });

  test("names each field that has to change, and says which are empty", () => {
    const problems = specProblems({
      ...DRAFT,
      domains: "",
      health: "/healthz?deep=1",
      name: "My shop!",
      port: "3000a",
      url: "",
    });

    expect([...problems.keys()].toSorted()).toEqual([
      "domains",
      "health",
      "name",
      "port",
      "url",
    ]);
    expect(problems.get("url")).toBe("Fill this in.");
    expect(problems.get("domains")).toBe("Fill this in.");
    expect(problems.get("port")).toBe("Use a port from 1 to 65535.");
  });

  test("asks nothing of the source that was not chosen", () => {
    expect(
      specProblems({ ...DRAFT, image: "", source: "repo", url: DRAFT.url }).size
    ).toBe(0);
    expect([
      ...specProblems({ ...DRAFT, source: "image", url: "" }).keys(),
    ]).toEqual(["image"]);
  });

  test("takes a private repo, that it deploys each push, and its folders", () => {
    const draft = {
      ...DRAFT,
      data: "/app/data/\n\n /srv/uploads ",
      follow: "push",
      url: " git@github.com:example/shop.git ",
    } satisfies SpecDraft;

    expect(specProblems(draft).size).toBe(0);
    expect(specOf(draft)).toMatchObject({
      data: ["/app/data", "/srv/uploads"],
      source: { follow: true, url: "git@github.com:example/shop.git" },
    });
  });

  test("takes a name, a domain and a path as they are often typed or pasted", () => {
    const draft = {
      ...DRAFT,
      domains: "https://App.Example.com/ http://www.example.com",
      health: "healthz",
      name: " My  App ",
    } satisfies SpecDraft;

    expect(specProblems(draft).size).toBe(0);
    expect(specOf(draft)).toMatchObject({
      domains: ["app.example.com", "www.example.com"],
      health: "/healthz",
      name: "my-app",
    });
    expect(
      specProblems({ ...DRAFT, domains: "https://example.com/shop" }).has(
        "domains"
      )
    ).toBe(true);
  });

  test("says what a folder is when one is not", () => {
    expect(specProblems({ ...DRAFT, data: "data" }).get("data")).toContain(
      "such as /app/data"
    );
  });

  test("starts from what the project was last set to", () => {
    const set = {
      ...WHOLE,
      https: false,
      source: { image: "ghcr.io/example/shop:1", kind: "image" },
    } satisfies ProjectSpec;

    expect(specOf(draftOf(project("shop", { port: 8080, spec: set })))).toEqual(
      set
    );
    expect(specOf(draftOf(project("shop", { spec: WHOLE })))).toEqual(WHOLE);

    const kept = {
      ...WHOLE,
      data: ["/app/data", "/srv/uploads"],
      source: { ...repo({}).source, follow: true, kind: "repo" },
    } satisfies ProjectSpec;

    expect(specOf(draftOf(project("shop", { spec: kept })))).toEqual(kept);
  });
});

describe("an address to look a repo up at", () => {
  test.each([
    ["https://github.com/example/web", null, true],
    ["https://github.com/example/web", "", true],
    ["https://github.com/example/web", "next", true],
    ["https://github.com/example/web", "no such", false],
    ["https://git.example.com/web", null, true],
    ["git@git.example.com:web.git", null, true],
    ["https://dev:made-up@github.com/example/web.git", null, false],
    ["web", null, false],
  ])("%s on %s is one a machine takes: %s", (url, branch, takes) => {
    expect(takesRepo({ branch, url })).toBe(takes);
  });
});

describe("a new project's name", () => {
  test.each([
    ["https://github.com/example/Shop_Web.git", "shop-web"],
    ["git@github.com:example/web.git", "web"],
    ["ghcr.io/example/web:1.4", "web"],
    [`ghcr.io/example/web@sha256:${"a".repeat(64)}`, "web"],
    ["https://github.com/example/.github", "github"],
    [`https://github.com/example/${"a".repeat(31)}-web`, "a".repeat(31)],
    ["", ""],
  ])("of %s is %s", (address, name) => {
    expect(nameFor(address, () => false)).toBe(name);
  });

  test("is one that no other has, and still fits", () => {
    const taken = new Set(["web", "web-2", "a".repeat(32)]);
    const isTaken = (name: string) => taken.has(name);

    expect(nameFor("example/web", isTaken)).toBe("web-3");
    expect(nameFor(`example/${"a".repeat(40)}`, isTaken)).toBe(
      `${"a".repeat(30)}-2`
    );
  });
});

describe("what a field goes in as", () => {
  test("is said only where it is not what was typed", () => {
    expect([...sentOf({ ...DRAFT, domains: "app.example.com" })]).toEqual([]);
    expect([
      ...sentOf({
        ...DRAFT,
        domains: "https://App.example.com/",
        health: "healthz",
        name: "My App",
      }),
    ]).toEqual([
      ["name", "my-app"],
      ["health", "/healthz"],
      ["domains", "app.example.com"],
    ]);
  });

  test("is not said of a field a machine would refuse", () => {
    expect(sentOf({ ...DRAFT, name: "My App!" }).has("name")).toBe(false);
  });

  test.each([
    ["app.example.com/healthz", true],
    ["app.example.com", true],
    ["/app.example.com/healthz", false],
    ["v1.2/healthz", false],
    ["healthz", false],
    [".well-known/up", false],
  ])("a path of %s is refused as a domain: %p", (health, isRefused) => {
    expect(specProblems({ ...DRAFT, health }).has("health")).toBe(isRefused);
  });
});
