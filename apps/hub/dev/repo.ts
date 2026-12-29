import type { RepoSaid } from "@/lib/repo-look";

import type { Dataset } from "./datasets";
import { refuse } from "./refuse";

const HTTP_BAD_REQUEST = 400;
const HTTP_NOT_FOUND = 404;
const HTTP_TOO_MANY = 429;

const ON_GITHUB =
  /^https:\/\/github\.com\/(?<repo>[\w~-][\w.~-]*\/[\w~-][\w.~-]*?)(?:\.git)?$/u;

const FIRST_LETTER = 65;

const LONG = Array.from(
  { length: 24 },
  (_, index) =>
    `CUSTOMER_ONBOARDING_PRIMARY_READ_WRITE_DATABASE_CONNECTION_URL_${String.fromCodePoint(FIRST_LETTER + index)}`
);

const SAID = new Map<string, Partial<RepoSaid>>([
  ["no-dockerfile", { dockerfile: false, port: null }],
  ["no-port", { env: [], port: null }],
  ["no-env", { env: [] }],
]);

/** What the hub says of a public repo. The repo's own name picks what is wrong with it. */
export const repoReply = (url: URL, dataset: Dataset) => {
  const { repo } =
    ON_GITHUB.exec(url.searchParams.get("url") ?? "")?.groups ?? {};

  if (repo === undefined) {
    return refuse(
      HTTP_BAD_REQUEST,
      "The hub reads a repo at an address like https://github.com/owner/repo, and a branch by its name. Fill in the rest by hand."
    );
  }

  const [, name = ""] = repo.split("/");

  if (name === "private") {
    return refuse(
      HTTP_NOT_FOUND,
      `GitHub shows no public repo at ${repo}. A private one is named by its ssh address.`
    );
  }

  if (name === "busy") {
    return refuse(
      HTTP_TOO_MANY,
      "GitHub asks the hub to wait before it reads more. Fill in the rest by hand, or try again later."
    );
  }

  return Response.json({
    branch: url.searchParams.get("branch") ?? "main",
    dockerfile: true,
    env: dataset === "worst" ? LONG : ["DATABASE_URL", "SESSION_SECRET"],
    port: 8080,
    ...SAID.get(name),
  } satisfies RepoSaid);
};
