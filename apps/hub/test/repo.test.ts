import { expect, test } from "bun:test";

import {
  addressIn,
  hostAndPath,
  isOnlyOwner,
  isSshRepo,
  keysPage,
  namesRepo,
  repoPage,
  sshOf,
} from "@/lib/repo";

test("a repo reads the same however its address is written", () => {
  expect(hostAndPath("https://github.com/example/web.git")).toBe(
    "github.com/example/web"
  );
  expect(hostAndPath("git@github.com:example/web.git")).toBe(
    "github.com/example/web"
  );
  expect(isSshRepo("git@github.com:example/web")).toBe(true);
  expect(isSshRepo("https://github.com/example/web")).toBe(false);
});

test("a private repo leads to its page only on a host the page knows", () => {
  expect(repoPage("git@github.com:example/web.git")).toBe(
    "https://github.com/example/web"
  );
  expect(repoPage("https://git.example.com:8443/team/web")).toBe(
    "https://git.example.com:8443/team/web"
  );
  expect(repoPage("git@git.example.com:team/web")).toBeNull();
});

test("a deploy key goes where the repo's host takes one", () => {
  expect(keysPage("git@github.com:example/web.git")).toEqual({
    href: "https://github.com/example/web/settings/keys/new",
    name: "GitHub",
  });
  expect(keysPage("git@gitlab.com:team/apps/web")?.href).toBe(
    "https://gitlab.com/team/apps/web/-/settings/repository"
  );
  expect(keysPage("git@git.example.com:team/web")).toBeNull();
});

test.each([
  ["https://github.com/example/web", "https://github.com/example/web", null],
  [" https://github.com/example/web/ ", "https://github.com/example/web", null],
  ["github.com/example/web.git", "https://github.com/example/web.git", null],
  ["HTTPS://github.com/example/web", "https://github.com/example/web", null],
  [
    "https://github.com/example/web/tree/feat/new?tab=readme-ov-file#run",
    "https://github.com/example/web",
    "feat/new",
  ],
  [
    "https://github.com/example/web/tree/fix/%231284-login#readme",
    "https://github.com/example/web",
    "fix/#1284-login",
  ],
  [
    "https://github.com/example/web/tree/renovate/@types/node",
    "https://github.com/example/web",
    "renovate/@types/node",
  ],
  [
    "https://github.com/example/web/tree/feature/c++-build",
    "https://github.com/example/web",
    "feature/c++-build",
  ],
  [
    "https://github.com/example/web/tree/half%2",
    "https://github.com/example/web",
    "half%2",
  ],
  [
    "https://github.com/example/web/issues/7",
    "https://github.com/example/web",
    null,
  ],
  ["gitlab.com/team/apps/web", "https://gitlab.com/team/apps/web", null],
  ["git@github.com:example/web.git", "git@github.com:example/web.git", null],
  ["web", "web", null],
])("%s is the repo at %s", (typed, url, branch) => {
  expect(addressIn(typed)).toEqual({ branch, url });
});

test("an address names a repo once it goes past the owner", () => {
  expect(namesRepo("https://github.com/example/web")).toBe(true);
  expect(namesRepo("git@github.com:example/web")).toBe(true);
  expect(namesRepo("https://github.com/example")).toBe(false);
  expect(namesRepo("https://github.com/example/")).toBe(false);
  expect(namesRepo("web")).toBe(false);
});

test("an address stops at its owner only on a host whose repos are below one", () => {
  expect(isOnlyOwner("https://github.com/example")).toBe(true);
  expect(isOnlyOwner("https://github.com/example/web")).toBe(false);
  expect(isOnlyOwner("https://git.example.com/web")).toBe(false);
});

test("a private repo's ssh address comes from its web one", () => {
  expect(sshOf("https://github.com/example/web")).toBe(
    "git@github.com:example/web.git"
  );
  expect(sshOf("https://gitlab.com/team/apps/web.git")).toBe(
    "git@gitlab.com:team/apps/web.git"
  );
});
