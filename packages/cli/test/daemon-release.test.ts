import { describe, expect, test } from "bun:test";

import { latestTag, nextVersion } from "@devbox/daemon/release.ts";

describe("the next devboxd release", () => {
  test("moves one step past the newest release, by number and not by spelling", () => {
    const tags = ["devboxd-v0.9.0", "devboxd-v0.10.2", "devboxd-v0.2.7"];

    expect(latestTag(tags)).toBe("devboxd-v0.10.2");
    expect(nextVersion(tags, "patch")).toBe("0.10.3");
    expect(nextVersion(tags, "minor")).toBe("0.11.0");
    expect(nextVersion(tags, "major")).toBe("1.0.0");
  });

  test("counts only tags that are a release", () => {
    const tags = [
      "devboxd-v0.1.0",
      "devboxd-v9.0.0-rc.1",
      "v7.0.0",
      "devboxd-vnext",
    ];

    expect(latestTag(tags)).toBe("devboxd-v0.1.0");
    expect(nextVersion(tags, "patch")).toBe("0.1.1");
  });

  test("starts from nothing when there is no release yet", () => {
    expect(latestTag([])).toBeNull();
    expect(nextVersion([], "minor")).toBe("0.1.0");
  });
});
