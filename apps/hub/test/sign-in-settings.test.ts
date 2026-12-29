import { describe, expect, test } from "bun:test";

import {
  githubCallbackUrl,
  githubSettings,
  githubSettingsText,
} from "@/lib/sign-in-settings";

describe("setting up GitHub sign-in", () => {
  test("the callback URL is the page's own address and GitHub's callback path", () => {
    expect(githubCallbackUrl("https://hub.example.com")).toBe(
      "https://hub.example.com/api/auth/callback/github"
    );
    expect(githubCallbackUrl("https://edge-7.tail1234.ts.net:3780")).toBe(
      "https://edge-7.tail1234.ts.net:3780/api/auth/callback/github"
    );
  });

  test("the settings to copy fill in HUB_URL with the page's address and leave the rest to fill", () => {
    expect(githubSettingsText("https://hub.example.com")).toBe(
      [
        "HUB_URL=https://hub.example.com",
        "GITHUB_CLIENT_ID=",
        "GITHUB_CLIENT_SECRET=",
        "HUB_GITHUB_USERS=",
      ].join("\n")
    );
  });

  test("each setting says in one sentence what it is, and none holds a secret", () => {
    const settings = githubSettings("https://hub.example.com");

    expect(settings.map(({ name }) => name)).toEqual([
      "HUB_URL",
      "GITHUB_CLIENT_ID",
      "GITHUB_CLIENT_SECRET",
      "HUB_GITHUB_USERS",
    ]);

    for (const { about } of settings) {
      expect(about.split(". ")).toHaveLength(1);
      expect(about.endsWith(".")).toBe(true);
    }

    expect(settings.filter(({ value }) => value !== "")).toHaveLength(1);
  });
});
