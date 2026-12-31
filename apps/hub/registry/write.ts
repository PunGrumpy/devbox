import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { listFrom } from "./list";

const OUT = path.join(import.meta.dir, "tools.json");
const home = await mkdtemp(path.join(tmpdir(), "devbox-registry-"));

const run = (
  command: string[],
  cwd: string,
  env: Record<string, string | undefined> = process.env
) => {
  const { stdout, success } = Bun.spawnSync(command, { cwd, env });

  if (!success) {
    throw new Error(`${command.join(" ")} failed.`);
  }

  return stdout.toString();
};

const mise = (...args: readonly string[]) =>
  run(["mise", ...args], home, {
    HOME: home,
    MISE_CEILING_PATHS: home,
    PATH: process.env.PATH,
  });

try {
  const [version = ""] = mise("--version").split(" ");
  const list = listFrom(version, mise("registry", "--json"));

  await Bun.write(OUT, JSON.stringify(list));
  run(["bunx", "oxfmt", OUT], import.meta.dir);
} finally {
  await rm(home, { force: true, recursive: true });
}
