import { describe, expect, test } from "bun:test";

import {
  changesOf,
  missesChangeset,
  notesFor,
  releaseDue,
} from "@devbox/daemon/release.ts";

const misses = (nameStatus: string) => missesChangeset(changesOf(nameStatus));

describe("a pull request's changeset", () => {
  test("is missing when it changes devboxd and adds none", () => {
    expect(misses("M\tpackages/daemon/src/main.ts\n")).toBe(true);
  });

  test("is missing when a file moves into what devboxd is built from", () => {
    expect(
      misses("R087\tpackages/cli/src/old.ts\tpackages/machine/src/new.ts\n")
    ).toBe(true);
  });

  test("is there when a change to the machine package adds one", () => {
    expect(
      misses(
        "M\tpackages/machine/src/apps.ts\nA\t.changeset/quiet-owls-sing.md\n"
      )
    ).toBe(false);
  });

  test("is not needed when only the hub changes", () => {
    expect(misses("M\tapps/hub/app/page.tsx\nM\tREADME.md\n")).toBe(false);
  });

  test("passes the pull request that versions devboxd", () => {
    expect(
      misses(
        [
          "D\t.changeset/quiet-owls-sing.md",
          "M\tpackages/daemon/package.json",
          "A\tpackages/daemon/CHANGELOG.md",
        ].join("\n")
      )
    ).toBe(false);
  });

  test("does not count the changeset README or an edit to an old changeset", () => {
    expect(
      misses("M\tpackages/daemon/src/main.ts\nA\t.changeset/README.md\n")
    ).toBe(true);
    expect(
      misses(
        "M\tpackages/daemon/src/main.ts\nM\t.changeset/quiet-owls-sing.md\n"
      )
    ).toBe(true);
  });
});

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

  test("is not due once a newer one is out, so an old run started again never becomes the latest", () => {
    const tags = ["0.9.0", "0.10.0", "0.10.1"].map((out) => `devboxd-v${out}`);
    const notes = "## 0.9.1\n\n- A fix.\n\n## 0.11.0\n\n- A feature.\n";

    expect(releaseDue(notes, "0.9.1", tags).due).toBe(false);
    expect(releaseDue(notes, "0.11.0", tags).due).toBe(true);
    expect(releaseDue(notes, "0.11.0", [...tags, "devboxd-vnext"]).due).toBe(
      true
    );
  });

  test("is not due when the changelog has no notes for the version", () => {
    expect(releaseDue(CHANGELOG, "0.0.0", []).due).toBe(false);
  });
});
