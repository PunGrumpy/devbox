import { ProjectSource, SecretName } from "@devbox/machine/project.ts";
import { Effect, Option, Schema } from "effect";

import { askGitHub } from "./github.ts";
import type { GitHubSignIn } from "./github.ts";
import { json, refuse } from "./login.ts";
import type { HubRequest } from "./login.ts";

/** Where the page asks what a repo says of how to deploy it. */
export const REPO_PATH = "/api/repo";

/** What to read of a public repo. */
export interface RepoAsk {
  readonly ask: "repo";
  /** The git host, such as `https://github.com`. */
  readonly origin: string;
  readonly repo: string;
  /** Null for the repo's default branch. */
  readonly branch: string | null;
}

const ADDRESS =
  /^(?<origin>https:\/\/[a-z0-9.-]+(?::\d{1,5})?)\/(?<repo>[A-Za-z0-9_~][\w.~-]*\/[A-Za-z0-9_~][\w.~-]*?)(?:\.git)?\/?$/u;

const NOT_A_REPO = refuse(
  400,
  "The hub reads a repo at an address like https://github.com/owner/repo, and a branch by its name. Fill in the rest by hand."
);

const NO_GITHUB = refuse(
  400,
  "This hub has no GitHub to read. Fill in the rest by hand."
);

const isSource = Schema.is(ProjectSource);

/** The repo a `GET /api/repo` names, or the reply that refuses it. */
export const repoAsk = (request: HubRequest) => {
  if (request.method !== "GET") {
    return refuse(405, "Use GET.", { allow: "GET" });
  }

  const { searchParams } = new URL(request.url, "http://hub");
  const address = searchParams.get("url")?.trim() ?? "";
  const branch = searchParams.get("branch")?.trim() ?? "";
  const { origin = "", repo = "" } = ADDRESS.exec(address)?.groups ?? {};

  return isSource({
    branch: branch === "" ? "main" : branch,
    follow: false,
    kind: "repo",
    url: `${origin}/${repo}`,
  })
    ? ({
        origin,
        repo,
        ask: "repo",
        branch: branch === "" ? null : branch,
      } satisfies RepoAsk)
    : NOT_A_REPO;
};

const About = Schema.fromJsonString(
  Schema.Struct({ default_branch: Schema.String })
);

const Listing = Schema.fromJsonString(
  Schema.Array(Schema.Struct({ name: Schema.String, type: Schema.String }))
);

const TCP_PORT = /^(?<port>\d{1,5})(?:\/tcp)?$/iu;
const MAX_PORT = 65_535;

/** The first port the last stage of a Dockerfile exposes over TCP, or null when it names none. */
export const portIn = (dockerfile: string) => {
  const lines = dockerfile.split("\n").map((line) => {
    const [instruction = "", ...words] = line.trim().split(/\s+/u);

    return { words, instruction: instruction.toUpperCase() };
  });

  const last = lines.slice(
    lines.findLastIndex(({ instruction }) => instruction === "FROM") + 1
  );

  const ports = last.flatMap(({ instruction, words }) =>
    instruction === "EXPOSE"
      ? words.map((word) => Number(TCP_PORT.exec(word)?.groups?.port))
      : []
  );

  return ports.find((port) => port >= 1 && port <= MAX_PORT) ?? null;
};

const NAMED = /^\s*(?:export\s+)?(?<name>\w+)\s*=\s*/u;
const QUOTE = /^["'`]/u;

const closeOf = (value: string) =>
  value.startsWith("-----BEGIN ")
    ? "-----END "
    : (QUOTE.exec(value)?.at(0) ?? null);

const isClosed = (text: string, close: string) =>
  text.replaceAll(`\\${close}`, "").includes(close);

const isSecretName = Schema.is(SecretName);
const MAX_NAMES = 100;

/**
 * The names an env file sets, never a value: each once, at most 100, without the `PORT` a machine sets.
 * The lines of a quoted value or a key are not names, though base64 ends with `=`, and a quote that
 * never closes ends the names.
 */
export const namesIn = (envFile: string) => {
  const names = new Set<string>();
  let close: string | null = null;

  for (const line of envFile.split("\n")) {
    if (close !== null) {
      close = isClosed(line, close) ? null : close;
      continue;
    }

    const [set = "", name = ""] = NAMED.exec(line) ?? [];
    const value = line.slice(set.length);
    const opened = set === "" ? null : closeOf(value);

    if (opened !== null && !isClosed(value.slice(1), opened)) {
      close = opened;
    }

    if (name !== "PORT" && isSecretName(name)) {
      names.add(name);
    }
  }

  return [...names].slice(0, MAX_NAMES);
};

const ENV_FILES = [".env.example", ".env.sample"];

const NO_ANSWER = refuse(502, "GitHub did not answer. Try again in a moment.");

const WAIT = refuse(
  429,
  "GitHub asks the hub to wait before it reads more. Fill in the rest by hand, or try again later."
);

const MOVED = refuse(404, "This repo has moved. Give the address it has now.");

const refusalOf = (status: number, missing: string) => {
  switch (status) {
    case 301:
    case 307: {
      return MOVED;
    }

    case 403:
    case 429: {
      return WAIT;
    }

    case 404: {
      return refuse(404, missing);
    }

    default: {
      return NO_ANSWER;
    }
  }
};

const parsed =
  <A>(schema: Schema.Codec<A, string>) =>
  (body: string) =>
    Option.match(Schema.decodeUnknownOption(schema)(body), {
      onNone: () => Effect.fail(NO_ANSWER),
      onSome: (value) => Effect.succeed(value),
    });

const RAW = "application/vnd.github.raw+json";

/**
 * What a deploy needs to know of a public repo, or a refusal. It gives no value from the example env
 * file, since some people leave a real one in it.
 */
export const readRepo = (
  { branch: asked, origin, repo }: RepoAsk,
  github: Option.Option<GitHubSignIn>
) =>
  Effect.gen(function* () {
    if (Option.isNone(github)) {
      return NO_GITHUB;
    }

    const { web } = github.value.hosts;

    if (web !== origin) {
      return refuse(
        400,
        `The hub reads only repos on ${web}. Fill in the rest by hand.`
      );
    }

    const read = (path: string, missing: string, accept?: string) =>
      Effect.flatMap(
        askGitHub(github.value, path, accept),
        Option.match({
          onNone: () => Effect.fail(NO_ANSWER),
          onSome: ({ body, status }) =>
            status === 200
              ? Effect.succeed(body)
              : Effect.fail(refusalOf(status, missing)),
        })
      );

    const about = yield* Effect.flatMap(
      read(
        `/repos/${repo}`,
        `GitHub shows no public repo at ${repo}. A private one is named by its ssh address.`
      ),
      parsed(About)
    );

    const branch = asked ?? about.default_branch;
    const ref = new URLSearchParams({ ref: branch }).toString();

    const listing = yield* Effect.flatMap(
      read(
        `/repos/${repo}/contents/?${ref}`,
        `${repo} has no files on a branch named ${branch}.`
      ),
      parsed(Listing)
    );

    const files = new Set(
      listing.flatMap(({ name, type }) => (type === "dir" ? [] : [name]))
    );

    const textOf = (name: string | undefined) =>
      name === undefined || !files.has(name)
        ? Effect.succeed("")
        : read(
            `/repos/${repo}/contents/${name}?${ref}`,
            `GitHub lists ${name} in ${repo} and does not give it.`,
            RAW
          );

    const [dockerfile, envFile] = yield* Effect.all(
      [textOf("Dockerfile"), textOf(ENV_FILES.find((name) => files.has(name)))],
      { concurrency: "unbounded" }
    );

    return json(200, {
      branch,
      dockerfile: files.has("Dockerfile"),
      env: namesIn(envFile),
      port: portIn(dockerfile),
    });
  }).pipe(Effect.catch(Effect.succeed));
