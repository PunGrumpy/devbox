import { z } from "zod";

import { either } from "@/lib/count";
import type { Machine } from "@/lib/machines";
import type { Project } from "@/lib/projects";
import type { RepoAddress } from "@/lib/repo";
import { nameIn } from "@/lib/typed-name";
import { compareVersions } from "@/lib/version";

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

const SSH_REPO = z
  .string()
  .regex(
    /^git@[A-Za-z0-9][A-Za-z0-9.-]{0,252}:[A-Za-z0-9_~][A-Za-z0-9._~-]{0,99}(?:\/[A-Za-z0-9_~][A-Za-z0-9._~-]{0,99}){0,7}$/u
  );

const BRANCH = z
  .string()
  .regex(
    /^(?!@$|.*(?:\.\.|\/\/|\.lock$|[./]$))[A-Za-z0-9_#@+][A-Za-z0-9._/#@+-]{0,99}$/u
  )
  .regex(/^(?!HEAD$|(?:.*\/)?\.|.*\.lock\/)/u);

const IMAGE = z.string().regex(/^[a-z0-9][A-Za-z0-9._:/@-]{0,299}$/u);
const HEALTH = z.string().regex(/^\/[A-Za-z0-9._~/-]{0,199}$/u);

const DATA = z
  .string()
  .regex(/^(?=.{2,100}$)(?:\/(?!\.{1,2}(?:\/|$))[A-Za-z0-9._-]+)+$/u);

const MAX_PORT = 65_535;

/** The most domains one project answers on. */
export const MAX_DOMAINS = 5;

/** The most folders one project keeps. */
export const MAX_DATA = 5;

const eachOnce = (list: readonly string[]) =>
  new Set(list).size === list.length;

/** What a machine takes as a project, by the rules it refuses one by. */
export const specSchema = z.strictObject({
  data: z.array(DATA).max(MAX_DATA).refine(eachOnce),
  domains: z.array(DOMAIN).min(1).max(MAX_DOMAINS).refine(eachOnce),
  health: HEALTH,
  https: z.boolean(),
  name: NAME,
  port: z.int().min(1).max(MAX_PORT),
  source: z.discriminatedUnion("kind", [
    z.strictObject({ image: IMAGE, kind: z.literal("image") }),
    z.strictObject({
      branch: BRANCH,
      follow: z.boolean(),
      kind: z.literal("repo"),
      url: z.union([REPO, SSH_REPO]),
    }),
  ]),
});

export type ProjectSpec = z.infer<typeof specSchema>;

/** Whether the machine gets a certificate for each domain, as the form offers it. */
export const HTTPS = [
  { key: "on", label: "HTTPS" },
  { key: "off", label: "HTTP only" },
] as const;

/** When a repo's new commits go live, as the form offers it. */
export const FOLLOWS = [
  { key: "asked", label: "When asked" },
  { key: "push", label: "On each push" },
] as const;

/** A project as the person types it. */
export interface SpecDraft {
  readonly branch: string;
  /** One folder on each line. */
  readonly data: string;
  /** One domain on each line. */
  readonly domains: string;
  readonly follow: (typeof FOLLOWS)[number]["key"];
  readonly health: string;
  readonly https: (typeof HTTPS)[number]["key"];
  readonly image: string;
  readonly name: string;
  readonly port: string;
  readonly source: "image" | "repo";
  readonly url: string;
}

export const EMPTY_SPEC: SpecDraft = {
  branch: "main",
  data: "",
  domains: "",
  follow: "asked",
  health: "/",
  https: "on",
  image: "",
  name: "",
  port: "3000",
  source: "repo",
  url: "",
};

const MAX_NAME = 32;
const MAX_TRIES = 99;

const cutTo = (name: string, letters: number) =>
  name.slice(0, letters).replace(/-$/u, "");

const numbered = (name: string, number: number) => {
  const end = `-${number}`;

  return `${cutTo(name, MAX_NAME - end.length)}${end}`;
};

/**
 * A name for what is at `address`, a repo's or an image's, that `isTaken` does not refuse. Empty
 * where the address holds nothing a name can be made of.
 */
export const nameFor = (
  address: string,
  isTaken: (name: string) => boolean
) => {
  const last = address.split("@sha256:")[0]?.split("/").at(-1) ?? "";
  const [bare = ""] = last.split(":");

  const name = cutTo(
    bare
      .toLowerCase()
      .replace(/\.git$/u, "")
      .replaceAll(/[^a-z0-9]+/gu, "-")
      .replace(/^-/u, ""),
    MAX_NAME
  );

  const others = Array.from({ length: MAX_TRIES }, (_, index) =>
    numbered(name, index + 2)
  );

  return name === ""
    ? ""
    : ([name, ...others].find((each) => !isTaken(each)) ?? name);
};

const addressSchema = z.object({
  branch: z.union([BRANCH, z.null()]),
  url: z.union([REPO, SSH_REPO]),
});

/** Whether a machine takes `url` as a repo's, and `branch` too where there is one. */
export const takesRepo = ({ branch, url }: RepoAddress) =>
  addressSchema.safeParse({ url, branch: branch === "" ? null : branch })
    .success;

/** The last devboxd that refuses a branch with `#`, `@` or `+` in it. */
export const PLAIN_BRANCH_UNTIL = "0.2.0";

/**
 * What to do about a branch with a letter the devboxd of `machine` is too old to take, or null where
 * it takes the branch. One that does not say its version is older than any that takes them.
 */
export const oldBranchProblem = (
  { daemon, name }: Pick<Machine, "daemon" | "name">,
  branch: string
) => {
  const letters = [...new Set(branch.match(/[#@+]/gu))];

  const order = compareVersions(daemon?.version ?? "", PLAIN_BRANCH_UNTIL);

  return letters.length === 0 || (order !== null && order > 0)
    ? null
    : `devbox on ${name} is too old to take ${either(letters)} in a branch. Root on ${name} updates it with daemon.sh, then it takes this branch.`;
};

/** What a project was last asked to be, as the form starts from it. */
export const draftOf = ({
  spec: {
    data,
    domains,
    health,
    https,
    name,
    port,
    source: { branch, follow, image, url },
  },
}: Pick<Project, "spec">) =>
  ({
    health,
    name,
    data: data.join("\n"),
    domains: domains.join("\n"),
    follow: follow === true ? "push" : "asked",
    https: https ? "on" : "off",
    image: image ?? "",
    branch: branch ?? EMPTY_SPEC.branch,
    port: String(port),
    source: image === undefined ? "repo" : "image",
    url: url ?? "",
  }) satisfies SpecDraft;

const listIn = (text: string) =>
  text.split(/[\s,]+/u).filter((each) => each !== "");

const folderOf = (typed: string) =>
  typed.length > 1 ? typed.replace(/\/$/u, "") : typed;

const domainOf = (typed: string) =>
  typed
    .toLowerCase()
    .replace(/^https?:\/\//u, "")
    .replace(/\/$/u, "");

const pathOf = (typed: string) =>
  typed === "" || typed.startsWith("/") ? typed : `/${typed}`;

/**
 * What a machine is sent for `draft`, whether it takes it or not. A name, a domain and a path are
 * read as they are often typed or pasted: `My App`, `https://app.example.com/` and `healthz`.
 */
export const specOf = (draft: SpecDraft) =>
  ({
    data: listIn(draft.data).map(folderOf),
    domains: listIn(draft.domains).map(domainOf),
    health: pathOf(draft.health.trim()),
    https: draft.https === "on",
    name: nameIn(draft.name),
    port: /^\d+$/u.test(draft.port.trim()) ? Number(draft.port) : 0,
    source:
      draft.source === "image"
        ? { image: draft.image.trim(), kind: "image" }
        : {
            branch: draft.branch.trim(),
            follow: draft.follow === "push",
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
    "Use an address such as https://github.com/example/web, or git@github.com:example/web.git for a private repo.",
  ],
  ["branch", "Use a branch such as main."],
  ["image", "Use a public image such as ghcr.io/example/web:1."],
  [
    "domains",
    `Use 1 to ${MAX_DOMAINS} domains such as app.example.com, each once, one on each line.`,
  ],
  [
    "data",
    `Use up to ${MAX_DATA} folders such as /app/data, each once, one on each line.`,
  ],
]);

const HOST_FIRST = /^(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/|$)/iu;

const HOST_IN_PATH = "Leave the domain out and start with /, such as /healthz.";

const placeOf = (at: readonly PropertyKey[]) =>
  String(at[0] === "source" ? at[1] : at[0]);

const textAt = (draft: SpecDraft, place: string) =>
  z.record(z.string(), z.string()).parse(draft)[place] ?? "";

/** Every field of a draft that a machine would refuse, with what to do about each. */
export const specProblems = (draft: SpecDraft) => {
  const read = specSchema.safeParse(specOf(draft));

  const problems = new Map<string, string>(
    (read.error?.issues ?? []).map(({ path }) => {
      const place = placeOf(path);

      return [
        place,
        textAt(draft, place).trim() === "" ? EMPTY : (SAYS.get(place) ?? EMPTY),
      ];
    })
  );

  if (HOST_FIRST.test(draft.health.trim())) {
    problems.set("health", HOST_IN_PATH);
  }

  return problems;
};

/**
 * What each field goes in as, for the ones whose words `specOf` reads as something else, so the form
 * can say it before it is sent. A field a machine would refuse is not among them.
 */
export const sentOf = (draft: SpecDraft) => {
  const problems = specProblems(draft);
  const { data, domains, health, name } = specOf(draft);

  const read = [
    ["name", draft.name.trim(), name],
    ["health", draft.health.trim(), health],
    ["domains", listIn(draft.domains).join(", "), domains.join(", ")],
    ["data", listIn(draft.data).join(", "), data.join(", ")],
  ] as const;

  return new Map<string, string>(
    read.flatMap(([place, typed, sent]) =>
      typed === sent || problems.has(place) ? [] : [[place, sent]]
    )
  );
};

/** The form's fields in the order they stand, for the first one that has to change. */
export const SPEC_PLACES = [
  "url",
  "image",
  "domains",
  "name",
  "branch",
  "port",
  "health",
  "data",
] as const;

export type SpecPlace = (typeof SPEC_PLACES)[number];
