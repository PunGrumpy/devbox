import { describe, expect, test } from "bun:test";
import {
  appendFileSync,
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readlinkSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

import { SOURCED_BY_DEVBOX } from "@devbox/machine/dotfiles-here.ts";
import { Effect, FileSystem, Layer, PlatformError } from "effect";

import { SHELL_DIR, setupShell } from "../src/machine/shell.ts";
import { makeMachine } from "./support/host.ts";
import type { FakeMachine } from "./support/host.ts";
import { runWith } from "./support/run.ts";

const passwd = (shell: string) => (argv: readonly string[]) => {
  if (argv[0] === "getent") {
    return { code: 0, stdout: `me:x:1:1::/home/me:${shell}\n`, stderr: "" };
  }

  if (argv[0] === "sudo" && argv[2] === "chsh") {
    return { code: 0, stdout: "", stderr: "" };
  }
};

const setup = async (m: FakeMachine) =>
  await runWith(m, setupShell(m.home, m.home));

const sourcing = (file: string) =>
  `${SOURCED_BY_DEVBOX}\nsource "${path.join(SHELL_DIR, file)}"\n`;

const read = (m: FakeMachine, file: string) =>
  readFileSync(path.join(m.home, file), "utf-8");

const fullDisk = Layer.effect(
  FileSystem.FileSystem,
  Effect.map(FileSystem.FileSystem, (fs) => ({
    ...fs,
    writeFileString: (file: string) =>
      fs.writeFileString(file, "").pipe(
        Effect.andThen(
          Effect.fail(
            PlatformError.systemError({
              _tag: "Unknown",
              module: "FileSystem",
              method: "writeFileString",
              description: "no space left on device",
              pathOrDescriptor: file,
            })
          )
        )
      ),
  }))
);

describe("setupShell", () => {
  test("writes zsh files that source the checkout's, links Starship's, then changes nothing", async () => {
    const m = makeMachine({ binaries: new Set(["zsh"]) });
    m.respond = passwd("/usr/bin/zsh");
    await setup(m);

    for (const file of ["zshenv", "zprofile", "zshrc"]) {
      expect(lstatSync(path.join(m.home, `.${file}`)).isSymbolicLink()).toBe(
        false
      );
      expect(read(m, `.${file}`)).toBe(sourcing(file));
    }

    expect(readlinkSync(path.join(m.home, ".config/starship.toml"))).toBe(
      path.join(SHELL_DIR, "starship.toml")
    );
    const second = await setup(m);
    expect(second.err).not.toContain("sources");
    expect(second.err).not.toContain("linked");
    expect(m.calls.some((c) => c.includes("chsh"))).toBe(false);
  });

  test("keeps what an installer appended to .zshrc, and leaves the checkout's file alone", async () => {
    const m = makeMachine({ binaries: new Set(["zsh"]) });
    await setup(m);
    const before = readFileSync(path.join(SHELL_DIR, "zshrc"), "utf-8");
    const appended = 'export PATH="$HOME/.local/bin:$PATH"\n';
    appendFileSync(path.join(m.home, ".zshrc"), appended);
    const again = await setup(m);
    expect(read(m, ".zshrc")).toBe(sourcing("zshrc") + appended);
    expect(readFileSync(path.join(SHELL_DIR, "zshrc"), "utf-8")).toBe(before);
    expect(again.err).not.toContain("it is not ours");
  });

  test("turns a link an older devbox made into a file that sources the checkout's", async () => {
    const m = makeMachine({ binaries: new Set(["zsh"]) });
    mkdirSync(m.home, { recursive: true });
    symlinkSync(path.join(SHELL_DIR, "zshrc"), path.join(m.home, ".zshrc"));
    await setup(m);
    expect(lstatSync(path.join(m.home, ".zshrc")).isSymbolicLink()).toBe(false);
    expect(read(m, ".zshrc")).toBe(sourcing("zshrc"));
  });

  test("points a .zshrc it wrote at the checkout again after the checkout moved, keeping your lines", async () => {
    const m = makeMachine({ binaries: new Set(["zsh"]) });
    mkdirSync(m.home, { recursive: true });
    writeFileSync(
      path.join(m.home, ".zshrc"),
      `${SOURCED_BY_DEVBOX}\nsource "/old/place/zshrc"\nalias ll="ls -l"\n`
    );
    await setup(m);
    expect(read(m, ".zshrc")).toBe(`${sourcing("zshrc")}alias ll="ls -l"\n`);
  });

  test("a full disk leaves your lines in .zshrc", async () => {
    const m = makeMachine({ binaries: new Set(["zsh"]) });
    mkdirSync(m.home, { recursive: true });
    const theirs = `${SOURCED_BY_DEVBOX}\nsource "/old/place/zshrc"\nalias ll="ls -l"\n`;
    writeFileSync(path.join(m.home, ".zshrc"), theirs);

    const { err } = await runWith(
      m,
      setupShell(m.home, m.home).pipe(Effect.provide(fullDisk))
    );

    expect(err).toContain(`cannot write ${path.join(m.home, ".zshrc")}`);
    expect(read(m, ".zshrc")).toBe(theirs);
  });

  test("leaves a .zshrc of your own alone", async () => {
    const m = makeMachine({ binaries: new Set(["zsh"]) });
    mkdirSync(m.home, { recursive: true });
    writeFileSync(path.join(m.home, ".zshrc"), "mine\n");
    const { err } = await setup(m);
    expect(readFileSync(path.join(m.home, ".zshrc"), "utf-8")).toBe("mine\n");
    expect(err).toContain("it is not ours");
  });

  test("leaves a file of your own it cannot read alone, as one sudo wrote", async () => {
    const m = makeMachine({ binaries: new Set(["zsh"]) });
    const starship = path.join(m.home, ".config/starship.toml");
    mkdirSync(path.dirname(starship), { recursive: true });

    for (const file of [path.join(m.home, ".zshrc"), starship]) {
      writeFileSync(file, "mine\n");
      chmodSync(file, 0);
    }

    const { err } = await setup(m);
    chmodSync(path.join(m.home, ".zshrc"), 0o600);
    chmodSync(starship, 0o600);
    expect(read(m, ".zshrc")).toBe("mine\n");
    expect(read(m, ".config/starship.toml")).toBe("mine\n");
    expect(err).toContain(`left ${path.join(m.home, ".zshrc")} alone`);
    expect(err).toContain(`left ${starship} alone`);
  });

  test("writes a .zshrc in place of a link whose target is gone, as after its source moved", async () => {
    const m = makeMachine({ binaries: new Set(["zsh"]) });
    mkdirSync(m.home, { recursive: true });
    symlinkSync(
      path.join(m.base, "moved-away", "zshrc"),
      path.join(m.home, ".zshrc")
    );
    const { err } = await setup(m);
    expect(read(m, ".zshrc")).toBe(sourcing("zshrc"));
    expect(err).not.toContain("it is not ours");
  });

  test("makes zsh the login shell when it is another one", async () => {
    const m = makeMachine({ binaries: new Set(["zsh"]), sudo: true });
    m.respond = passwd("/bin/bash");
    const { err } = await setup(m);
    expect(m.calls).toContainEqual([
      "sudo",
      "-n",
      "chsh",
      "-s",
      "/usr/bin/zsh",
      m.host.user,
    ]);
    expect(err).toContain("login shell is now zsh");
  });

  test("without sudo it prints what an admin runs and changes no login shell", async () => {
    const m = makeMachine();
    const { err } = await setup(m);
    expect(err).toContain("sudo apt-get install -y zsh");
    expect(m.calls.some((c) => c.includes("chsh"))).toBe(false);
    expect(existsSync(path.join(m.home, ".zshrc"))).toBe(true);
  });
});

describe("the prompt", () => {
  const text = readFileSync(path.join(SHELL_DIR, "starship.toml"), "utf-8");

  test("is a file Starship can read", () => {
    expect(() => Bun.TOML.parse(text)).not.toThrow();
  });

  test("draws only glyphs Geist Mono has, so no terminal fills one in from another font", () => {
    const drawn = new Set(text.replaceAll(/^#.*$/gmu, "").match(/[^\n -~]/gu));
    expect([...drawn].toSorted()).toEqual(["•", "↑", "↓"].toSorted());
  });
});
