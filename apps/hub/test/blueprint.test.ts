import { beforeAll, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";

import { z } from "zod";

import {
  blueprintSchema,
  EMPTY_DRAFT,
  fileNameOf,
  fileOf,
  problemsOf,
  PROVIDER_KINDS,
  PROVIDERS,
  textOfFile,
} from "@/lib/blueprint";
import type { Draft } from "@/lib/blueprint";
import { applyCommand } from "@/lib/commands";

const ROOT = path.join(import.meta.dir, "..", "..", "..");

const HUB = { trust: "A".repeat(43), url: "https://hub.example.com" };

const DRAFT: Draft = {
  ...EMPTY_DRAFT,
  at: {
    digitalocean: {
      image: "ubuntu-24-04-x64",
      region: "fra1",
      size: "s-2vcpu-4gb",
    },
    hetzner: { image: "ubuntu-24.04", location: "nbg1", type: "cx23" },
    openstack: {
      flavor: "m1.small",
      image: "Ubuntu 24.04 (LTS)",
      network: "private",
      securityGroups: "default, web",
    },
  },
  name: "edge-7",
  ops: ["journal", "updates"],
  packages: "ripgrep, tmux",
  sshKeys: "ssh-ed25519 AAAAmadeup dev@laptop\n",
};

const REPO = "https://github.com/example/dotfiles";

const whole = fileOf(DRAFT, HUB);

const provider = (over: Record<string, string | readonly string[]>) => ({
  ...whole,
  provider: { ...whole.provider, ...over },
});

const hub = (over: Record<string, string | readonly string[]>) => ({
  ...whole,
  hub: { ...whole.hub, ...over },
});

const dotfiles = (over: Record<string, string | readonly string[]>) => ({
  ...whole,
  dotfiles: { kind: "script", repo: REPO, run: "install.sh", ...over },
});

const EXPRESSION = ["$", "{file('/x')}"].join("");

const TAKEN = {
  "a hub on this computer": hub({ url: "http://127.0.0.1:3790" }),
  "a hub on another port": hub({ url: "https://hub.example.com:8443/" }),
  "a key that ends as a real one can": hub({ trust: `${"A".repeat(42)}8` }),
  "a repo on another port": dotfiles({
    repo: "https://git.example.com:8443/me/dot_files.git",
  }),
  "a script in a folder": dotfiles({ run: "bin/setup.sh" }),
  "a security key": {
    ...whole,
    sshKeys: ["sk-ssh-ed25519@openssh.com AAAAmadeup"],
  },
  "a whole blueprint": whole,
  "at DigitalOcean": fileOf({ ...DRAFT, provider: "digitalocean" }, HUB),
  "at OpenStack": fileOf({ ...DRAFT, provider: "openstack" }, HUB),
  "no ops and no packages": fileOf({ ...DRAFT, ops: [], packages: "" }, HUB),
  "with chezmoi": fileOf({ ...DRAFT, dotfiles: "chezmoi", repo: REPO }, HUB),
};

const REFUSED = {
  "a command for a name": { ...whole, name: "dev; reboot" },
  "a comment that ends the key's line": {
    ...whole,
    sshKeys: ["ssh-ed25519 AAAAmadeup dev@laptop\nssh-rsa AAAA"],
  },
  "a field nobody knows": { ...whole, password: "made-up" },
  "a field nobody knows at the provider": provider({ token: "made-up" }),
  "a hub key of the wrong length": hub({ trust: "A".repeat(42) }),
  "a hub key no key ends as": hub({ trust: `${"A".repeat(42)}B` }),
  "a hub with a path": hub({ url: "https://hub.example.com/api" }),
  "a hub without https": hub({ url: "http://hub.example.com" }),
  "a login in the repo's address": dotfiles({
    repo: "https://me:made-up@github.com/example/dotfiles",
  }),
  "a name with an underscore": { ...whole, name: "edge_7" },
  "a package that is an option": { ...whole, packages: ["-y"] },
  "a path out of the repo": dotfiles({ run: "a/../../b" }),
  "a private key": {
    ...whole,
    sshKeys: ["-----BEGIN OPENSSH PRIVATE KEY-----"],
  },
  "a repo over ssh": dotfiles({ repo: "git@github.com:example/dotfiles" }),
  "a script of another name for chezmoi": dotfiles({ kind: "chezmoi" }),
  "a script with a command in it": dotfiles({ run: "$(id)" }),
  "an expression for an image": provider({ image: EXPRESSION }),
  "an op the daemon does not do": hub({ ops: ["shell"] }),
  "an unknown provider": provider({ kind: "elsewhere" }),
  "no image": provider({ image: "" }),
  "no keys": { ...whole, sshKeys: [] },
  "root as the user": { ...whole, user: "root" },
};

const verdictsSchema = z.record(z.string(), z.string());

let verdicts: z.infer<typeof verdictsSchema> = {};

describe("the page's copy of the blueprint's rules", () => {
  beforeAll(async () => {
    const ran = Bun.spawn(
      [
        process.execPath,
        path.join(import.meta.dir, "hub-side", "provision.ts"),
      ],
      { stdin: Response.json({ ...TAKEN, ...REFUSED }) }
    );

    verdicts = verdictsSchema.parse(await new Response(ran.stdout).json());
  });

  test.each(Object.entries(TAKEN))(
    "takes %s, as devbox provision does",
    (name, blueprint) => {
      expect(blueprintSchema.safeParse(blueprint).success).toBe(true);
      expect(verdicts[name]).toBe("taken");
    }
  );

  test.each(Object.entries(REFUSED))(
    "refuses %s, as devbox provision does",
    (name, blueprint) => {
      expect(blueprintSchema.safeParse(blueprint).success).toBe(false);
      expect(verdicts[name]).toBe("refused");
    }
  );
});

describe("a draft", () => {
  test("becomes the file the docs show, with what is left empty left out", () => {
    expect(JSON.parse(textOfFile(DRAFT, HUB))).toEqual({
      hub: { ...HUB, ops: ["journal", "updates"] },
      name: "edge-7",
      packages: ["ripgrep", "tmux"],
      provider: {
        image: "ubuntu-24.04",
        kind: "hetzner",
        location: "nbg1",
        type: "cx23",
      },
      sshKeys: ["ssh-ed25519 AAAAmadeup dev@laptop"],
      user: "dev",
    });
    expect(problemsOf(DRAFT, HUB).size).toBe(0);
  });

  test("names each field that has to change by its place in the file", () => {
    const problems = problemsOf(
      {
        ...DRAFT,
        at: { ...DRAFT.at, hetzner: { image: "ubuntu 24" } },
        dotfiles: "script",
        name: "",
        repo: "github.com/example/dotfiles",
        sshKeys: "ssh-ed25519 AAAAmadeup\nnot a key",
        user: "root",
      },
      HUB
    );

    expect([...problems.keys()].toSorted()).toEqual([
      "dotfiles.repo",
      "dotfiles.run",
      "name",
      "provider.image",
      "provider.location",
      "provider.type",
      "sshKeys",
      "user",
    ]);
    expect(problems.get("name")).toBe("Fill this in.");
    expect(problems.get("user")).toBe("Use a lowercase name other than root.");
  });

  test("names the file after the machine once it has a name it can use", () => {
    expect(fileNameOf(DRAFT)).toBe("edge-7.json");
    expect(fileNameOf({ ...DRAFT, name: "a; reboot" })).toBe("machine.json");
  });
});

const named = (text: string) =>
  [...text.matchAll(/`(?<name>[^`]+)`/gu)].map(
    ({ groups }) => groups?.name ?? ""
  );

describe("what the docs say", () => {
  const docs = readFileSync(path.join(ROOT, "docs", "provision.md"), "utf-8");

  test("the page's line runs the docs' three commands in order", () => {
    const fence = /```sh\n(?<commands>read[\s\S]*?)\n```/u.exec(docs);
    const commands = (fence?.groups?.commands ?? "").split("\n");

    expect(commands).toHaveLength(3);
    expect(applyCommand("edge-7.json").split(/ && (?=devbox)|; /u)).toEqual(
      commands
    );
  });

  test.each([...PROVIDER_KINDS])(
    "the page asks %s for the fields and the credentials the docs name",
    (kind) => {
      const row = docs
        .split("\n")
        .find((line) => line.startsWith(`| \`${kind}\``));

      const [fields = "", credentials = ""] = (row ?? "").split("|").slice(2);

      expect(PROVIDERS[kind].fields.map(({ key }) => key)).toEqual(
        named(fields)
      );
      expect(PROVIDERS[kind].signIn.command).toContain(
        named(credentials)[0] ?? "nothing named"
      );
    }
  );
});
