import { describe, expect, test } from "bun:test";

import { notesFor, releaseDue } from "@devbox/daemon/release.ts";

const CHANGELOG = `# @devbox/daemon

## 0.2.0

### Minor Changes

- devboxd restarts a unit.

## 0.1.0

### Minor Changes

- devboxd is the daemon a machine runs as root.
`;

describe("a release's notes", () => {
  test("are its section of the changelog, cut at the next version", () => {
    expect(notesFor(CHANGELOG, "0.2.0")).toBe(
      "### Minor Changes\n\n- devboxd restarts a unit."
    );
    expect(notesFor(CHANGELOG, "0.1.0")).toBe(
      "### Minor Changes\n\n- devboxd is the daemon a machine runs as root."
    );
  });

  test("are null for a version the changelog does not have", () => {
    expect(notesFor(CHANGELOG, "0.3.0")).toBeNull();
    expect(notesFor(CHANGELOG, "0.2")).toBeNull();
    expect(notesFor("", "0.1.0")).toBeNull();
  });
});

describe("a release", () => {
  test("is due when the changelog has its notes and no tag names it", () => {
    expect(releaseDue(CHANGELOG, "0.2.0", ["devboxd-v0.1.0"]).due).toBe(true);
  });

  test("is not due once its tag exists, so a second run publishes nothing", () => {
    expect(
      releaseDue(CHANGELOG, "0.2.0", ["devboxd-v0.1.0", "devboxd-v0.2.0"]).due
    ).toBe(false);
  });

  test("is not due when the changelog has no notes for the version", () => {
    expect(releaseDue(CHANGELOG, "0.0.0", []).due).toBe(false);
  });
});
