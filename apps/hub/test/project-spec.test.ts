import { beforeAll, describe, expect, test } from "bun:test";
import path from "node:path";

import { z } from "zod";

import {
  draftOf,
  EMPTY_SPEC,
  MAX_DOMAINS,
  specOf,
  specProblems,
  specSchema,
} from "@/lib/project-spec";
import type { SpecDraft } from "@/lib/project-spec";

import { project } from "./support/projects";

const DRAFT = {
  ...EMPTY_SPEC,
  domains: "Shop.example.com\nwww.shop.example.com\n",
  name: "shop",
  url: "https://github.com/example/shop",
} satisfies SpecDraft;

const WHOLE = specOf(DRAFT);

const repo = (over: Record<string, string>) => ({
  ...WHOLE,
  source: {
    branch: "main",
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

const TAKEN = {
  "a branch with a folder": repo({ branch: "feat/check-out" }),
  "a digest": image(`ghcr.io/example/shop@sha256:${"a".repeat(64)}`),
  "a health path in a folder": { ...WHOLE, health: "/api/health.json" },
  "a repo on another port": repo({
    url: "https://git.example.com:8443/team/shop.git",
  }),
  "a whole project": WHOLE,
  "an image": image("ghcr.io/example/shop:1.4"),
  "as many domains as it can have": { ...WHOLE, domains: domains(MAX_DOMAINS) },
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
  "a repo over ssh": repo({ url: "git@github.com:example/shop" }),
  "a source of another kind": repo({ kind: "compose" }),
  "a word for a domain": { ...WHOLE, domains: ["localhost"] },
  "an image that is an option": image("--help"),
  "an image with a space": image("shop --privileged"),
  "more domains than it can have": {
    ...WHOLE,
    domains: domains(MAX_DOMAINS + 1),
  },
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
      domains: ["shop.example.com", "www.shop.example.com"],
      health: "/healthz",
      https: true,
      name: "shop",
      port: 3000,
      source: {
        branch: "main",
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
      health: "healthz",
      name: "My shop",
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

  test("starts from what the hub lists, and changes nothing by itself", () => {
    const listed = project("shop", {
      domains: [{ certificate: "off", name: "shop.example.com" }],
      source: { image: "ghcr.io/example/shop:1", kind: "image" },
    });

    expect(specOf(draftOf(listed))).toEqual({
      domains: ["shop.example.com"],
      health: "/healthz",
      https: false,
      name: "shop",
      port: 3000,
      source: { image: "ghcr.io/example/shop:1", kind: "image" },
    });
  });
});
