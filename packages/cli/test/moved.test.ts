import { expect, test } from "bun:test";
import path from "node:path";

import { checkoutOf, selfOf } from "../src/machine/host.ts";

const ROOT = path.resolve(import.meta.dir, "../../..");

const versionVia = (script: string) => {
  const ran = Bun.spawnSync(["bun", path.join(ROOT, script), "--version"], {
    env: { PATH: process.env.PATH ?? "", NO_COLOR: "1" },
  });

  return { code: ran.exitCode, out: ran.stdout.toString() };
};

test("a machine that still starts devbox by its old path runs the same devbox", () => {
  const moved = versionVia("packages/cli/src/cli.ts");

  expect(moved.code).toBe(0);
  expect(moved.out).not.toBe("");
  expect(versionVia("apps/cli/src/cli.ts")).toEqual(moved);
});

test("a devbox started by its old path names the new one, in the same checkout", () => {
  const self = selfOf("/opt/bun", "/opt/devbox/apps/cli/src/cli.ts");

  expect(self).toEqual(["/opt/bun", "/opt/devbox/packages/cli/src/cli.ts"]);
  expect(checkoutOf(self)).toEqual(
    checkoutOf(["/opt/bun", "/opt/devbox/apps/cli/src/cli.ts"])
  );
});

test("a compiled devbox starts again as the binary alone", () => {
  expect(selfOf("/usr/local/bin/devbox", "/$bunfs/root/devbox")).toEqual([
    "/usr/local/bin/devbox",
  ]);
});
