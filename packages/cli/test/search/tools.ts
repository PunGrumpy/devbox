import path from "node:path";

import { choicesOf, keepingOthers, withChoices } from "@devbox/daemon/apply.ts";
import { chosenHere, installedHere, listsHere } from "@devbox/daemon/chosen.ts";
import { copyAskOf, withAdded } from "@devbox/daemon/copy.ts";
import type { Fields } from "@devbox/machine/signed.ts";
import { isListedTool } from "@devbox/machine/tool-list.ts";
import type { Chosen, Installed } from "@devbox/machine/vitals.ts";
import { Result } from "effect";

import { fieldsFor } from "../../src/hub/act.ts";
import { SIGNED_IN } from "../support/callers.ts";
import { write } from "../support/files.ts";
import { makeMachine, MISE_REGISTRY } from "../support/host.ts";
import { devbox, runWith } from "../support/run.ts";
import { firstBroken } from "./search.ts";
import type { Random, Search } from "./search.ts";

const NAME = "edge-7";

const TAKEN = [
  "go",
  "uv",
  "jq",
  "ripgrep",
  "llama.cpp",
  "prettier",
  "postgres",
  "neovim",
] as const;

const NOT_TAKEN = ["ag", "rg", "no-such-tool", "npm:x", "claude"] as const;

const WORDS = [...TAKEN, ...TAKEN, ...NOT_TAKEN] as const;

const ALONE = ["report", "look", "old page", "update", "go back"] as const;

type Step =
  | { readonly kind: (typeof ALONE)[number] }
  | { readonly kind: "add" | "copy"; readonly id: string }
  | { readonly kind: "take off"; readonly at: number }
  | {
      readonly kind: "by hand";
      readonly id: string;
      readonly file: "conf.d/own.toml" | "config.toml";
    };

interface Said {
  readonly chosen: Chosen;
  readonly installed: Installed;
}

const without = (all: ReadonlySet<string>, some: Iterable<string>) => [
  ...all.difference(new Set(some)),
];

const isKnown = (id: string) => MISE_REGISTRY.some(({ short }) => short === id);

class World {
  readonly m = makeMachine({
    userBus: true,
    binaries: new Set(["npm", "gh", "zsh"]),
  });

  isOld = false;
  wentBack = false;
  isOldPage = false;
  hub: Said | null = null;
  page: Said | null = null;

  constructor() {
    write(path.join(this.m.home, ".local/bin/mise"), "");
  }

  has() {
    return new Set([...this.m.mise].map((spec) => spec.split("@")[0] ?? spec));
  }

  async report() {
    const { home } = this.m;
    const { value: chosen } = await runWith(this.m, chosenHere(home));
    const { value: installed } = await runWith(this.m, installedHere(home));
    const { anyTool: _, ...older } = chosen;

    this.wentBack = false;

    this.hub = this.isOld
      ? {
          chosen: { ...older, tools: chosen.tools.filter(isListedTool) },
          installed: {
            ...installed,
            tools: installed.tools?.filter(isListedTool) ?? null,
          },
        }
      : { chosen, installed };

    const more = without(new Set(this.hub.installed.tools), this.has());

    return more.length === 0
      ? null
      : `the page shows ${more.join(" and ")} on a machine that has it not`;
  }

  async byMachine(fields: Fields, isCopy: boolean) {
    const { home } = this.m;

    if (this.isOld) {
      const strange = (fields.tools ?? "")
        .split(",")
        .filter((id) => id !== "none" && !isListedTool(id));

      if (strange.length > 0) {
        return this.wentBack
          ? null
          : `an older machine was asked for ${strange.join(" and ")}`;
      }
    }

    const { value: had } = await runWith(this.m, listsHere(home));

    const args = isCopy
      ? Result.map(copyAskOf(fields), ({ add }) => withAdded([], had, add))
      : Result.map(choicesOf(fields), (choices) =>
          withChoices(
            [],
            this.isOld
              ? keepingOthers(choices, {}, had.tools)
              : keepingOthers(choices, fields, had.tools)
          )
        );

    return await Result.match(args, {
      onFailure: async (why) =>
        await Promise.resolve(`the machine refused what the hub sent: ${why}`),
      onSuccess: async (words) => await this.up(words, had.tools),
    });
  }

  showsAll() {
    return !this.isOldPage && this.page?.chosen.anyTool === true;
  }

  async up(words: readonly string[], had: readonly string[]) {
    const before = this.has();
    const list = (words[words.indexOf("--tools") + 1] ?? "").split(",");
    const others = list.filter((id) => id !== "none" && !isListedTool(id));

    const dropped = had.filter((id) => !list.includes(id));

    const { code } = await devbox(
      { HOME: this.m.home, PATH: "/usr/bin:/bin" },
      [
        "up",
        ...words,
        ...(dropped.length === 0 ? [] : ["--remove", dropped.join(",")]),
      ],
      { machine: this.m }
    );

    const after = this.has();
    const gone = without(before, after);
    const isRefused = others.some((id) => !had.includes(id) && !isKnown(id));

    if (isRefused && [...gone, ...without(after, before)].length > 0) {
      return "a run that names a tool mise does not know changed the tools";
    }

    const notOurs = gone.filter((id) => !had.includes(id));

    if (notOurs.length > 0) {
      return `${notOurs.join(" and ")} came off, which devbox did not put there`;
    }

    if (!this.showsAll() && gone.some((id) => !isListedTool(id))) {
      return "a page that does not show a tool took it off";
    }

    return code === 0 && list.some((id) => id !== "none" && !after.has(id))
      ? "a run that ended well left out a tool it was asked for"
      : null;
  }

  async ask(what: "apply" | "copy", tools: readonly string[]) {
    const { chosen } = this.page ?? {};

    if (chosen === undefined || this.hub === null) {
      return null;
    }

    const lists = { agents: [], apps: [], tools };

    const body =
      what === "copy"
        ? { ...lists, skills: [], accounts: [], restart: false }
        : { ...lists, anyTool: this.showsAll() };

    const asked = fieldsFor(
      what,
      {
        body: JSON.stringify(body),
        caller: SIGNED_IN,
        url: `/api/machines/${NAME}/${what}`,
      },
      { name: NAME, chosen: this.hub.chosen }
    );

    return Result.isSuccess(asked)
      ? await this.byMachine(asked.success, what === "copy")
      : null;
  }

  shown() {
    const tools = this.page?.chosen.tools ?? [];

    return this.isOldPage ? tools.filter(isListedTool) : tools;
  }

  async putByHand({ file, id }: Extract<Step, { readonly kind: "by hand" }>) {
    const { home } = this.m;

    await runWith(
      this.m,
      this.m.host.run(
        [
          path.join(home, ".local/bin/mise"),
          "use",
          "--path",
          path.join(home, ".config/mise", file),
          "--yes",
          `${id}@latest`,
        ],
        {
          env: {
            HOME: home,
            MISE_DATA_DIR: path.join(home, ".local/share/mise"),
          },
        }
      )
    );
  }

  async play(step: Step) {
    switch (step.kind) {
      case "report": {
        return await this.report();
      }

      case "look": {
        this.page = this.hub;
        this.isOldPage = false;

        return null;
      }

      case "old page": {
        this.page = this.hub;
        this.isOldPage = true;

        return null;
      }

      case "update": {
        this.isOld = false;

        return null;
      }

      case "go back": {
        this.wentBack ||= !this.isOld;
        this.isOld = true;

        return null;
      }

      case "add": {
        return await this.ask("apply", [...this.shown(), step.id]);
      }

      case "copy": {
        return await this.ask("copy", [step.id]);
      }

      case "take off": {
        const shown = this.shown();

        return shown.length === 0
          ? null
          : await this.ask("apply", shown.toSpliced(step.at % shown.length, 1));
      }

      case "by hand": {
        await this.putByHand(step);

        return null;
      }

      default: {
        return step satisfies never;
      }
    }
  }
}

const KINDS = [
  "report",
  "report",
  "look",
  "look",
  "add",
  "add",
  "add",
  "copy",
  "take off",
  "by hand",
  "old page",
  "update",
  "go back",
] as const satisfies readonly Step["kind"][];

const stepOf: (random: Random) => Step = (random) => {
  const kind = random.pick(KINDS);

  switch (kind) {
    case "add":
    case "copy": {
      return { kind, id: random.pick(WORDS) };
    }

    case "take off": {
      return { kind, at: random.int(8) };
    }

    case "by hand": {
      return {
        kind,
        id: random.pick(TAKEN),
        file: random.pick(["conf.d/own.toml", "config.toml"]),
      };
    }

    case "go back":
    case "look":
    case "old page":
    case "report":
    case "update": {
      return { kind };
    }

    default: {
      return kind satisfies never;
    }
  }
};

/**
 * No machine is sent the name of a tool that it would refuse, whatever a page asked, as long as it
 * takes what it last said it takes: one on an older devbox says nothing of the tools it does not know. The hub shows no tool that is not on the machine, a run that names
 * one mise does not know changes nothing, and only what devbox put there comes off, by a page that
 * shows it.
 */
export const tools: Search<Step> = {
  steps: (random) => [
    { kind: "report" },
    { kind: "look" },
    ...Array.from({ length: 6 + random.int(16) }, () => stepOf(random)),
    { kind: "report" },
  ],
  broken: async (steps) => {
    const world = new World();

    return await firstBroken(steps, async (step) => await world.play(step));
  },
};
