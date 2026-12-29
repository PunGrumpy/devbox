import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { recordChosen } from "@devbox/machine/choice.ts";
import { currentTools } from "@devbox/machine/had.ts";
import { Output } from "@devbox/machine/output.ts";
import { absolutePath } from "@devbox/machine/paths.ts";
import { isSettingUp, whileSettingUp } from "@devbox/machine/setting-up.ts";
import { normalizeRefs } from "@devbox/machine/skill-refs.ts";
import {
  currentSkills,
  recordChosenSkills,
  skillsFile,
  skillsJson,
} from "@devbox/machine/skills.ts";
import type { ToolId } from "@devbox/machine/tool-list.ts";
import {
  normalizeTools,
  TOOL_REGISTRY,
  toolsFile,
  toolsJson,
  toolsOnDisk,
} from "@devbox/machine/tools.ts";
import { writeWhole } from "@devbox/machine/write-whole.ts";
import { BunServices } from "@effect/platform-bun";
import { Effect, Layer, Option } from "effect";

import {
  installAddedSkills,
  installAddedTools,
  postStart,
  removeDroppedSkills,
  removeDroppedTools,
} from "../../src/machine/setup.ts";
import { makeMachine, SELF } from "../support/host.ts";
import { capture, machineLayer, runWith } from "../support/run.ts";
import { launch } from "./process.ts";
import { firstBroken } from "./search.ts";
import type { Random, Search } from "./search.ts";

const TOOLS: readonly [readonly ToolId[], ...(readonly ToolId[])[]] = [
  [],
  ["go"],
  ["node", "go"],
  ["python"],
];

const SKILLS: readonly [readonly string[], ...(readonly string[])[]] = [
  [],
  ["one"],
  ["one", "two"],
  ["two"],
];

const MOST_AT_ONCE = 3;

const FIRST_PID = 5001;

type Start =
  | { readonly kind: "serve" }
  | {
      readonly kind: "up";
      readonly tools: readonly ToolId[];
      readonly skills: readonly string[];
    };

type Step =
  | Start
  | { readonly kind: "on" | "kill"; readonly who: number }
  | { readonly kind: "other" };

const installing = (argv: readonly string[]) => {
  if (argv[0]?.endsWith("/mise") === true && argv[1] === "use") {
    return "mise use";
  }

  return argv[0] === "npx" && argv[3] === "add" ? "npx skills add" : null;
};

type Installs = NonNullable<ReturnType<typeof installing>>;

const upNow = (
  { tools, skills }: Extract<Start, { readonly kind: "up" }>,
  home: string
) =>
  Effect.gen(function* () {
    const config = { data: absolutePath(home), setup: true };
    const chosen = normalizeTools(tools);

    const refs = normalizeRefs(
      skills.map((skill) => ({ repo: "acme/skills", skill }))
    );

    const ready = yield* toolsOnDisk(home, home);
    const toolsHad = yield* currentTools(home, home);
    const skillsHad = yield* currentSkills(home);
    yield* recordChosen(TOOL_REGISTRY, home, { chosen, before: toolsHad });
    yield* recordChosenSkills(home, { chosen: refs, before: skillsHad });
    yield* writeWhole(toolsFile(home), toolsJson(chosen));
    yield* writeWhole(skillsFile(home), skillsJson({ refs, dropped: [] }));
    yield* installAddedTools(config, home, chosen, ready, false);

    yield* removeDroppedTools(
      config,
      home,
      { chosen, before: toolsHad },
      new Map(),
      false
    );

    yield* installAddedSkills(config, ["claude-code"], refs, false);

    yield* removeDroppedSkills(
      config,
      ["claude-code"],
      { chosen: refs, before: skillsHad },
      false
    );
  });

const serveNow = (home: string) => {
  const data = absolutePath(home);

  return whileSettingUp(
    data,
    postStart(
      {
        data,
        port: 3773,
        baseDir: absolutePath(path.join(data, ".t3")),
        workspace: data,
        host: "0.0.0.0",
        publicUrl: Option.none(),
        setup: true,
      },
      data
    )
  );
};

const heldAtInstalls = () => {
  let held = Promise.withResolvers<boolean>();
  let letOn: ((dead: boolean) => void) | null = null;

  const hold = Effect.callback<null>((resume) => {
    letOn = (dead) => {
      resume(dead ? Effect.die("killed") : Effect.succeed(null));
    };

    held.resolve(true);
  });

  return {
    hold,
    on: () => {
      held = Promise.withResolvers();
      letOn?.(false);
    },
    kill: () => {
      letOn?.(true);
    },
    isHeld: async () => await held.promise,
  };
};

interface Run {
  readonly kind: Start["kind"];
  readonly on: () => Promise<void>;
  readonly kill: () => Promise<void>;
}

class World {
  readonly m = makeMachine({
    userBus: true,
    binaries: new Set(["apt-get", "gh", "zsh"]),
  });
  readonly live: Run[] = [];
  readonly underWay: Installs[] = [];
  broken: string | null = null;

  constructor() {
    const mise = path.join(this.m.home, ".local/bin/mise");
    mkdirSync(path.dirname(mise), { recursive: true });
    writeFileSync(mise, "");
    this.m.repos.set("acme/skills", ["one", "two"]);
  }

  freePid() {
    const taken = new Set(this.m.processes.map(({ pid }) => pid));
    let pid = FIRST_PID;

    while (taken.has(pid)) {
      pid += 1;
    }

    return pid;
  }

  async begins(what: Installs) {
    const { value: noted } = await runWith(this.m, isSettingUp(this.m.home));

    if (!noted) {
      this.broken ??= `the machine says it is set up while ${what} runs`;
    }

    if (this.underWay.includes(what)) {
      this.broken ??= `two ${what} run at once`;
    }

    this.underWay.push(what);
  }

  ends(what: Installs) {
    this.underWay.splice(this.underWay.indexOf(what), 1);
  }

  async start(step: Start) {
    const { m } = this;
    const { hold, on, kill, isHeld } = heldAtInstalls();
    const pid = this.freePid();
    let doing: Installs | null = null;
    m.processes.push({ pid, argv: [...SELF, step.kind] });

    const installs = (what: Installs, install: ReturnType<typeof m.host.run>) =>
      Effect.gen({ self: this }, function* () {
        yield* hold;
        yield* Effect.promise(async () => {
          await this.begins(what);
        });
        doing = what;
        const ran = yield* install;
        yield* hold;
        doing = null;
        this.ends(what);

        return ran;
      });

    const launched = launch(
      {
        clock: { ms: 0 },
        machine: {
          ...m,
          host: {
            ...m.host,
            pid,
            run: (argv, options) => {
              const what = installing(argv);
              const ran = m.host.run(argv, options);

              if (what !== null) {
                return installs(what, ran);
              }

              return argv[0] === "dpkg" ? Effect.andThen(hold, ran) : ran;
            },
          },
        },
      },
      step.kind === "up" ? upNow(step, m.home) : serveNow(m.home),
      Layer.succeed(Output, capture().output).pipe(
        Layer.merge(machineLayer(m)),
        Layer.provideMerge(BunServices.layer)
      )
    );

    const untilGone = async () => {
      await launched.on(Number.POSITIVE_INFINITY);
      m.processes = m.processes.filter((each) => each.pid !== pid);
      this.live.splice(this.live.indexOf(run), 1);
    };

    const heldOrGone = async () => {
      await Promise.race([isHeld(), gone]);
    };

    const run: Run = {
      kind: step.kind,
      on: async () => {
        on();
        await heldOrGone();
      },
      kill: async () => {
        const dead = launched.kill();
        kill();
        await dead;
        await gone;

        if (doing !== null) {
          this.ends(doing);
        }
      },
    };

    this.live.push(run);
    const gone = untilGone();
    await heldOrGone();
  }

  hasRoomFor({ kind }: Start) {
    return kind === "up"
      ? this.live.every((run) => run.kind === "serve")
      : this.live.length < MOST_AT_ONCE;
  }

  async play(step: Step) {
    if (step.kind === "other") {
      this.m.processes.push({ pid: this.freePid(), argv: ["/usr/bin/vim"] });
    } else if ("who" in step) {
      await this.live[step.who % Math.max(1, this.live.length)]?.[step.kind]();
    } else if (this.hasRoomFor(step)) {
      await this.start(step);
    }

    return this.broken;
  }

  finish: () => Promise<void> = async () => {
    const [first] = this.live;

    if (first !== undefined) {
      await first.on();
      await this.finish();
    }
  };

  async afterAll() {
    const { m } = this;
    const { home } = m;
    await this.finish();
    const { value: still } = await runWith(m, isSettingUp(home));

    if (still) {
      return "the machine still sets itself up once every process is gone";
    }

    const { value: tools } = await runWith(m, currentTools(home, home));
    const { value: refs } = await runWith(m, currentSkills(home));
    const skills = refs.flatMap(({ skill }) => (skill === null ? [] : [skill]));
    await this.start({ kind: "up", tools, skills });
    await this.finish();

    const { value: onDisk } = await runWith(m, toolsOnDisk(home, home));

    if (tools.join(" ") !== onDisk.join(" ")) {
      return "the next devbox up leaves other tools than the chosen ones";
    }

    return [...m.skills].toSorted().join(" ") === skills.toSorted().join(" ")
      ? this.broken
      : "the next devbox up leaves other skills than the chosen ones";
  }

  async stop() {
    await Promise.all(
      this.live.map(async (each) => {
        await each.kill();
      })
    );
  }
}

const KINDS = ["serve", "up", "up", "on", "on", "on", "kill", "other"] as const;

const stepOf = (random: Random) => {
  const kind = random.pick(KINDS);

  if (kind === "up") {
    return {
      kind,
      tools: random.pick(TOOLS),
      skills: random.pick(SKILLS),
    } satisfies Step;
  }

  return kind === "on" || kind === "kill"
    ? ({ kind, who: random.int(MOST_AT_ONCE) } satisfies Step)
    : ({ kind } satisfies Step);
};

/**
 * One process installs the tools and skills at a time, the machine says it is setting itself up for
 * as long as one does and no longer, and the next `devbox up` leaves what was last chosen, whatever
 * was killed in between and whichever process ids were taken again. Two things stay out. A process
 * looks at the note and writes its own in one go, since two that do so within the same moment both
 * go on. One `devbox up` runs at a time, since two at once overwrite each other's choice.
 */
export const settingUp: Search<Step> = {
  steps: (random) =>
    Array.from({ length: 4 + random.int(24) }, () => stepOf(random)),
  broken: async (steps) => {
    const world = new World();

    const why =
      (await firstBroken(steps, async (step) => await world.play(step))) ??
      (await world.afterAll());

    await world.stop();

    return why;
  },
};
