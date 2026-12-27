import { describe, expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

import { Schema } from "effect";

import { JOIN_MARK } from "../src/provision/cloud-config.ts";
import { makeMachine } from "./support/host.ts";
import type { FakeMachine } from "./support/host.ts";
import { readJson } from "./support/json.ts";
import { devbox } from "./support/run.ts";

const CODE = "made-up-code-0000000000";
const TRUST = "A".repeat(43);

const HETZNER = {
  kind: "hetzner",
  type: "cx22",
  location: "nbg1",
  image: "ubuntu-24.04",
};

const BLUEPRINT = {
  name: "edge-7",
  provider: HETZNER,
  user: "dev",
  sshKeys: ["ssh-ed25519 AAAAmadeup dev@example"],
  packages: ["ripgrep"],
  dotfiles: { kind: "chezmoi", repo: "https://github.com/example/dotfiles" },
  hub: { url: "https://hub.example.com", trust: TRUST, ops: ["journal"] },
};

const EXPRESSION = ["$", "{file('/x')}"].join("");

const CloudConfig = Schema.Struct({
  packages: Schema.Array(Schema.String),
  runcmd: Schema.Array(Schema.String),
});

const Lifecycle = Schema.Struct({
  resource: Schema.Struct({
    hcloud_server: Schema.Struct({
      machine: Schema.Struct({
        lifecycle: Schema.Struct({
          ignore_changes: Schema.Array(Schema.String),
          prevent_destroy: Schema.Boolean,
        }),
      }),
    }),
  }),
});

interface Tofu {
  readonly machine: FakeMachine;
  readonly envs: Map<string, Record<string, string>>;
  there: boolean;
}

const withTofu = () => {
  const envs: Tofu["envs"] = new Map();

  const tofu: Tofu = {
    envs,
    there: false,
    machine: makeMachine({
      respond: (argv, env) => {
        if (argv[0] !== "tofu") {
          return;
        }

        const [, verb = ""] = argv;
        envs.set(verb, { ...env });

        return {
          code: 0,
          stdout:
            verb === "state" && tofu.there ? "hcloud_server.machine\n" : "",
          stderr: "",
        };
      },
    }),
  };

  tofu.machine.binaries.add("tofu");

  return tofu;
};

const written = (
  machine: FakeMachine,
  blueprint = JSON.stringify(BLUEPRINT)
) => {
  const file = path.join(machine.base, "edge-7.json");
  writeFileSync(file, blueprint);

  return file;
};

const stateIn = (machine: FakeMachine) =>
  path.join(machine.home, ".local/state/devbox/provision/hetzner/edge-7");

const run = async (
  { machine }: Tofu,
  args: readonly string[],
  env: Record<string, string> = {}
) =>
  await devbox(
    { HOME: machine.home, PATH: "/usr/bin:/bin", ...env },
    ["provision", ...args],
    { machine }
  );

const verbs = ({ machine }: Tofu) =>
  machine.calls.flatMap((argv) => (argv[0] === "tofu" ? [argv[1]] : []));

const lifecycleIn = (dir: string) =>
  readJson(Lifecycle, readFileSync(path.join(dir, "main.tf.json"), "utf-8"))
    .resource.hcloud_server.machine.lifecycle;

const cloudConfigIn = (dir: string) =>
  readJson(
    CloudConfig,
    readFileSync(path.join(dir, "cloud-config.yaml"), "utf-8").replace(
      "#cloud-config\n",
      ""
    )
  );

describe("devbox provision render", () => {
  test("a new join code never replaces the machine, and no plan may destroy it", async () => {
    const tofu = withTofu();
    const dir = path.join(tofu.machine.base, "out");

    const ran = await run(tofu, [
      "render",
      written(tofu.machine),
      "--out",
      dir,
    ]);

    expect(ran.code).toBe(0);
    expect(lifecycleIn(dir)).toEqual({
      ignore_changes: ["user_data"],
      prevent_destroy: true,
    });
  });

  test("the machine joins its hub before it puts dotfiles in place, as its user", async () => {
    const tofu = withTofu();
    const dir = path.join(tofu.machine.base, "out");
    await run(tofu, ["render", written(tofu.machine), "--out", dir]);

    const { packages, runcmd } = cloudConfigIn(dir);

    expect(packages).toEqual(["ca-certificates", "curl", "git", "ripgrep"]);
    expect(runcmd).toHaveLength(2);
    expect(runcmd[0]).toContain("--hub 'https://hub.example.com'");
    expect(runcmd[1]).toStartWith("runuser -l dev -c ");
    expect(runcmd[1]).toContain(
      "init --apply https://github.com/example/dotfiles"
    );
  });

  test("a repo's own script runs in place of chezmoi", async () => {
    const tofu = withTofu();
    const dir = path.join(tofu.machine.base, "out");

    const dotfiles = {
      kind: "script",
      repo: "https://github.com/example/dotfiles",
      run: "install.sh",
    };

    const file = written(
      tofu.machine,
      JSON.stringify({ ...BLUEPRINT, dotfiles })
    );

    await run(tofu, ["render", file, "--out", dir]);

    expect(cloudConfigIn(dir).runcmd[1]).toContain("./install.sh");
  });

  const { hub } = BLUEPRINT;

  test.each([
    ["an expression", { provider: { ...HETZNER, image: EXPRESSION } }],
    ["a shell word in a user", { user: "dev; reboot" }],
    ["root", { user: "root" }],
    ["an option as a package", { packages: ["-y"] }],
    [
      "a login in a repo's address",
      {
        dotfiles: { kind: "chezmoi", repo: "https://me:pass@example.com/dots" },
      },
    ],
    [
      "a command in a repo's address",
      { dotfiles: { kind: "chezmoi", repo: "https://example.com/a$(id)" } },
    ],
    [
      "a script outside the repo",
      {
        dotfiles: {
          kind: "script",
          repo: "https://example.com/a",
          run: "a/../../b",
        },
      },
    ],
    ["an op devboxd does not do", { hub: { ...hub, ops: ["shell"] } }],
    ["a field it does not know", { password: "made-up" }],
    ["no ssh key", { sshKeys: [] }],
  ])("refuses %s, and writes nothing", async (_, wrong) => {
    const tofu = withTofu();
    const dir = path.join(tofu.machine.base, "out");

    const file = written(
      tofu.machine,
      JSON.stringify({ ...BLUEPRINT, ...wrong })
    );

    const ran = await run(tofu, ["render", file, "--out", dir]);

    expect(ran.code).toBe(2);
    expect(existsSync(dir)).toBe(false);
  });
});

describe("devbox provision apply", () => {
  test("a new machine without a code is refused before anything is planned", async () => {
    const tofu = withTofu();
    const ran = await run(tofu, ["apply", written(tofu.machine), "--yes"]);

    expect(ran.code).toBe(2);
    expect(ran.err).toContain("DEVBOX_JOIN");
    expect(verbs(tofu)).toEqual(["init", "state"]);
  });

  test("the code reaches the plan alone, and no command line, output or file", async () => {
    const tofu = withTofu();

    const ran = await run(tofu, ["apply", written(tofu.machine), "--yes"], {
      DEVBOX_JOIN: CODE,
    });

    const dir = stateIn(tofu.machine);

    expect(ran.code).toBe(0);
    expect(verbs(tofu)).toEqual(["init", "state", "plan", "apply"]);
    expect(tofu.envs.get("plan")?.TF_VAR_join_code).toBe(CODE);
    expect(tofu.envs.get("apply")?.TF_VAR_join_code).toBeUndefined();
    expect(JSON.stringify(tofu.machine.calls)).not.toContain(CODE);
    expect(ran.out + ran.err).not.toContain(CODE);
    expect(
      readFileSync(path.join(dir, "cloud-config.yaml"), "utf-8")
    ).not.toContain(CODE);
    expect(statSync(dir).mode % 0o1000).toBe(0o700);
  });

  test("the code stands in one place on the machine, whatever a key's comment says", async () => {
    const tofu = withTofu();

    const file = written(
      tofu.machine,
      JSON.stringify({
        ...BLUEPRINT,
        sshKeys: ["ssh-ed25519 AAAAmadeup @@DEVBOX_JOIN@@"],
      })
    );

    await run(tofu, ["apply", file, "--yes"], { DEVBOX_JOIN: CODE });

    const config = readFileSync(
      path.join(stateIn(tofu.machine), "cloud-config.yaml"),
      "utf-8"
    );

    expect(config.split(JOIN_MARK)).toHaveLength(2);
  });

  test("a machine that is there changes without a code", async () => {
    const tofu = withTofu();
    tofu.there = true;
    const ran = await run(tofu, ["apply", written(tofu.machine), "--yes"]);

    expect(ran.code).toBe(0);
    expect(verbs(tofu)).toContain("apply");
  });

  test("nothing is applied without a yes", async () => {
    const tofu = withTofu();
    tofu.there = true;
    const ran = await run(tofu, ["apply", written(tofu.machine)]);

    expect(ran.code).not.toBe(0);
    expect(verbs(tofu)).not.toContain("apply");
  });

  test("it says what to install when there is no OpenTofu or Terraform", async () => {
    const tofu = withTofu();
    tofu.machine.binaries.delete("tofu");
    const ran = await run(tofu, ["apply", written(tofu.machine), "--yes"]);

    expect(ran.code).toBe(1);
    expect(ran.err).toContain("OpenTofu");
  });
});

describe("devbox provision destroy", () => {
  test("only a destroy lets go of the machine, and only while it runs", async () => {
    const tofu = withTofu();
    const { respond } = tofu.machine;
    const held = new Map<string | undefined, boolean>();
    tofu.there = true;

    tofu.machine.respond = (argv, env) => {
      if (argv[0] === "tofu") {
        held.set(argv[1], lifecycleIn(stateIn(tofu.machine)).prevent_destroy);
      }

      return respond(argv, env);
    };

    const file = written(tofu.machine);

    const ran = await run(tofu, ["destroy", file, "--yes"]);

    expect(ran.code).toBe(0);
    expect(tofu.machine.calls).toContainEqual([
      "tofu",
      "plan",
      "-destroy",
      "-out=machine.tfplan",
    ]);
    expect(held.get("plan")).toBe(false);
    expect(lifecycleIn(stateIn(tofu.machine)).prevent_destroy).toBe(true);
  });

  test("a destroy nobody said yes to leaves the machine held as it was", async () => {
    const tofu = withTofu();
    tofu.there = true;
    const ran = await run(tofu, ["destroy", written(tofu.machine)]);

    expect(ran.code).not.toBe(0);
    expect(verbs(tofu)).not.toContain("apply");
    expect(lifecycleIn(stateIn(tofu.machine)).prevent_destroy).toBe(true);
  });

  test("a machine devbox did not make is left alone", async () => {
    const tofu = withTofu();
    const ran = await run(tofu, ["destroy", written(tofu.machine), "--yes"]);

    expect(ran.code).toBe(0);
    expect(verbs(tofu)).not.toContain("apply");
  });

  test.each(["apply", "destroy"])(
    "%s stops at a state it cannot read, and does not say there is no machine",
    async (verb) => {
      const tofu = withTofu();
      const { respond } = tofu.machine;
      const file = written(tofu.machine);

      tofu.machine.respond = (argv, env) =>
        argv[1] === "state"
          ? { code: 1, stdout: "", stderr: "Error: state is locked\n" }
          : respond(argv, env);

      mkdirSync(stateIn(tofu.machine), { recursive: true });
      writeFileSync(path.join(stateIn(tofu.machine), "terraform.tfstate"), "{");
      const ran = await run(tofu, [verb, file, "--yes"], { DEVBOX_JOIN: CODE });

      expect(ran.code).toBe(1);
      expect(ran.err).toContain("state is locked");
      expect(ran.err).not.toContain("devbox made no");
      expect(verbs(tofu)).not.toContain("plan");
    }
  );
});
