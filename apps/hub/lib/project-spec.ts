import { z } from "zod";

import type { Project } from "@/lib/projects";

// WARNING: a machine refuses a project by its own copy of these rules in packages/machine/src/project.ts; test/project-spec.test.ts holds the two to the same samples.
const NAME = z.string().regex(/^[a-z0-9](?:[a-z0-9-]{0,30}[a-z0-9])?$/u);

const DOMAIN = z
  .string()
  .regex(
    /^(?=.{3,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/u
  );

const REPO = z
  .string()
  .regex(
    /^https:\/\/[A-Za-z0-9.-]{1,253}(?::\d{1,5})?(?:\/[A-Za-z0-9_~][A-Za-z0-9._~-]{0,99}){1,8}$/u
  );

const BRANCH = z
  .string()
  .regex(
    /^(?!.*(?:\.\.|\/\/|\.lock$|[./]$))[A-Za-z0-9_][A-Za-z0-9._/-]{0,99}$/u
  );

const IMAGE = z.string().regex(/^[a-z0-9][A-Za-z0-9._:/@-]{0,299}$/u);
const HEALTH = z.string().regex(/^\/[A-Za-z0-9._~/-]{0,199}$/u);
const MAX_PORT = 65_535;

/** The most domains one project answers on. */
export const MAX_DOMAINS = 5;

/** What a machine takes as a project, by the rules it refuses one by. */
export const specSchema = z.strictObject({
  domains: z.array(DOMAIN).min(1).max(MAX_DOMAINS),
  health: HEALTH,
  https: z.boolean(),
  name: NAME,
  port: z.int().min(1).max(MAX_PORT),
  source: z.discriminatedUnion("kind", [
    z.strictObject({ image: IMAGE, kind: z.literal("image") }),
    z.strictObject({ branch: BRANCH, kind: z.literal("repo"), url: REPO }),
  ]),
});

export type ProjectSpec = z.infer<typeof specSchema>;

/** Where a project's releases come from, as the form offers it. */
export const SOURCES = [
  { key: "repo", label: "A repo" },
  { key: "image", label: "An image" },
] as const;

/** Whether the machine gets a certificate for each domain, as the form offers it. */
export const HTTPS = [
  { key: "on", label: "HTTPS" },
  { key: "off", label: "HTTP only" },
] as const;

/** A project as the person types it. */
export interface SpecDraft {
  readonly branch: string;
  /** One domain on each line. */
  readonly domains: string;
  readonly health: string;
  readonly https: (typeof HTTPS)[number]["key"];
  readonly image: string;
  readonly name: string;
  readonly port: string;
  readonly source: (typeof SOURCES)[number]["key"];
  readonly url: string;
}

export const EMPTY_SPEC: SpecDraft = {
  branch: "main",
  domains: "",
  health: "/healthz",
  https: "on",
  image: "",
  name: "",
  port: "3000",
  source: "repo",
  url: "",
};

/** A project the hub lists, as the form starts from it. */
export const draftOf = ({
  domains,
  health,
  name,
  port,
  source: { branch, image, url },
}: Project) =>
  ({
    health,
    name,
    domains: domains.map((domain) => domain.name).join("\n"),
    https: domains.every(({ certificate }) => certificate === "off")
      ? "off"
      : "on",
    image: image ?? "",
    branch: branch ?? EMPTY_SPEC.branch,
    port: String(port),
    source: image === undefined ? "repo" : "image",
    url: url ?? "",
  }) satisfies SpecDraft;

const domainsIn = (text: string) =>
  text
    .split(/[\s,]+/u)
    .filter((domain) => domain !== "")
    .map((domain) => domain.toLowerCase());

/** What a machine is sent for `draft`, whether it takes it or not. */
export const specOf = (draft: SpecDraft) =>
  ({
    domains: domainsIn(draft.domains),
    health: draft.health.trim(),
    https: draft.https === "on",
    name: draft.name.trim(),
    port: /^\d+$/u.test(draft.port.trim()) ? Number(draft.port) : 0,
    source:
      draft.source === "image"
        ? { image: draft.image.trim(), kind: "image" }
        : {
            branch: draft.branch.trim(),
            kind: "repo",
            url: draft.url.trim(),
          },
  }) satisfies ProjectSpec;

const EMPTY = "Fill this in.";

const SAYS = new Map([
  [
    "name",
    "Use 1 to 32 lowercase letters, digits and -, with a letter or digit at each end.",
  ],
  ["port", "Use a port from 1 to 65535."],
  ["health", "Use a path such as /healthz."],
  [
    "url",
    "Use the https address of a public repo, such as https://github.com/example/web.",
  ],
  ["branch", "Use a branch such as main."],
  ["image", "Use a public image such as ghcr.io/example/web:1."],
  [
    "domains",
    `Use 1 to ${MAX_DOMAINS} domains such as app.example.com, one on each line.`,
  ],
]);

const placeOf = (at: readonly PropertyKey[]) =>
  String(at[0] === "source" ? at[1] : at[0]);

const textAt = (draft: SpecDraft, place: string) =>
  z.record(z.string(), z.string()).parse(draft)[place] ?? "";

/** Every field of a draft that a machine would refuse, with what to do about each. */
export const specProblems = (draft: SpecDraft) => {
  const read = specSchema.safeParse(specOf(draft));

  return new Map<string, string>(
    (read.error?.issues ?? []).map(({ path }) => {
      const place = placeOf(path);

      return [
        place,
        textAt(draft, place).trim() === "" ? EMPTY : (SAYS.get(place) ?? EMPTY),
      ];
    })
  );
};

/** The form's fields in the order they stand, for the first one that has to change. */
export const SPEC_PLACES = [
  "name",
  "url",
  "branch",
  "image",
  "port",
  "health",
  "domains",
] as const;

/** The steps of the form, in order. */
export const SPEC_STEPS = [
  "Where it runs",
  "What it runs",
  "How to tell that it is up",
  "Where visitors reach it",
] as const;
