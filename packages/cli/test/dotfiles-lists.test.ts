import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";

import { listsOn, machineToCopyTo } from "./support/copying.ts";
import { backOn, putFiles, statusOn } from "./support/dotfiles-machine.ts";
import { dotFile } from "./support/dotfiles.ts";
import { recordFile, write } from "./support/files.ts";

const ZSHRC = [dotFile(".zshrc", "alias gs='git status -sb'\n")];

const BRINGS = {
  agents: ["claude", "codex"],
  skills: ["acme/skills@two"],
  tools: ["go", "rust"],
};

const YES = { answers: ["y", "y"] };

describe("the agents, skills and tools of a set", () => {
  test("are added by devbox up after a yes, and what was there stays", async () => {
    const { m, ups } = await machineToCopyTo();

    const { code, err } = await putFiles(m, ZSHRC, YES, BRINGS);

    expect(code).toBe(0);
    expect(err).toMatch(/Adds Codex, Rust(?:,| and) acme\/skills@two/u);
    expect(ups).toHaveLength(1);
    expect(await listsOn(m)).toMatchObject({
      agents: ["claude", "codex"],
      apps: ["t3", "herdr"],
      skills: ["acme/skills@one", "acme/skills@two"],
      tools: ["go", "rust"],
    });
  });

  test("run no devbox up where the machine has them all", async () => {
    const { m, ups } = await machineToCopyTo();

    await putFiles(m, ZSHRC, {}, { agents: ["claude"], tools: ["go"] });

    expect(ups).toEqual([]);
  });

  test("restart T3 Code only after a yes to that too", async () => {
    const no = await machineToCopyTo();
    await putFiles(no.m, ZSHRC, { answers: ["y", "n"] }, BRINGS);
    const yes = await machineToCopyTo();
    await putFiles(yes.m, ZSHRC, YES, BRINGS);

    expect(no.ups[0]).toContain("--no-restart");
    expect(yes.ups[0]).toContain("--restart");
  });

  test("come and go after a no without a trace", async () => {
    const { m, ups } = await machineToCopyTo();
    const before = await listsOn(m);

    await putFiles(m, ZSHRC, { answers: ["n"] }, BRINGS);

    expect(ups).toEqual([]);
    expect(await listsOn(m)).toEqual(before);
  });

  test("this devbox does not know are named and left out", async () => {
    const { m, ups } = await machineToCopyTo();
    write(path.join(m.home, ".local/bin/mise"), "");

    const { code, err } = await putFiles(
      m,
      ZSHRC,
      {},
      { agents: ["made-up-agent"], tools: ["go", "made-up-tool", "gh"] }
    );

    expect(code).toBe(0);
    expect(err).toContain("Leaves out made-up-agent, made-up-tool and gh");
    expect(ups).toEqual([]);
  });

  test("outside devbox's own tools come too, without the ones mise does not take", async () => {
    const { m } = await machineToCopyTo();
    write(path.join(m.home, ".local/bin/mise"), "");

    const { code, err } = await putFiles(m, ZSHRC, YES, {
      agents: ["codex"],
      tools: ["jq", "rg"],
    });

    expect(code).toBe(0);
    expect(err).toContain("Leaves out rg");
    expect(await listsOn(m)).toMatchObject({
      agents: ["claude", "codex"],
      tools: ["go", "jq"],
    });
  });

  test("an earlier version brought go with it, and what the machine had stays", async () => {
    const { m } = await machineToCopyTo();
    await putFiles(m, ZSHRC, YES, BRINGS);

    const { err } = await putFiles(m, ZSHRC, YES, { n: 2 });

    expect(err).toMatch(/Takes off Codex, Rust(?:,| and) acme\/skills@two/u);
    expect(await listsOn(m)).toMatchObject({
      agents: ["claude"],
      skills: ["acme/skills@one"],
      tools: ["go"],
    });
  });

  test("are still owed when devbox up fails, and the next command tries again", async () => {
    const { m, ups } = await machineToCopyTo();
    const record = readFileSync(recordFile(m), "utf-8");
    write(recordFile(m), record.replace('"3773"', '"made-up"'));

    const { code, err } = await putFiles(m, ZSHRC, YES, BRINGS);

    expect(code).toBe(1);
    expect(err).toContain("the files are in place");
    write(recordFile(m), record);
    const again = await statusOn(m, YES);
    expect(again.err).toContain("devbox up has not done that yet");
    expect(ups).toHaveLength(2);
    const { tools } = await listsOn(m);
    expect(tools).toEqual(["go", "rust"]);

    const { err: last } = await statusOn(m, { answers: [] });
    expect(last).not.toContain("devbox up has not done that yet");
  });

  test("stay after going back, which says how they come off", async () => {
    const { m } = await machineToCopyTo();
    await putFiles(m, ZSHRC, YES, BRINGS);

    const { err } = await backOn(m);

    expect(err).toContain("devbox up --remove codex,rust,acme/skills@two");
    const { tools } = await listsOn(m);
    expect(tools).toEqual(["go", "rust"]);
  });
});
