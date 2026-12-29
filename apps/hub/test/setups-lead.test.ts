import { describe, expect, test } from "bun:test";

import { hrefOf, isSetups, parseRoute, setupPageOf } from "@/lib/route";
import type { SetupsRoute } from "@/lib/route";
import { isFilesOnly, leadOf } from "@/lib/setups-lead";

import { setupOf } from "../../../packages/cli/test/support/setups";
import type { Setup } from "../../../packages/machine/src/setup";

const at = (hash: string) => {
  const route = parseRoute(hash);

  return isSetups(route) ? route : expect.unreachable();
};

const keeping = (id: string, machines: readonly string[]) =>
  setupOf(machines, [], { id }) satisfies Setup;

const DAY = keeping("4a1f0c9e27b3", ["desk-1", "laptop"]);
const NIGHT = keeping("c07d5be18f42", ["mini"]);
const FILES = keeping("9e63a7d0b581", []);

const NONE: readonly Setup[] = [];

describe("an address of the setups", () => {
  test.each([
    ["#/setups", NONE, null],
    ["#/setups", [DAY], "#/setups/4a1f0c9e27b3"],
    ["#/setups", [FILES], null],
    ["#/setups", [DAY, FILES], null],
    ["#/dotfiles", NONE, "#/setups"],
    ["#/dotfiles", [DAY], "#/setups/4a1f0c9e27b3/files"],
    ["#/dotfiles", [DAY, FILES], "#/setups"],
    ["#/copy", [DAY], null],
    ["#/copy?from=desk-1&to=new-1", NONE, null],
    [
      "#/copy?from=desk-1&to=new-1",
      [DAY, NIGHT],
      "#/setups/4a1f0c9e27b3/join?machine=new-1",
    ],
    [
      "#/copy?from=new-1&to=Desk-1",
      [DAY],
      "#/setups/4a1f0c9e27b3/join?machine=new-1",
    ],
    ["#/copy?from=desk-1&to=laptop", [DAY], "#/setups/4a1f0c9e27b3"],
    ["#/copy?from=desk-1&to=mini", [DAY, NIGHT], null],
    [
      "#/setups/new?machine=new-1",
      [DAY, FILES],
      "#/setups/4a1f0c9e27b3/join?machine=new-1",
    ],
    ["#/setups/new?machine=new-1", [DAY, NIGHT], null],
    ["#/setups/4a1f0c9e27b3", [DAY], null],
    ["#/setups/4a1f0c9e27b3/files", [DAY], null],
  ])("%s with the setups %# leads to %p", (hash, setups, to) => {
    const lead = leadOf(at(hash), setups, false);

    expect(lead === null ? null : hrefOf(lead)).toBe(to);
  });

  test("stays on the list while new files wait there", () => {
    expect(leadOf(at("#/setups"), [DAY], true)).toBeNull();
    expect(leadOf(at("#/dotfiles"), [DAY], true)).toEqual({ kind: "setups" });
  });

  const KEPT = [NONE, [DAY], [FILES], [DAY, NIGHT], [DAY, NIGHT, FILES]];

  const HASHES = [
    "#/setups",
    "#/dotfiles",
    "#/setups/new",
    "#/copy?from=desk-1&to=laptop",
    "#/copy?from=desk-1&to=new-1",
    "#/copy?to=mini",
  ];

  test.each(
    HASHES.flatMap((hash) => KEPT.map((setups) => [hash, setups] as const))
  )("never leads in a circle from %s", (hash, setups) => {
    for (const hasNewFiles of [true, false]) {
      let route: SetupsRoute | null = at(hash);
      let steps = 0;

      while (route !== null && steps < 4) {
        const lead = leadOf(route, setups, hasNewFiles);

        route = lead === null ? null : at(hrefOf(lead));
        steps += 1;
      }

      expect(steps).toBeLessThan(4);
    }
  });
});

describe("files on a page of their own", () => {
  test.each([
    ["#/setups/devbox/files", true],
    ["#/setups/new/files", true],
    ["#/setups/4a1f0c9e27b3/files", false],
    ["#/setups/4a1f0c9e27b3/files?file=.zshrc", false],
    ["#/setups/4a1f0c9e27b3/files/use", true],
    ["#/setups/4a1f0c9e27b3/files/changes", true],
    ["#/setups/0000deadbeef/files", true],
    ["#/setups/4a1f0c9e27b3", false],
    ["#/dotfiles", false],
  ])("are %s: %p", (hash, isOnly) => {
    expect(isFilesOnly(at(hash), [DAY])).toBe(isOnly);
  });

  test("are not known for a setup before the hub said which it keeps", () => {
    expect(isFilesOnly(at("#/setups/0000deadbeef/files"), null)).toBe(false);
  });
});

const pages = (hashes: readonly string[]) =>
  new Set(hashes.map((hash) => setupPageOf(at(hash)))).size;

test("the tabs and the dialogs of one setup are one page, and any other is another", () => {
  expect(
    pages([
      "#/setups/4a1f0c9e27b3",
      "#/setups/4a1f0c9e27b3/changes",
      "#/setups/4a1f0c9e27b3/join?machine=mini",
      "#/setups/4a1f0c9e27b3/files",
      "#/setups/4a1f0c9e27b3/files?file=.zshrc",
    ])
  ).toBe(1);
  expect(
    pages([
      "#/setups",
      "#/setups/new",
      "#/setups/4a1f0c9e27b3",
      "#/setups/4a1f0c9e27b3/sign-in",
      "#/setups/4a1f0c9e27b3/files/use",
      "#/setups/4a1f0c9e27b3/files/changes",
      "#/setups/c07d5be18f42",
    ])
  ).toBe(7);
});
