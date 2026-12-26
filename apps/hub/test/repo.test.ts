import { expect, test } from "bun:test";

import { hostAndPath, isSshRepo, keysPage, repoPage } from "@/lib/repo";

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
